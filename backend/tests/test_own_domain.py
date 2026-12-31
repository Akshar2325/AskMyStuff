"""Shared chats on a domain of one's own: connecting it, what visitors get, and how it ends."""

import datetime as dt
import io
import json
import struct
import zipfile
import zlib

import httpx
import pytest
from PIL import Image
from sqlalchemy import func, select, update

from app.core import logging as app_logging
from app.core import ratelimit
from app.core.config import get_settings
from app.db.models import OwnDomain, ShareLook, ShareName
from app.db.session import SessionLocal
from app.domains import names, pictures, service, vercel
from tests.fake_vercel import OURS, FakeVercel
from tests.test_shares import shared_chat

CHAT = "chat.acme.com"
LOOK = {"name": None, "accent": "yellow", "logo": None, "preview": None}


@pytest.fixture
def fake(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "vercel_token", "token")
    monkeypatch.setattr(settings, "vercel_project_id", "prj_1")
    monkeypatch.setattr(settings, "vercel_team_id", "team_1")
    fake, real = FakeVercel(), httpx.AsyncClient

    async def has_txt(name: str, value: str) -> bool:
        return fake.txt.get(name) == value

    # Only the two modules that go out. The tests themselves use httpx too.
    class Web:
        def __getattr__(self, name):
            return getattr(httpx, name)

        @staticmethod
        def AsyncClient(**options):
            return real(transport=httpx.MockTransport(fake.handle), **options)

    monkeypatch.setattr(vercel, "httpx", Web())
    monkeypatch.setattr(service, "httpx", Web())
    monkeypatch.setattr(service, "has_txt", has_txt)
    return fake


async def age(name: str = CHAT, **values) -> None:
    async with SessionLocal() as db:
        await db.execute(update(OwnDomain).where(OwnDomain.name == name).values(**values))
        await db.commit()


def ago(**delta) -> dt.datetime:
    return dt.datetime.now(dt.UTC) - dt.timedelta(**delta)


async def look_again(client) -> dict:
    """ "Check now", without the pause that keeps two open tabs from asking twice."""
    async with SessionLocal() as db:
        await db.execute(update(OwnDomain).values(checked_at=ago(minutes=1)))
        await db.commit()
    response = await client.post("/own-domain/check")
    assert response.status_code == 200, response.text
    return response.json()


async def connected(client, fake, name: str = CHAT) -> None:
    made = await client.post("/own-domain", json={"name": name})
    assert made.status_code == 201, made.text
    fake.works(name)
    assert (await look_again(client))["status"] == "working"


def code(response: httpx.Response) -> str:
    return response.json()["error"]["code"]


# --- connecting


async def test_without_keys_nothing_is_offered(client):
    assert (await client.get("/own-domain")).json() == {
        "offered": False,
        "domain": None,
        "look": LOOK,
    }
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 404
    assert (await client.post("/own-domain/check")).status_code == 404
    look = {"name": "Acme", "accent": "mint"}
    assert (await client.put("/own-domain/look", json=look)).status_code == 404
    assert (await client.put("/own-domain/pictures/logo", content=b"x")).status_code == 404
    _, token = await shared_chat(client)
    [share] = (await client.get("/shares")).json()
    assert share["own"] is None and share["url"].endswith(token)


async def test_a_domain_from_waiting_to_working_to_broken_and_back(client, fake):
    made = await client.post("/own-domain", json={"name": " https://Chat.Acme.com/ "})
    assert made.status_code == 201
    domain = made.json()
    assert (domain["name"], domain["status"]) == (CHAT, "waiting")
    record = {"type": "CNAME", "host": "chat", "name": CHAT, "value": OURS, "found": False}
    assert domain["records"] == [record]
    kept = dt.datetime.fromisoformat(domain["kept_until"]) - dt.datetime.now(dt.UTC)
    assert dt.timedelta(days=6, hours=23) < kept <= dt.timedelta(days=7)
    assert (await client.get("/own-domain")).json()["domain"] == domain

    fake.calls.clear()
    assert (await look_again(client))["status"] == "waiting"
    assert f"visit {CHAT}" not in fake.calls  # it leads elsewhere, so nobody goes there

    fake.leads_here.add(CHAT)
    domain = await look_again(client)
    assert domain["status"] == "securing" and domain["records"] == [record | {"found": True}]
    fake.https.add(CHAT)
    domain = await look_again(client)
    assert domain["status"] == "working" and domain["kept_until"] is None

    # One visit that fails does not make a working domain broken.
    fake.https.clear()
    assert (await look_again(client))["status"] == "working"
    fake.leads_here.clear()
    domain = await look_again(client)
    assert domain["status"] == "broken" and domain["records"] == [record]
    assert domain["kept_until"] is not None
    fake.works(CHAT)
    assert (await look_again(client))["status"] == "working"


