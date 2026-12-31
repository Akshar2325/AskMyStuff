"""Verifying an email address at sign-up. A stand-in replaces the mail server."""

import asyncio
import datetime as dt
import uuid
from dataclasses import dataclass

import httpx
import pytest
from sqlalchemy import text, update

from app.core.config import get_settings
from app.core.security import hash_token
from app.db.models import EmailCheck, User
from app.db.session import SessionLocal, engine
from app.main import app
from tests.test_production import browser, fake_web, go_through_google, google_keys, google_says

__all__ = ["browser", "fake_web", "google_keys"]  # fixtures

PASSWORD = "correct horse"


@dataclass
class Email:
    to: str
    code: str
    token: str

    @property
    def wrong(self) -> str:
        return f"{(int(self.code) + 1) % 10**6:06}"


class Inbox(list):
    works = True

    async def take(self, to: str, code: str, link: str) -> bool:
        if self.works:
            self.append(Email(to, code, link.split("/verify-email?token=")[1]))
        return self.works


@pytest.fixture
def inbox(monkeypatch):
    inbox = Inbox()
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.example.org")
    monkeypatch.setattr("app.api.email_check.send_verification", inbox.take)
    return inbox


@pytest.fixture
def notices(monkeypatch):
    sent = []

    async def take(*args):
        sent.append(args)

    monkeypatch.setattr("app.api.auth.send_security_notice", take)
    return sent


async def due(client) -> bool:
    return (await client.get("/account")).json()["email_check_due"]


def code_of(response: httpx.Response) -> str:
    return response.json()["error"]["code"]


async def older(**by) -> None:
    """Move every sent email into the past."""
    async with SessionLocal() as db:
        await db.execute(update(EmailCheck).values(sent_at=EmailCheck.sent_at - dt.timedelta(**by)))
        await db.commit()


async def user_row(email: str) -> dict | None:
    async with engine.connect() as db:
        found = await db.execute(text("SELECT * FROM users WHERE email = :e"), {"e": email})
        row = found.mappings().first()
        return dict(row) if row else None


# --- the way through ---


async def test_the_code_opens_the_account(make_client, inbox):
    client = await make_client("ann@example.com")
    assert [email.to for email in inbox] == ["ann@example.com"]
    assert await due(client)
    state = (await client.get("/auth/verify-email")).json()
    assert state == {
        "due": True,
        "email": "ann@example.com",
        "resend_in": pytest.approx(60, abs=3),
        "expired": False,
    }
    done = await client.post("/auth/verify-email", json={"code": inbox[0].code})
    assert done.status_code == 204
    assert not await due(client)
    assert (await client.get("/documents")).status_code == 200
    assert (await user_row("ann@example.com"))["email_verified_at"] is not None
    # Used up, and asking again is no error: another device may have been faster.
    link = await client.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert link.status_code == 400
    assert (
        await client.post("/auth/verify-email", json={"code": inbox[0].wrong})
    ).status_code == 204
    assert code_of(await client.post("/auth/verify-email/resend")) == "already_verified"


async def test_the_link_works_on_another_device_and_signs_nobody_in(make_client, anonymous, inbox):
    client = await make_client("ann@example.com")
    done = await anonymous.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert done.status_code == 200 and done.json() == {"email": "ann@example.com"}
    assert not anonymous.cookies and "set-cookie" not in done.headers
    assert not await due(client)
    assert (await client.get("/auth/verify-email")).json()["due"] is False
    again = await anonymous.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert code_of(again) == "bad_link"


async def test_an_account_that_waits_can_do_nothing_else(make_client, inbox):
    client = await make_client("ann@example.com")
    allowed = {
        ("GET", "/account"),
        ("DELETE", "/account"),
        ("POST", "/auth/sign-out"),
        ("GET", "/auth/verify-email"),
        ("POST", "/auth/verify-email"),
        ("POST", "/auth/verify-email/resend"),
        ("POST", "/auth/verify-email/address"),
    }
    # Needs no account at all.
    public = {
        ("GET", "/health"),
        ("GET", "/auth/options"),
        ("GET", "/auth/google"),
        ("GET", "/auth/google/callback"),
        ("POST", "/auth/sign-up"),
        ("POST", "/auth/sign-in"),
        ("POST", "/auth/forgot-password"),
        ("POST", "/auth/reset-password"),
        ("POST", "/auth/verify-email/link"),
        ("GET", "/auth/second-step"),
        ("POST", "/auth/second-step"),
        ("POST", "/auth/second-step/passkey-options"),
        ("POST", "/auth/passkey-options"),
        ("POST", "/auth/passkey"),
        ("GET", "/auth/new-password"),
        ("POST", "/auth/new-password"),
        ("GET", "/shares/{token}"),
    }
    seen = set()
    # Every endpoint there is, so a new one is covered as well.
    for path, methods in app.openapi()["paths"].items():
        path = path.removeprefix("/api/v1")
        for method in methods:
            seen.add((method.upper(), path))
            if (method.upper(), path) in allowed | public:
                continue
            address = path.replace("{", "").replace("}", "")
            for name in (
                "document_id",
                "thread_id",
                "project_id",
                "memory_id",
                "chunk_id",
                "passkey_id",
            ):
                address = address.replace(name, str(uuid.uuid4()))
            response = await client.request(method.upper(), address)
            assert response.status_code == 403, (method, path)
            assert code_of(response) == "verify_email", (method, path)
    assert allowed | public <= seen


