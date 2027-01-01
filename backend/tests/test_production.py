"""The parts that wait for keys: Google sign-in, cloud storage and hosted settings.

Google and Supabase are played by small fakes, so no request leaves the computer.
"""

from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from sqlalchemy import func, update

from app import storage
from app.api import google
from app.core.config import Settings, get_settings
from app.db.models import User
from app.db.session import SessionLocal
from app.main import app
from tests.passkey_device import Device, add_passkey, use_passkey


@pytest.fixture
def fake_web(monkeypatch):
    """Sends every outgoing request to the handler the test installs."""
    real = httpx.AsyncClient

    def install(handler):
        def client(**options):
            return real(transport=httpx.MockTransport(handler), **options)

        monkeypatch.setattr(google.httpx, "AsyncClient", client)

    yield install
    monkeypatch.undo()


@pytest.fixture
def browser():
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1")


@pytest.fixture
def google_keys(monkeypatch):
    monkeypatch.setattr(get_settings(), "google_client_id", "id")
    monkeypatch.setattr(get_settings(), "google_client_secret", "secret")


def google_says(**profile):
    profile = {"sub": "g-1", "email": "Ann@Example.com", "email_verified": True} | profile

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth2.googleapis.com":
            form = parse_qs(request.content.decode())
            assert form["code"] == ["the-code"] and form["code_verifier"][0]
            return httpx.Response(200, json={"access_token": "token"})
        assert request.headers["authorization"] == "Bearer token"
        return httpx.Response(200, json=profile)

    return handler


async def go_through_google(browser, **params) -> httpx.Response:
    begun = await browser.get("/auth/google", params=params)
    query = parse_qs(urlparse(begun.headers["location"]).query)
    assert query["redirect_uri"] == ["http://localhost:3000/api/v1/auth/google/callback"]
    params = {"code": "the-code", "state": query["state"][0]}
    return await browser.get("/auth/google/callback", params=params)


async def test_google_is_offered_only_with_keys(browser, monkeypatch):
    monkeypatch.setattr(get_settings(), "google_client_id", "")
    assert (await browser.get("/auth/options")).json() == {"google": False}
    assert (await browser.get("/auth/google")).status_code == 404


async def test_google_makes_an_account_once_and_can_delete_it(browser, google_keys, fake_web):
    fake_web(google_says(name="Ann  Lee"))
    assert (await browser.get("/auth/options")).json() == {"google": True}
    done = await go_through_google(browser)
    assert done.headers["location"] == "http://localhost:3000/app"
    first = (await browser.get("/account")).json()
    assert first["name"] == "Ann Lee" and first["email"] == "ann@example.com"
    assert first["has_password"] is False
    await go_through_google(browser)
    assert (await browser.get("/account")).json()["id"] == first["id"]
    # There is no password to type, so being signed in is enough.
    assert (await browser.request("DELETE", "/account", json={})).status_code == 204


async def test_google_takes_over_an_account_with_the_same_email(
    browser, make_client, google_keys, fake_web
):
    stranger = await make_client("ann@example.com")
    fake_web(google_says())
    await go_through_google(browser)
    assert (await browser.get("/account")).status_code == 200
    assert (await stranger.get("/account")).status_code == 401
    old = {"email": "ann@example.com", "password": "correct horse"}
    assert (await stranger.post("/auth/sign-in", json=old)).status_code == 401


async def test_google_does_not_skip_the_second_step(browser, google_keys, fake_web):
    fake_web(google_says())
    await go_through_google(browser)
    added = await add_passkey(browser, laptop := Device())
    await browser.post("/auth/sign-out")
    done = await go_through_google(browser, next="/app/settings?a=1#security")
    place = urlparse(done.headers["location"])
    assert place.path == "/sign-in/two-step"
    assert parse_qs(place.query) == {"next": ["/app/settings?a=1#security"]}
    assert (await browser.get("/account")).status_code == 401
    assert (await browser.get("/auth/second-step")).json()["second_step"]["passkey"]
    assert (await use_passkey(browser, laptop)).status_code == 200

    # With a backup code this person gets a first password, and is signed in.
    await browser.post("/auth/sign-out")
    await go_through_google(browser)
    code = {"code": added.json()["backup_codes"][0]}
    assert (await browser.post("/auth/second-step", json=code)).json() == {"new_password": True}
    waiting = (await browser.get("/auth/new-password")).json()
    assert waiting == {"has_password": False, "signs_in": True, "older_changes": 0}
    await browser.post("/auth/new-password", json={"password": "a first password"})
    assert (await browser.get("/account")).json()["has_password"] is True


