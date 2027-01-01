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
from app.core.config import get_settings
from app.db.models import OwnDomain, ShareLook, ShareName
from app.db.session import SessionLocal
from app.domains import caddy, hosted, names, pictures, service
from tests.fake_hosted import CHALLENGE, OURS, FakeHosted
from tests.test_shares import shared_chat

CHAT = "chat.acme.com"
LOOK = {"name": None, "accent": "yellow", "logo": None, "preview": None}


@pytest.fixture
def fake(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "custom_domain_api_key", "token")
    fake, real = FakeHosted(), httpx.AsyncClient

    # Only what goes out. The tests themselves use httpx too.
    class Web:
        def __getattr__(self, name):
            return getattr(httpx, name)

        @staticmethod
        def AsyncClient(**options):
            return real(transport=httpx.MockTransport(fake.handle), **options)

    monkeypatch.setattr(hosted, "httpx", Web())
    monkeypatch.setattr(service, "has_record", fake.has_record)
    monkeypatch.setattr(service, "fetch_json", fake.visit)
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
    prove(fake, made.json())
    assert (await look_again(client))["status"] == "working"


def code(response: httpx.Response) -> str:
    return response.json()["error"]["code"]


# --- connecting


async def test_without_keys_nothing_is_offered(client):
    assert (await client.get("/own-domain")).json() == {
        "offered": False,
        "domain": None,
        "providers": [],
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


def prove(fake, domain):
    for record in domain["records"]:
        if record["type"] == "TXT":
            fake.txt[record["name"]] = record["value"]


async def test_a_domain_from_waiting_to_working_to_broken_and_back(client, fake):
    made = await client.post("/own-domain", json={"name": " https://Chat.Acme.com/ "})
    assert made.status_code == 201
    domain = made.json()
    assert (domain["name"], domain["status"]) == (CHAT, "waiting")
    record = {"type": "CNAME", "host": "chat", "name": CHAT, "value": OURS, "found": False}
    assert domain["records"][0] == record
    assert domain["records"][1]["type"] == "TXT"
    assert domain["records"][1]["name"] == f"{CHALLENGE}.{CHAT}"
    assert (await look_again(client))["status"] == "waiting"
    fake.leads_here.add(CHAT)
    # Correct routing alone does not prove ownership.
    assert (await look_again(client))["status"] == "waiting"
    prove(fake, domain)
    assert (await look_again(client))["status"] == "securing"
    fake.https.add(CHAT)
    assert (await look_again(client))["status"] == "working"
    fake.leads_here.clear()
    assert (await look_again(client))["status"] == "broken"
    fake.works(CHAT)
    assert (await look_again(client))["status"] == "working"
    fake.txt.clear()
    assert (await look_again(client))["status"] == "broken"


async def test_a_name_that_already_leads_here_has_to_be_proven(client, make_client, fake):
    await connected(client, fake)
    await client.delete("/own-domain")
    thief = await make_client()
    domain = (await thief.post("/own-domain", json={"name": CHAT})).json()
    assert domain["records"][1]["found"] is False
    assert (await look_again(thief))["status"] == "waiting"
    _, token = await shared_chat(thief)
    assert (await thief.get(f"/shares/at/{CHAT}/{token}")).status_code == 404


async def test_one_person_one_domain_and_one_domain_one_person(client, make_client, fake):
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 201
    second = await client.post("/own-domain", json={"name": "chat.other.org"})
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
    full = await bob.post("/own-domain", json={"name": "chat.other.org"})
    assert full.status_code == 409 and code(full) == "domains_full"
    await client.delete("/own-domain")
    assert (await bob.post("/own-domain", json={"name": "chat.other.org"})).status_code == 201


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


async def test_provider_down_or_refusing_loses_nothing(client, fake):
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


async def test_a_whole_domain_cannot_be_connected_this_way(client, fake):
    for typed in ("acme.com", "https://acme.co.uk/"):
        refused = await client.post("/own-domain", json={"name": typed})
        assert refused.status_code == 422 and code(refused) == "needs_subdomain"
    assert fake.calls == []


async def test_it_is_asked_to_look_at_dns_as_soon_as_the_records_are_there(client, fake):
    made = (await client.post("/own-domain", json={"name": CHAT})).json()
    asked = f"POST /v1/domains/id-{CHAT}/checks"
    await look_again(client)
    assert asked not in fake.calls
    fake.leads_here.add(CHAT)
    prove(fake, made)
    for _ in range(2):  # it allows this once a minute
        assert (await look_again(client))["status"] == "securing"
    assert fake.calls.count(asked) == 1


async def rows() -> int:
    async with SessionLocal() as db:
        return await db.scalar(select(func.count()).select_from(OwnDomain))


async def test_a_lost_answer_blocks_neither_the_name_nor_a_place(client, fake):
    fake.slow = True
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 503
    # It was made after all, and the row without an owner remembers that.
    assert list(fake.attached) == [CHAT] and await rows() == 1
    assert (await client.get("/own-domain")).json()["domain"] is None
    fake.slow = False
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 201
    assert list(fake.attached) == [CHAT] and await rows() == 1


async def test_a_lost_answer_is_cleared_away_by_itself(client, fake):
    fake.slow = True
    await client.post("/own-domain", json={"name": CHAT})
    fake.slow = False
    await service.tend()
    assert fake.attached == {} and await rows() == 0


@pytest.mark.parametrize("status", [0, 401, 402, 403, 429])
async def test_what_was_certainly_not_made_leaves_nothing_behind(client, fake, status):
    fake.down = status
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 503
    assert await rows() == 0


async def test_a_wrong_key_does_not_forget_what_has_to_be_removed(client, fake):
    """A row whose domain is still at the provider stays, whatever a later try says."""
    await connected(client, fake)
    fake.down = 500
    await client.delete("/own-domain")
    fake.down = 401
    assert (await client.post("/own-domain", json={"name": CHAT})).status_code == 503
    assert await rows() == 1
    fake.down = None
    await service.tend()
    assert fake.attached == {} and await rows() == 0


async def test_a_domain_that_is_still_at_the_provider_is_taken_over(client, fake):
    fake.attached[CHAT] = f"id-{CHAT}"  # left over, and no row knows of it
    fake.works(CHAT)
    fake.txt[f"{CHALLENGE}.{CHAT}"] = "custom-domain-verify=0"  # the record of whoever had it
    made = await client.post("/own-domain", json={"name": CHAT})
    assert made.status_code == 201 and made.json()["status"] == "waiting"
    assert (await look_again(client))["status"] == "waiting"  # it takes a new one


async def test_working_means_that_a_visit_got_there(client, fake):
    made = (await client.post("/own-domain", json={"name": CHAT})).json()
    fake.works(CHAT)
    await look_again(client)
    assert fake.visits == []  # nobody is visited before the name is proven
    prove(fake, made)
    fake.nameless.add(CHAT)  # the page opens, and would find no chat
    assert (await look_again(client))["status"] == "securing"
    fake.nameless.clear()
    assert (await look_again(client))["status"] == "working"
    fake.https.clear()  # one bad visit says little
    assert (await look_again(client))["status"] == "working"


async def test_silent_dns_does_not_switch_a_domain_off(client, fake):
    await connected(client, fake)
    fake.dns_silent = True
    domain = await look_again(client)
    assert domain["status"] == "working"
    assert all(record["found"] for record in domain["records"])
    fake.dns_silent = False
    fake.txt.clear()  # an answer without the record is something else
    assert (await look_again(client))["status"] == "broken"


async def test_one_bad_domain_does_not_stop_the_others(client, make_client, fake, monkeypatch):
    await connected(client, fake)
    bob = await make_client()
    await connected(bob, fake, "chat.other.org")
    await client.delete("/own-domain")
    fake.attached[CHAT] = f"id-{CHAT}"
    async with SessionLocal() as db:
        db.add(OwnDomain(name=CHAT, provider_id=f"id-{CHAT}"))
        await db.execute(update(OwnDomain).values(checked_at=ago(hours=4)))
        await db.commit()
    remove = hosted.remove

    async def fails(provider_id: str) -> None:
        if provider_id == f"id-{CHAT}":
            raise hosted.ProviderDown
        await remove(provider_id)

    monkeypatch.setattr(hosted, "remove", fails)
    fake.calls.clear()
    await service.tend()
    assert "GET /v1/domains/id-chat.other.org" in fake.calls


async def test_removing_takes_it_off_provider_even_when_that_fails_at_first(client, fake):
    await connected(client, fake)
    fake.down = 0
    assert (await client.delete("/own-domain")).status_code == 204
    assert (await client.get("/own-domain")).json()["domain"] is None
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
    prove(fake, (await client.get("/own-domain")).json()["domain"])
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


async def test_a_domain_removed_at_provider_fails_closed(client, fake):
    await connected(client, fake)
    fake.attached.clear()
    assert (await look_again(client))["status"] == "broken"
    assert fake.attached == {}


async def test_two_checks_at_once_ask_provider_once(client, fake):
    await connected(client, fake)
    fake.calls.clear()
    assert (await client.post("/own-domain/check")).json()["status"] == "working"
    assert fake.calls == []


# --- our own server with Caddy, as the other way

EDGE = "domains.example.net"


@pytest.fixture
def both(fake, monkeypatch):
    monkeypatch.setattr(get_settings(), "caddy_host", EDGE)

    async def addresses(host: str) -> list[str]:
        assert host == EDGE
        return ["203.0.113.7"]

    monkeypatch.setattr(caddy, "_addresses", addresses)
    return fake


async def through_caddy(client, fake, name: str = CHAT) -> dict:
    made = await client.post("/own-domain", json={"name": name, "provider": "caddy"})
    assert made.status_code == 201, made.text
    return made.json()


async def asks(anonymous, name: str) -> int:
    return (await anonymous.get("/own-domain/allowed", params={"domain": name})).status_code


async def test_a_domain_through_caddy(client, anonymous, both):
    domain = await through_caddy(client, both)
    assert both.calls == []  # Custom Domain API hears nothing of it
    cname, _ = domain["records"]
    assert (cname["type"], cname["value"]) == ("CNAME", f"{EDGE}.")
    both.works(CHAT)
    both.attached[CHAT] = "by Caddy"  # for the stand-in of a visit
    assert (await look_again(client))["status"] == "waiting"
    assert await asks(anonymous, CHAT) == 404  # no certificate before the proof
    prove(both, domain)
    assert (await look_again(client))["status"] == "working"
    assert await asks(anonymous, CHAT) == await asks(anonymous, "CHAT.acme.com.") == 200
    _, token = await shared_chat(client)
    assert (await anonymous.get(f"/shares/at/{CHAT}/{token}")).status_code == 200
    both.txt.clear()
    assert (await look_again(client))["status"] == "broken"
    assert await asks(anonymous, CHAT) == 404  # so it is not renewed either
    await client.delete("/own-domain")
    assert both.calls == [] and await rows() == 0


async def test_a_certificate_may_be_made_in_the_middle_of_the_first_visit(client, anonymous, both):
    """Caddy asks while the API is opening the domain, so the answer has to be there by then."""
    domain = await through_caddy(client, both)
    both.works(CHAT)
    both.attached[CHAT] = "by Caddy"
    prove(both, domain)
    asked = []
    visit = service.fetch_json

    async def first_visit(url: str, max_bytes: int) -> dict:
        asked.append(await asks(anonymous, CHAT))
        return await visit(url, max_bytes)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(service, "fetch_json", first_visit)
        assert (await look_again(client))["status"] == "working"
    assert asked == [200]


async def test_caddy_gets_no_certificate_for_anything_else(client, anonymous, both, monkeypatch):
    await connected(client, both)  # through Custom Domain API, which has its own
    assert await asks(anonymous, CHAT) == 404
    for name in ("acme.com", "evil.test", "", "x" * 300, "ask.example.com"):
        assert await asks(anonymous, name) == 404, name
    assert await asks(anonymous, EDGE) == 200  # the server itself
    monkeypatch.setattr(get_settings(), "caddy_host", "")
    assert await asks(anonymous, EDGE) == 404


async def test_a_whole_domain_gets_the_address_of_the_server(client, both):
    domain = await through_caddy(client, both, "acme.com")
    assert domain["records"][0] == {
        "type": "A",
        "host": "@",
        "name": "acme.com",
        "value": "203.0.113.7",
        "found": False,
    }


async def test_a_whole_domain_goes_through_caddy_only(client, both):
    name = {"name": "acme.com"}
    refused = await client.post("/own-domain", json=name | {"provider": "hosted"})
    assert refused.status_code == 422 and code(refused) == "needs_subdomain"
    assert (await client.post("/own-domain", json=name)).json()["provider"] == "caddy"
    assert both.calls == []


async def test_each_way_has_its_own_places(client, make_client, both, monkeypatch):
    monkeypatch.setattr(get_settings(), "max_own_domains", 1)
    monkeypatch.setattr(get_settings(), "max_caddy_domains", 2)

    async def used(who) -> dict:
        found = (await who.get("/own-domain")).json()["providers"]
        return {each["id"]: (each["used"], each["limit"]) for each in found}

    assert await used(client) == {"hosted": (0, 1), "caddy": (0, 2)}
    await client.post("/own-domain", json={"name": "chat.one.org", "provider": "hosted"})
    bob, eve, tom = await make_client(), await make_client(), await make_client()
    full = await bob.post("/own-domain", json={"name": "chat.two.org", "provider": "hosted"})
    assert full.status_code == 409 and code(full) == "domains_full"
    assert (await bob.post("/own-domain", json={"name": "chat.two.org"})).json()[
        "provider"
    ] == "caddy"
    await through_caddy(eve, both, "three.org")
    assert await used(tom) == {"hosted": (1, 1), "caddy": (2, 2)}
    assert code(await tom.post("/own-domain", json={"name": "four.org"})) == "domains_full"
    await client.delete("/own-domain")
    assert await used(tom) == {"hosted": (0, 1), "caddy": (2, 2)}
    bad = await tom.post("/own-domain", json={"name": "four.org", "provider": "other"})
    assert bad.status_code == 422


async def test_a_limit_of_zero_offers_it_to_nobody(
    client, make_client, anonymous, fake, monkeypatch
):
    """So the owner can try the server with a browser before anyone sees it."""
    settings = get_settings()
    monkeypatch.setattr(settings, "custom_domain_api_key", "")
    monkeypatch.setattr(settings, "caddy_host", EDGE)
    await through_caddy(client, fake)
    monkeypatch.setattr(settings, "max_caddy_domains", 0)
    bob = await make_client()
    assert (await bob.get("/own-domain")).json()["offered"] is False
    assert code(await bob.post("/own-domain", json={"name": "bob.org"})) == "domains_full"
    assert await asks(anonymous, EDGE) == 200
    assert (await client.get("/own-domain")).json()["offered"] is True  # theirs goes on


async def test_turning_one_way_off_ends_its_domains_and_no_others(
    client, make_client, anonymous, both, monkeypatch
):
    await connected(client, both)
    _, token = await shared_chat(client)
    bob = await make_client()
    domain = await through_caddy(bob, both, "bob.org")
    both.works("bob.org")
    both.attached["bob.org"] = "by Caddy"
    prove(both, domain)
    assert (await look_again(bob))["status"] == "working"
    _, other = await shared_chat(bob)
    monkeypatch.setattr(get_settings(), "custom_domain_api_key", "")
    assert (await anonymous.get(f"/shares/at/{CHAT}/{token}")).status_code == 404
    assert (await anonymous.get(f"/shares/at/bob.org/{other}")).status_code == 200
    await age(created_at=ago(days=90), worked_at=None)
    await service.tend()  # leaves alone what it cannot clear away at Custom Domain API
    assert await rows() == 2


async def test_a_visit_that_fails_once_does_not_end_a_domain_through_caddy(client, both):
    domain = await through_caddy(client, both)
    both.works(CHAT)
    both.attached[CHAT] = "by Caddy"
    prove(both, domain)
    assert (await look_again(client))["status"] == "working"
    both.https.clear()
    assert (await look_again(client))["status"] == "working"
    both.leads_here.clear()
    assert (await look_again(client))["status"] == "broken"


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
    await connected(bob, fake, "chat.bob.org")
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
    await connected(client, fake, "chat.other.org")
    assert (await client.get(f"/threads/{thread_id}/share")).json()["own"]["name"] is None


async def test_a_name_does_not_follow_to_the_next_domain(client, fake):
    """Not even while the old one is still at Vercel."""
    await connected(client, fake)
    thread_id, _ = await shared_chat(client)
    await client.put(f"/threads/{thread_id}/share/name", json={"name": "rent"})
    await age(user_id=None)  # as the loop does after 30 days without working
    await connected(client, fake, "chat.other.org")
    assert (await client.get(f"/threads/{thread_id}/share")).json()["own"]["name"] is None
    [share] = (await client.get("/shares")).json()
    assert share["own"]["name"] is None
    again = await client.put(f"/threads/{thread_id}/share/name", json={"name": "lease"})
    assert again.json()["own"]["url"] == "https://chat.other.org/lease"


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
    statuses = [(await anonymous.get(f"/shares/at/{CHAT}/n{i}")).status_code for i in range(241)]
    assert statuses[:240] == [404] * 240 and statuses[240] == 429
    # One busy domain does not close the others.
    assert (await anonymous.get("/shares/at/chat.other.org/rent")).status_code == 404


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