async def test_an_account_that_waits_can_sign_in_sign_out_and_be_deleted(make_client, inbox):
    client = await make_client("ann@example.com")
    assert (await client.post("/auth/sign-out")).status_code == 204
    body = {"email": "ann@example.com", "password": PASSWORD}
    signed_in = await client.post("/auth/sign-in", json=body)
    assert signed_in.status_code == 200 and signed_in.json()["email_check_due"] is True
    wrong = await client.request("DELETE", "/account", json={"password": "nope"})
    assert wrong.status_code == 403
    gone = await client.request("DELETE", "/account", json={"password": PASSWORD})
    assert gone.status_code == 204
    assert await user_row("ann@example.com") is None


# --- nobody is locked out ---


async def test_without_a_mail_server_nobody_is_asked(client, monkeypatch):
    assert not await due(client)
    assert (await client.get("/documents")).status_code == 200


async def test_an_email_that_cannot_be_sent_is_not_asked_for(make_client, inbox):
    inbox.works = False
    client = await make_client("ann@example.com")
    assert not await due(client)
    assert (await client.get("/documents")).status_code == 200
    row = await user_row("ann@example.com")
    assert row["email_verified_at"] is None and row["email_check_due"] is False
    async with engine.connect() as db:
        assert await db.scalar(text("SELECT count(*) FROM email_checks")) == 0


@pytest.mark.parametrize("path", ["/auth/verify-email/resend", "/auth/verify-email/address"])
async def test_mail_that_breaks_later_opens_the_account(make_client, inbox, path):
    client = await make_client("ann@example.com")
    await older(seconds=61)
    inbox.works = False
    state = await client.post(path, json={"email": "new@example.com"})
    assert state.status_code == 200 and state.json()["due"] is False
    assert not await due(client)


async def test_sign_up_answers_after_the_email_was_handed_over(make_client, inbox, monkeypatch):
    """The account already waits while the email is on its way, so nothing slips through before."""
    seen = []

    async def slow(to, code, link):
        seen.append(await user_row(to))
        return True

    monkeypatch.setattr("app.api.email_check.send_verification", slow)
    await make_client("ann@example.com")
    assert seen[0]["email_check_due"] is True


# --- wrong, old and repeated codes ---


async def test_five_wrong_tries_end_a_code(make_client, inbox):
    client = await make_client("ann@example.com")
    # At the same time, so that they cannot all be counted as the first one.
    wrong = [client.post("/auth/verify-email", json={"code": inbox[0].wrong}) for _ in range(8)]
    codes = [code_of(response) for response in await asyncio.gather(*wrong)]
    assert sorted(codes) == ["code_expired"] * 3 + ["wrong_code"] * 5
    right = await client.post("/auth/verify-email", json={"code": inbox[0].code})
    assert code_of(right) == "code_expired" and await due(client)
    assert (await client.get("/auth/verify-email")).json()["expired"] is True
    # The button in the email still works: only its owner has it.
    link = await client.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert link.status_code == 200 and not await due(client)


async def test_the_fifth_try_may_be_right(make_client, inbox):
    client = await make_client("ann@example.com")
    for _ in range(4):
        await client.post("/auth/verify-email", json={"code": inbox[0].wrong})
    right = await client.post("/auth/verify-email", json={"code": inbox[0].code})
    assert right.status_code == 204


async def test_code_and_link_stop_after_15_minutes(make_client, inbox):
    client = await make_client("ann@example.com")
    await older(minutes=14, seconds=50)
    assert (await client.get("/auth/verify-email")).json()["expired"] is False
    await older(seconds=11)
    assert (await client.get("/auth/verify-email")).json()["expired"] is True
    old = await client.post("/auth/verify-email", json={"code": inbox[0].code})
    assert code_of(old) == "code_expired"
    link = await client.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert code_of(link) == "bad_link"
    assert await due(client)