async def test_a_domain_that_opens_works_whatever_vercel_thinks_of_its_records(client, fake):
    """Behind a proxy such as Cloudflare."""
    await connected(client, fake)
    fake.leads_here.clear()
    assert (await look_again(client))["status"] == "working"


async def test_a_base_domain_gets_an_a_record(client, fake):
    made = (await client.post("/own-domain", json={"name": "acme.com"})).json()
    address = {"type": "A", "host": "@", "name": "acme.com", "value": "216.198.79.1"}
    assert made["records"] == [address | {"found": False}]


async def test_a_domain_used_in_another_vercel_account_needs_its_txt_record(client, fake):
    fake.used_elsewhere.add(CHAT)
    records = (await client.post("/own-domain", json={"name": CHAT})).json()["records"]
    txt = {
        "type": "TXT",
        "host": "_vercel",
        "name": "_vercel.acme.com",
        "value": f"vc-domain-verify={CHAT},1",
        "found": False,
    }
    assert records[1:] == [txt]
    fake.works(CHAT)
    domain = await look_again(client)
    assert domain["status"] == "waiting" and domain["records"][1:] == [txt]
    fake.txt[txt["name"]] = txt["value"]
    domain = await look_again(client)
    assert domain["status"] == "working" and len(domain["records"]) == 1


async def test_a_name_that_already_leads_here_has_to_be_proven(client, make_client, fake):
    """Its owner may only have forgotten the DNS record. Nobody else may put a page on it."""
    await connected(client, fake)
    assert (await client.delete("/own-domain")).status_code == 204
    thief = await make_client()
    [_, proof] = (await thief.post("/own-domain", json={"name": CHAT})).json()["records"]
    assert proof["type"] == "TXT" and proof["host"] == "_askmystuff.chat"
    assert (await look_again(thief))["status"] == "waiting"
    _, token = await shared_chat(thief)
    assert (await thief.get(f"/shares/at/{CHAT}/{token}")).status_code == 404
    # The owner takes it back in the same way.
    await thief.delete("/own-domain")
    [_, proof] = (await client.post("/own-domain", json={"name": CHAT})).json()["records"]
    fake.txt[proof["name"]] = proof["value"]
    domain = await look_again(client)
    assert domain["status"] == "working" and len(domain["records"]) == 1


async def test_one_person_one_domain_and_one_domain_one_person(client, make_client, fake):
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 201
    second = await client.post("/own-domain", json={"name": "other.org"})
    assert second.status_code == 409 and code(second) == "one_domain"
    bob = await make_client()
    taken = await bob.post("/own-domain", json={"name": CHAT})
    assert taken.status_code == 409 and code(taken) == "domain_taken"
    # Nothing of it is his to see, check or remove.
    assert (await bob.get("/own-domain")).json()["domain"] is None
    assert (await bob.post("/own-domain/check")).status_code == 404
    assert (await bob.delete("/own-domain")).status_code == 204
    assert (await client.get("/own-domain")).json()["domain"]["name"] == CHAT
    assert list(fake.attached) == [CHAT]


async def test_strangers_change_nothing(anonymous, fake):
    for method, path in (
        ("GET", ""),
        ("POST", ""),
        ("DELETE", ""),
        ("POST", "/check"),
        ("PUT", "/look"),
        ("PUT", "/pictures/logo"),
        ("DELETE", "/pictures/logo"),
    ):
        assert (await anonymous.request(method, f"/own-domain{path}")).status_code == 401


async def test_there_is_a_limit_for_all_people_together(client, make_client, fake, monkeypatch):
    monkeypatch.setattr(get_settings(), "max_own_domains", 1)
    await client.post("/own-domain", json={"name": CHAT})
    bob = await make_client()
    full = await bob.post("/own-domain", json={"name": "other.org"})
    assert full.status_code == 409 and code(full) == "domains_full"
    await client.delete("/own-domain")
    assert (await bob.post("/own-domain", json={"name": "other.org"})).status_code == 201