async def test_google_comes_back_to_our_own_pages_only(browser, google_keys, fake_web):
    fake_web(google_says())
    for asked, given in {
        "/app/settings#security": "/app/settings#security",
        "/connect?client_id=x&state=y": "/connect?client_id=x&state=y",
        "/connected": "/app",
        f"/connect?state={'x' * 4000}": "/app",  # too long for a cookie
        "/hi//evil.example": "/app",
        "//evil.example": "/app",
        "/app@evil.example": "/app",
        "/app/\\evil.example": "/app",
    }.items():
        done = await go_through_google(browser, next=asked)
        assert done.headers["location"] == f"http://localhost:3000{given}"


async def test_google_takes_the_second_step_of_a_stranger_away(
    browser, make_client, google_keys, fake_web
):
    stranger = await make_client("ann@example.com")
    codes = (await add_passkey(stranger, laptop := Device())).json()["backup_codes"]
    old = {"email": "ann@example.com", "password": codes[0]}
    assert (await stranger.post("/auth/sign-in", json=old)).json() == {"new_password": True}
    fake_web(google_says())
    await go_through_google(browser)
    assert (await browser.get("/security")).json()["on"] is False
    # Neither the passkey, nor a backup code, nor the password they were about to choose.
    assert (await use_passkey(stranger, laptop)).status_code == 401
    old["password"] = codes[1]
    assert (await stranger.post("/auth/sign-in", json=old)).status_code == 401
    late = await stranger.post("/auth/new-password", json={"password": "a new password"})
    assert late.status_code == 401


async def test_google_asks_a_proven_owner_for_the_second_step(
    browser, make_client, google_keys, fake_web
):
    owner = await make_client("ann@example.com")
    async with SessionLocal() as db:
        await db.execute(update(User).values(email_verified_at=func.now()))
        await db.commit()
    await add_passkey(owner, laptop := Device())
    fake_web(google_says())
    done = await go_through_google(browser)
    assert urlparse(done.headers["location"]).path == "/sign-in/two-step"
    assert (await browser.get("/account")).status_code == 401
    assert (await use_passkey(browser, laptop)).status_code == 200
    # The password and the other session are still theirs.
    assert (await owner.get("/account")).json()["has_password"] is True


@pytest.mark.parametrize("problem", ["state", "unverified", "google down"])
async def test_google_sign_in_can_fail(browser, google_keys, fake_web, problem):
    if problem == "google down":
        fake_web(lambda _: httpx.Response(500))
    else:
        fake_web(google_says(email_verified=problem != "unverified"))
    if problem == "state":
        await browser.get("/auth/google")
        params = {"code": "the-code", "state": "forged"}
        done = await browser.get("/auth/google/callback", params=params)
    else:
        done = await go_through_google(browser)
    assert done.headers["location"].endswith("/sign-in?error=google")
    assert (await browser.get("/account")).status_code == 401


async def test_files_go_to_supabase_when_its_keys_are_set(monkeypatch, fake_web):
    monkeypatch.setattr(get_settings(), "supabase_url", "https://project.supabase.co")
    monkeypatch.setattr(get_settings(), "supabase_secret_key", "sb_secret_x")
    kept = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["apikey"] == "sb_secret_x"
        path = request.url.path
        assert path.startswith("/storage/v1/object/documents/")
        if request.method == "POST":
            kept[path] = request.content
            return httpx.Response(200, json={})
        if path not in kept:
            return httpx.Response(400, json={"error": "not_found"})
        if request.method == "DELETE":
            del kept[path]
            return httpx.Response(200, json={})
        return httpx.Response(200, content=kept[path])

    fake_web(handler)
    await storage.save("w/a.pdf", b"data")
    assert await storage.load("w/a.pdf") == b"data"
    await storage.delete("w/a.pdf")
    await storage.delete("w/a.pdf")  # already gone is fine
    with pytest.raises(httpx.HTTPStatusError):
        await storage.load("w/a.pdf")


def test_hosted_settings():
    settings = Settings(
        database_url="postgres://u:p@host:5432/postgres?sslmode=require",
        web_url="https://ask.example/",
        cors_origins="https://other.example/",
    )
    assert settings.database_url == "postgresql+asyncpg://u:p@host:5432/postgres?ssl=require"
    assert settings.origins == ["https://ask.example", "https://other.example"]
    assert settings.cookie_secure
    assert not Settings(web_url="http://localhost:3000").cookie_secure