async def test_a_new_code_needs_a_minute_and_ends_the_old_one(make_client, inbox):
    client = await make_client("ann@example.com")
    early = await client.post("/auth/verify-email/resend")
    assert code_of(early) == "email_on_its_way"
    assert early.status_code == 429 and 0 < int(early.headers["retry-after"]) <= 60
    await older(seconds=61)
    assert (await client.get("/auth/verify-email")).json()["resend_in"] == 0
    # Two at once, for example from two tabs, send one email.
    both = await asyncio.gather(*[client.post("/auth/verify-email/resend") for _ in range(2)])
    assert sorted(response.status_code for response in both) == [200, 429]
    assert len(inbox) == 2 and inbox[1].token != inbox[0].token
    link = await client.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert code_of(link) == "bad_link"
    if inbox[0].code != inbox[1].code:
        old = await client.post("/auth/verify-email", json={"code": inbox[0].code})
        assert code_of(old) == "wrong_code"
    new = await client.post("/auth/verify-email", json={"code": inbox[1].code})
    assert new.status_code == 204


async def test_emails_are_limited_for_each_hour(make_client, inbox):
    client = await make_client("ann@example.com")
    for _ in range(4):
        await older(seconds=61)
        assert (await client.post("/auth/verify-email/resend")).status_code == 200
    await older(seconds=61)
    sixth = await client.post("/auth/verify-email/resend")
    assert sixth.status_code == 429 and sixth.json()["error"]["values"]["unit"] == "minutes"
    # Another address does not help, and a refused change changes nothing.
    other = await client.post("/auth/verify-email/address", json={"email": "b@example.com"})
    assert other.status_code == 429
    assert (await client.get("/account")).json()["email"] == "ann@example.com"
    # Nor does signing up again: the emails would go to the same inbox.
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1"
    ) as again:
        body = {"name": "A", "email": "ann@example.com", "password": PASSWORD}
        assert (await again.post("/auth/sign-up", json=body)).status_code == 429
    assert await due(client) and len(inbox) == 5


async def test_only_hashes_are_stored(make_client, inbox):
    await make_client("ann@example.com")
    async with SessionLocal() as db:
        user = (await user_row("ann@example.com"))["id"]
        check = await db.get(EmailCheck, user)
        assert check.token_hash == hash_token(inbox[0].token)
        # A slow hash with a salt. A fast one of a million codes could simply be tried.
        assert check.code_hash.startswith("$argon2") and inbox[0].code not in check.code_hash


# --- someone else's address ---


async def test_a_new_sign_up_replaces_an_account_that_never_verified(make_client, inbox):
    stranger = await make_client("ann@example.com")
    ann = await make_client("ann@example.com")
    assert (await stranger.get("/account")).status_code == 401
    # The stranger's code is dead, and it belongs to no account anymore.
    link = await ann.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert code_of(link) == "bad_link"
    assert (await ann.post("/auth/verify-email", json={"code": inbox[1].code})).status_code == 204
    # Now the address is taken, for a sign-up and for a change of address.
    body = {"name": "A", "email": "ann@example.com", "password": PASSWORD}
    assert code_of(await stranger.post("/auth/sign-up", json=body)) == "email_taken"
    other = await make_client("other@example.com")
    taken = await other.post("/auth/verify-email/address", json={"email": "Ann@example.com"})
    assert code_of(taken) == "email_taken"
    assert (await other.get("/account")).json()["email"] == "other@example.com"
    assert (await ann.get("/account")).status_code == 200


async def test_an_account_that_was_never_asked_is_not_replaced(make_client, inbox):
    inbox.works = False
    ann = await make_client("ann@example.com")
    inbox.works = True
    body = {"name": "A", "email": "ann@example.com", "password": PASSWORD}
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1"
    ) as other:
        assert code_of(await other.post("/auth/sign-up", json=body)) == "email_taken"
    assert (await ann.get("/account")).status_code == 200


async def test_the_address_can_be_corrected(make_client, anonymous, inbox):
    client = await make_client("anm@example.com")
    waiting = await make_client("ann@example.com")  # a stranger, who does not get to keep it
    changed = await client.post("/auth/verify-email/address", json={"email": "ann@example.com"})
    assert changed.status_code == 200
    assert changed.json()["email"] == "ann@example.com" and changed.json()["resend_in"] > 55
    assert (await waiting.get("/account")).status_code == 401
    # The code and link that went to the old address do not verify the new one.
    old = await anonymous.post("/auth/verify-email/link", json={"token": inbox[0].token})
    assert code_of(old) == "bad_link"
    assert inbox[-1].to == "ann@example.com"
    done = await client.post("/auth/verify-email", json={"code": inbox[-1].code})
    assert done.status_code == 204
    assert (await user_row("ann@example.com"))["email_verified_at"] is not None
    late = await client.post("/auth/verify-email/address", json={"email": "x@example.com"})
    assert code_of(late) == "already_verified"