@pytest.mark.parametrize(
    "typed",
    [
        "",
        "acme",
        "chat acme.com",
        "chat.acme.com:8080",
        "chat.acme.com/path",
        "user@acme.com",
        "*.acme.com",
        "_dmarc.acme.com",
        "-chat.acme.com",
        "chat..acme.com",
        "127.0.0.1",
        "[::1]",
        "2130706433",
        "http://http://acme.com",
        "ftp://acme.com",
        f"{'a' * 64}.com",
        ".".join(["abcdefgh"] * 30) + ".com",
    ],
)
async def test_what_is_not_a_domain_is_refused(client, fake, typed):
    refused = await client.post("/own-domain", json={"name": typed})
    assert refused.status_code == 422 and code(refused) == "domain_invalid", refused.text
    assert fake.calls == []


@pytest.mark.parametrize(
    "typed",
    [
        "localhost",
        "chat.localhost",
        "printer.local",
        "api.internal",
        "co.uk",
        "github.io",
        "mine.vercel.app",
        "VERCEL.app",
        "aksharbhesaniya.example",
        "ask.site.co.uk",
        "www.site.co.uk",
        "site.co.uk",
        "deep.ask.site.co.uk",
        "ASK。site.co.uk",
    ],
)
async def test_names_that_are_not_theirs_are_refused(client, fake, monkeypatch, typed):
    monkeypatch.setattr(get_settings(), "web_url", "https://ask.site.co.uk")
    refused = await client.post("/own-domain", json={"name": typed})
    assert refused.status_code == 422, refused.text
    assert code(refused) == ("domain_invalid" if typed == "localhost" else "domain_not_allowed")
    assert fake.calls == []


def test_names_are_kept_the_way_dns_knows_them():
    assert names.clean_domain("Bücher.DE.") == "xn--bcher-kva.de"
    assert names.clean_domain("https://www.acme.co.uk/") == "www.acme.co.uk"
    assert names.clean_domain("mysite.co.uk") == "mysite.co.uk"


async def test_vercel_down_or_refusing_loses_nothing(client, fake):
    for status in (0, 401, 402, 403, 429, 500, 503):
        ratelimit.reset()
        fake.down = status
        failed = await client.post("/own-domain", json={"name": CHAT})
        assert failed.status_code == 503 and code(failed) == "domains_down", status
        assert (await client.get("/own-domain")).json()["domain"] is None
    fake.down = None
    fake.refuses.add(CHAT)
    refused = await client.post("/own-domain", json={"name": CHAT})
    assert refused.status_code == 409 and code(refused) == "domain_refused"
    async with SessionLocal() as db:
        assert await db.scalar(select(func.count()).select_from(OwnDomain)) == 0

    fake.refuses.clear()
    await connected(client, fake)
    _, token = await shared_chat(client)
    fake.down = 500
    async with SessionLocal() as db:
        await db.execute(update(OwnDomain).values(checked_at=ago(minutes=1)))
        await db.commit()
    failed = await client.post("/own-domain/check")
    assert failed.status_code == 503
    assert (await client.get("/own-domain")).json()["domain"]["status"] == "working"
    assert (await client.get(f"/shares/at/{CHAT}/{token}")).status_code == 200


async def test_vercel_stops_answering_in_the_middle_of_connecting(client, fake, monkeypatch):
    """The name may be there or not. It is taken off, and then it can be connected again."""

    async def add(name: str):
        fake.attached[name] = True
        raise vercel.VercelDown

    with monkeypatch.context() as patch:
        patch.setattr(vercel, "add", add)
        assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 503
    assert (await client.get("/own-domain")).json()["domain"] is None
    await service.tend()
    assert fake.attached == {}
    await client.post("/own-domain", json={"name": CHAT})
    assert list(fake.attached) == [CHAT]


async def test_removing_takes_it_off_vercel_even_when_that_fails_at_first(client, fake):
    await connected(client, fake)
    fake.down = 0
    assert (await client.delete("/own-domain")).status_code == 204
    assert (await client.get("/own-domain")).json()["domain"] is None
    with pytest.raises(vercel.VercelDown):
        await service.tend()
    assert list(fake.attached) == [CHAT]
    fake.down = None
    await service.tend()
    assert fake.attached == {}
    async with SessionLocal() as db:
        assert await db.scalar(select(func.count()).select_from(OwnDomain)) == 0


async def test_deleting_the_account_removes_everything(client, anonymous, fake, tmp_path):
    await connected(client, fake)
    _, token = await shared_chat(client)
    await client.put("/own-domain/look", json={"name": "Acme", "accent": "mint"})
    logo = (await client.put("/own-domain/pictures/logo", content=picture())).json()["logo"]
    assert len(list((tmp_path / "looks").iterdir())) == 1
    await client.request("DELETE", "/account", json={"password": "correct horse"})
    assert (await anonymous.get(f"/shares/at/{CHAT}/{token}")).status_code == 404
    assert (await anonymous.get(address_of(logo))).status_code == 404
    assert list((tmp_path / "looks").iterdir()) == []
    await service.tend()
    assert fake.attached == {}
    async with SessionLocal() as db:
        for table in (OwnDomain, ShareName, ShareLook):
            assert await db.scalar(select(func.count()).select_from(table)) == 0


async def test_domains_that_do_not_work_are_taken_off_after_a_while(client, fake):
    await client.post("/own-domain", json={"name": CHAT})
    await age(created_at=ago(days=6))
    await service.tend()
    assert list(fake.attached) == [CHAT]
    await age(created_at=ago(days=8))
    await service.tend()
    assert fake.attached == {} and (await client.get("/own-domain")).json()["domain"] is None

    await connected(client, fake)
    await age(created_at=ago(days=400))
    fake.leads_here.clear()
    fake.https.clear()
    assert (await look_again(client))["status"] == "broken"
    await age(changed_at=ago(days=29), checked_at=ago(days=1))
    await service.tend()
    assert list(fake.attached) == [CHAT]
    await age(changed_at=ago(days=31))
    await service.tend()
    assert fake.attached == {}


async def test_the_api_looks_by_itself_but_not_all_the_time(client, fake):
    await client.post("/own-domain", json={"name": CHAT})
    fake.works(CHAT)
    fake.calls.clear()
    await service.tend()
    assert fake.calls == []
    await age(checked_at=ago(minutes=11))
    await service.tend()
    assert (await client.get("/own-domain")).json()["domain"]["status"] == "working"
    await age(checked_at=ago(minutes=11))
    fake.calls.clear()
    await service.tend()
    assert fake.calls == []
    await age(checked_at=ago(hours=4))
    await service.tend()
    assert fake.calls != []


async def test_a_domain_removed_at_vercel_comes_back(client, fake):
    await connected(client, fake)
    fake.attached.clear()
    assert (await look_again(client))["status"] == "working"
    assert list(fake.attached) == [CHAT]


async def test_two_checks_at_once_ask_vercel_once(client, fake):
    await connected(client, fake)
    fake.calls.clear()
    assert (await client.post("/own-domain/check")).json()["status"] == "working"
    assert fake.calls == []


# --- what visitors get


async def test_a_chat_opens_on_its_owners_domain_and_nowhere_else(
    client, make_client, anonymous, fake
):
    thread_id, token = await shared_chat(client)
    assert (await client.get(f"/threads/{thread_id}/share")).json()["own"] is None
    await connected(client, fake)
    own = (await client.get(f"/threads/{thread_id}/share")).json()["own"]
    assert own == {"host": CHAT, "url": f"https://{CHAT}/share/{token}", "name": None}

    page = await anonymous.get(f"/shares/at/{CHAT.upper()}/{token}")
    assert page.status_code == 200
    assert page.headers["cache-control"] == "no-store"
    assert "noindex" in page.headers["x-robots-tag"]
    normal = (await anonymous.get(f"/shares/{token}")).json()
    assert set(normal) == {"title", "shared_at", "messages"}  # the normal link has no look
    assert page.json() == normal | {"look": LOOK}

    # Someone who lies about the host sees nothing they could not see before.
    bob = await make_client()
    _, bobs = await shared_chat(bob)
    never = await anonymous.get(f"/shares/at/{CHAT}/{'x' * 43}")
    for host, address in ((CHAT, bobs), ("evil.example", token), ("localhost:3000", token)):
        refused = await anonymous.get(f"/shares/at/{host}/{address}")
        assert refused.status_code == 404 and refused.json() == never.json()
    assert (await anonymous.get(f"/shares/{bobs}")).status_code == 200