async def test_the_owners_address_cannot_be_taken(make_client, inbox, monkeypatch):
    client = await make_client("ann@example.com")
    monkeypatch.setattr(get_settings(), "admin_emails", "boss@example.com")
    taken = await client.post("/auth/verify-email/address", json={"email": "Boss@example.com"})
    assert code_of(taken) == "email_taken"
    assert (await client.get("/account")).json()["email"] == "ann@example.com"


async def test_a_reset_link_in_the_old_inbox_does_not_open_the_new_address(
    make_client, anonymous, inbox, notices, monkeypatch
):
    links = []

    async def capture(to, link):
        links.append(link)

    monkeypatch.setattr("app.api.auth.send_reset_link", capture)
    client = await make_client("anm@example.com")
    await anonymous.post("/auth/forgot-password", json={"email": "anm@example.com"})
    await client.post("/auth/verify-email/address", json={"email": "ann@example.com"})
    body = {"token": links[0].split("token=")[1], "password": "a new password"}
    assert code_of(await anonymous.post("/auth/reset-password", json=body)) == "bad_link"
    assert notices == []


async def test_a_new_password_is_reported_by_email(make_client, notices, monkeypatch):
    links = []

    async def capture(to, link):
        links.append(link)

    monkeypatch.setattr("app.api.auth.send_reset_link", capture)
    client = await make_client("ann@example.com")
    await client.post("/auth/forgot-password", json={"email": "ann@example.com"})
    body = {"token": links[0].split("token=")[1], "password": "a new password"}
    assert (await client.post("/auth/reset-password", json=body)).status_code == 204
    assert len(notices) == 1 and notices[0][:2] == ("ann@example.com", "Your password was changed")


async def test_every_endpoint_here_belongs_to_the_one_who_asks(make_client, inbox):
    ann, bob = await make_client("ann@example.com"), await make_client("bob@example.com")
    if inbox[0].code != inbox[1].code:
        other = await bob.post("/auth/verify-email", json={"code": inbox[0].code})
        assert code_of(other) == "wrong_code"
    assert (await bob.get("/auth/verify-email")).json()["email"] == "bob@example.com"
    assert await due(ann) and await due(bob)


async def test_signed_out_people_get_nothing(anonymous):
    for method, path in (("GET", ""), ("POST", ""), ("POST", "/resend"), ("POST", "/address")):
        body = {"code": "123456", "email": "a@example.com"}
        response = await anonymous.request(method, f"/auth/verify-email{path}", json=body)
        assert response.status_code == 401


# --- Google ---


async def test_google_keeps_the_password_of_a_verified_account(
    make_client, browser, google_keys, fake_web, inbox
):
    ann = await make_client("ann@example.com")
    await ann.post("/auth/verify-email", json={"code": inbox[0].code})
    fake_web(google_says())
    await go_through_google(browser)
    assert (await browser.get("/account")).json()["id"] == (await ann.get("/account")).json()["id"]
    body = {"email": "ann@example.com", "password": PASSWORD}
    assert (await ann.post("/auth/sign-in", json=body)).status_code == 200


async def test_google_takes_an_account_that_never_verified(
    make_client, browser, google_keys, fake_web, inbox
):
    stranger = await make_client("ann@example.com")
    fake_web(google_says())
    await go_through_google(browser)
    assert (await browser.get("/account")).json()["email_check_due"] is False
    assert (await stranger.get("/account")).status_code == 401
    body = {"email": "ann@example.com", "password": PASSWORD}
    assert (await stranger.post("/auth/sign-in", json=body)).status_code == 401
    assert (await user_row("ann@example.com"))["email_verified_at"] is not None


async def test_a_new_google_account_counts_as_verified(browser, google_keys, fake_web, inbox):
    fake_web(google_says())
    await go_through_google(browser)
    row = await user_row("ann@example.com")
    assert row["email_verified_at"] is not None and row["email_check_due"] is False
    assert inbox == []


async def test_accounts_from_before_are_not_asked():
    async with SessionLocal() as db:
        db.add(User(email="old@example.com", name="Old", password_hash="x"))
        await db.commit()
    assert (await user_row("old@example.com"))["email_check_due"] is False