@pytest.mark.parametrize("status", ["waiting", "securing", "broken"])
async def test_a_domain_that_does_not_work_serves_nothing(client, anonymous, fake, status):
    await connected(client, fake)
    thread_id, token = await shared_chat(client)
    await age(status=status)
    assert (await anonymous.get(f"/shares/at/{CHAT}/{token}")).status_code == 404
    assert (await client.get(f"/threads/{thread_id}/share")).json()["own"] is None
    assert (await anonymous.get(f"/shares/{token}")).status_code == 200
    named = await client.put(f"/threads/{thread_id}/share/name", json={"name": "rent"})
    assert named.status_code == 409 and code(named) == "domain_not_working"


async def test_short_names(client, make_client, anonymous, fake):
    await connected(client, fake)
    first, token = await shared_chat(client)
    path = f"/threads/{first}/share/name"
    named = await client.put(path, json={"name": " Rent-2027 "})
    assert named.status_code == 200
    assert named.json()["own"] == {
        "host": CHAT,
        "url": f"https://{CHAT}/rent-2027",
        "name": "rent-2027",
    }
    assert [s["own"]["name"] for s in (await client.get("/shares")).json()] == ["rent-2027"]
    for address in ("rent-2027", "RENT-2027", token):
        assert (await anonymous.get(f"/shares/at/{CHAT}/{address}")).status_code == 200
    # It is a name on that domain only, never on the main site.
    assert (await anonymous.get("/shares/rent-2027")).status_code == 404

    second = (await client.ask("How much is the late fee?")).thread_id
    await client.put(f"/threads/{second}/share")
    taken = await client.put(f"/threads/{second}/share/name", json={"name": "rent-2027"})
    assert taken.status_code == 409 and code(taken) == "short_name_taken"
    # The same name twice for one chat is fine, and so is the same name on another domain.
    assert (await client.put(path, json={"name": "rent-2027"})).status_code == 200
    bob = await make_client()
    await connected(bob, fake, "bob.org")
    bobs, _ = await shared_chat(bob)
    assert (await bob.put(path, json={"name": "mine"})).status_code == 404
    same = await bob.put(f"/threads/{bobs}/share/name", json={"name": "rent-2027"})
    assert same.status_code == 200

    # Making the copy new keeps the name. Turning the link off ends every address at once.
    updated = (await client.put(f"/threads/{first}/share")).json()
    assert updated["own"]["name"] == "rent-2027"
    await client.delete(f"/threads/{first}/share")
    for address in ("rent-2027", token):
        assert (await anonymous.get(f"/shares/at/{CHAT}/{address}")).status_code == 404
    assert (await client.put(f"/threads/{second}/share/name", json={"name": "rent-2027"})).json()
    again = (await client.put(f"/threads/{second}/share/name", json={"name": ""})).json()
    assert again["own"]["name"] is None
    assert (await anonymous.get(f"/shares/at/{CHAT}/rent-2027")).status_code == 404


@pytest.mark.parametrize(
    ("name", "problem"),
    [
        ("ab", "short_name_invalid"),
        ("-rent", "short_name_invalid"),
        ("rent-", "short_name_invalid"),
        ("rent/2027", "short_name_invalid"),
        ("rent.html", "short_name_invalid"),
        ("rent 2027", "short_name_invalid"),
        ("miete-für", "short_name_invalid"),
        ("x" * 41, "short_name_invalid"),
        ("Sign-In", "short_name_reserved"),
        ("api", "short_name_reserved"),
        ("share", "short_name_reserved"),
    ],
)
async def test_short_names_that_do_not_work(client, fake, name, problem):
    await connected(client, fake)
    thread_id, _ = await shared_chat(client)
    refused = await client.put(f"/threads/{thread_id}/share/name", json={"name": name})
    assert refused.status_code == 422 and code(refused) == problem


async def test_removing_the_domain_ends_its_addresses_but_not_the_normal_link(
    client, anonymous, fake
):
    await connected(client, fake)
    thread_id, token = await shared_chat(client)
    await client.put(f"/threads/{thread_id}/share/name", json={"name": "rent"})
    await client.delete("/own-domain")
    for address in ("rent", token):
        assert (await anonymous.get(f"/shares/at/{CHAT}/{address}")).status_code == 404
    assert (await anonymous.get(f"/shares/{token}")).status_code == 200
    await connected(client, fake, "other.org")
    assert (await client.get(f"/threads/{thread_id}/share")).json()["own"]["name"] is None


async def test_a_name_does_not_follow_to_the_next_domain(client, fake):
    """Not even while the old one is still at Vercel."""
    await connected(client, fake)
    thread_id, _ = await shared_chat(client)
    await client.put(f"/threads/{thread_id}/share/name", json={"name": "rent"})
    await age(user_id=None)  # as the loop does after 30 days without working
    await connected(client, fake, "other.org")
    assert (await client.get(f"/threads/{thread_id}/share")).json()["own"]["name"] is None
    [share] = (await client.get("/shares")).json()
    assert share["own"]["name"] is None
    again = await client.put(f"/threads/{thread_id}/share/name", json={"name": "lease"})
    assert again.json()["own"]["url"] == "https://other.org/lease"


async def test_neither_tokens_nor_short_names_are_in_the_log(client, anonymous, fake, monkeypatch):
    await connected(client, fake)
    thread_id, token = await shared_chat(client)
    await client.put(f"/threads/{thread_id}/share/name", json={"name": "secret-name"})
    lines = []
    monkeypatch.setattr(app_logging.log, "info", lambda *a, **k: lines.append(str((a, k))))
    for address in ("secret-name", token):
        await anonymous.get(f"/shares/at/{CHAT}/{address}")
    assert lines and not any("secret-name" in line or token in line for line in lines)


async def test_guessing_short_names_is_slowed_down(anonymous, fake):
    statuses = [(await anonymous.get(f"/shares/at/{CHAT}/n{i}")).status_code for i in range(61)]
    assert statuses[:60] == [404] * 60 and statuses[60] == 429


# --- the look


def picture(size=(800, 400), kind="PNG", mode="RGB", **options) -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, "red").save(out, kind, **options)
    return out.getvalue()


def address_of(path: str) -> str:
    """What the website does with it. See next.config.ts."""
    return path.replace("/share/picture/", "/shares/pictures/")


async def test_the_look_reaches_visitors(client, anonymous, fake):
    await connected(client, fake)
    _, token = await shared_chat(client)
    saved = await client.put(
        "/own-domain/look", json={"name": "  Acme \n Homes ", "accent": "mint"}
    )
    assert saved.json() == LOOK | {"name": "Acme Homes", "accent": "mint"}
    for kind, ending, media, size in (
        ("logo", "png", "image/png", (320, 160)),
        ("preview", "jpg", "image/jpeg", (1200, 630)),
    ):
        look = (await client.put(f"/own-domain/pictures/{kind}", content=picture())).json()
        assert look[kind].endswith(f".{ending}")
        got = await anonymous.get(address_of(look[kind]))
        assert got.status_code == 200 and got.headers["content-type"] == media
        assert got.headers["x-content-type-options"] == "nosniff"
        assert "sandbox" in got.headers["content-security-policy"]
        assert Image.open(io.BytesIO(got.content)).size == size
    assert (await anonymous.get(f"/shares/at/{CHAT}/{token}")).json()["look"] == look
    assert (await client.get("/own-domain")).json()["look"] == look

    # A new picture ends the old address, and so does deleting it.
    newer = (await client.put("/own-domain/pictures/logo", content=picture())).json()
    assert newer["logo"] != look["logo"]
    assert (await anonymous.get(address_of(look["logo"]))).status_code == 404
    assert (await client.delete("/own-domain/pictures/logo")).json()["logo"] is None
    assert (await anonymous.get(address_of(newer["logo"]))).status_code == 404
    assert (await client.put("/own-domain/look", json={"name": " ", "accent": "blue"})).json()[
        "name"
    ] is None


async def test_one_person_cannot_touch_the_look_of_another(client, make_client, fake):
    await client.put("/own-domain/look", json={"name": "Acme", "accent": "mint"})
    await client.put("/own-domain/pictures/logo", content=picture())
    before = (await client.get("/own-domain")).json()["look"]
    bob = await make_client()
    await bob.put("/own-domain/look", json={"name": "Bob", "accent": "blue"})
    await bob.delete("/own-domain/pictures/logo")
    assert (await client.get("/own-domain")).json()["look"] == before


async def test_a_look_has_limits(client, fake):
    for body in (
        {"name": "x" * 61, "accent": "mint"},
        {"name": "Acme", "accent": "red; background: url(//evil.example)"},
        {"name": "Acme"},
    ):
        assert (await client.put("/own-domain/look", json=body)).status_code == 422


def chunk(name: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))


def bomb(width: int, height: int) -> bytes:
    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    body = chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(b"\0" * 1000)) + chunk(b"IEND", b"")
    return b"\x89PNG\r\n\x1a\n" + body


@pytest.mark.parametrize(
    ("data", "status", "problem"),
    [
        (b"", 415, "picture_unreadable"),
        (b"not a picture", 415, "picture_unreadable"),
        (b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>", 415, "picture_unreadable"),
        (picture(kind="GIF"), 415, "picture_unreadable"),
        (picture(kind="BMP"), 415, "picture_unreadable"),
        (picture(kind="TIFF"), 415, "picture_unreadable"),
        (picture()[:200], 415, "picture_unreadable"),
        (bomb(100, 100), 415, "picture_unreadable"),
        (bomb(60_000, 60_000), 413, "picture_too_many_pixels"),
        (bomb(2_000_000_000, 2_000_000_000), 413, "picture_too_many_pixels"),
        (b"\x89PNG" + b"x" * (2 * 1024 * 1024), 413, "picture_too_large"),
    ],
    ids=lambda value: value if isinstance(value, str) else "",
)
async def test_bad_pictures_are_refused(client, fake, tmp_path, data, status, problem):
    for kind in ("logo", "preview"):
        refused = await client.put(f"/own-domain/pictures/{kind}", content=data)
        assert refused.status_code == status and code(refused) == problem, refused.text
    assert not (tmp_path / "looks").exists()


@pytest.mark.parametrize("kind", ["JPEG", "WEBP", "PNG"])
def test_a_picture_is_drawn_again_without_what_was_hidden_in_it(kind):
    exif = Image.Exif()
    exif[0x010F] = "SECRET CAMERA"
    exif[0x0112] = 6  # lies on its side
    data = picture((400, 100), kind, exif=exif) + b"<script>SECRET</script>"
    drawn = pictures.draw(data, "logo")
    assert b"SECRET" in data and b"SECRET" not in drawn
    assert Image.open(io.BytesIO(drawn)).size == (40, 160)
    assert b"SECRET" not in pictures.draw(data, "preview")


def test_a_logo_keeps_its_transparent_ground_and_a_preview_gets_a_white_one():
    out = io.BytesIO()
    Image.new("RGBA", (100, 100), (0, 0, 0, 0)).save(out, "PNG")
    logo = Image.open(io.BytesIO(pictures.draw(out.getvalue(), "logo")))
    assert logo.mode == "RGBA" and logo.getpixel((5, 5))[3] == 0
    preview = Image.open(io.BytesIO(pictures.draw(out.getvalue(), "preview")))
    assert preview.getpixel((5, 5)) == (255, 255, 255)


async def test_strange_picture_addresses(anonymous):
    for file in (f"{'x' * 43}.png", f"{'x' * 43}.svg", "..%2f..%2fetc%2fpasswd.png", "x", ".png"):
        assert (await anonymous.get(f"/shares/pictures/{file}")).status_code == 404


# --- the rest of the app


async def test_the_download_of_everything_has_it(client, fake):
    await connected(client, fake)
    thread_id, _ = await shared_chat(client)
    await client.put(f"/threads/{thread_id}/share/name", json={"name": "rent"})
    await client.put("/own-domain/look", json={"name": "Acme", "accent": "mint"})
    await client.put("/own-domain/pictures/logo", content=picture())
    archive = zipfile.ZipFile(io.BytesIO((await client.get("/account/export")).content))
    assert Image.open(io.BytesIO(archive.read("look/logo.png"))).size == (320, 160)
    data = json.loads(archive.read("data.json"))
    assert data["own_domain"]["name"] == CHAT
    assert data["own_domain"]["short_names"] == [{"name": "rent", "chat_id": thread_id}]
    assert data["look_of_shared_chats"] == {"name": "Acme", "accent": "mint"}


async def test_a_page_on_an_own_domain_cannot_use_the_session(client, fake):
    """Even if a browser sent the cookie along, what comes from there changes nothing."""
    await connected(client, fake)
    changed = await client.patch(
        "/account", json={"name": "Mallory"}, headers={"Origin": f"https://{CHAT}"}
    )
    assert changed.status_code == 403 and code(changed) == "bad_origin"
