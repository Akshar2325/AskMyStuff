"""Connecting an app over OAuth, keys, and everything that must not work."""

import asyncio
import datetime as dt

import pytest
from sqlalchemy import func, select, update

from app.api import deps
from app.api import mcp_auth as auth_api
from app.core.config import get_settings
from app.db.models import McpClient, McpCode, McpConnection, McpToken, User
from app.db.session import SessionLocal
from app.mcp_server import clients, connections, endpoint
from app.two_step import service
from tests.conftest import notices_sent
from tests.mcp_helpers import (
    BACK,
    EVERYTHING,
    MCP,
    OAUTH,
    SITE,
    App,
    came_back,
    key_of,
    make_key,
    outside,
    sign_in,
    status_of,
)

HOUR = dt.timedelta(hours=1)


async def count(table) -> int:
    async with SessionLocal() as db:
        return await db.scalar(select(func.count()).select_from(table))


async def shift(table, column, by: dt.timedelta) -> None:
    async with SessionLocal() as db:
        await db.execute(update(table).values({column: getattr(table, column) - by}))
        await db.commit()


# --- finding the way ---


@pytest.mark.parametrize("path", ["", "/mcp"])
async def test_apps_find_where_to_sign_in(path):
    async with outside() as http:
        server = (await http.get(f"/.well-known/oauth-protected-resource{path}")).json()
        assert server["resource"] == MCP
        assert server["authorization_servers"] == [SITE]
        for name in ("oauth-authorization-server", "openid-configuration"):
            about = (await http.get(f"/.well-known/{name}{path}")).json()
            assert about["issuer"] == SITE
            assert about["authorization_endpoint"] == f"{SITE}/connect"
            assert about["code_challenge_methods_supported"] == ["S256"]
            assert about["client_id_metadata_document_supported"] is True
            assert about["token_endpoint_auth_methods_supported"] == ["none"]
            assert about["authorization_response_iss_parameter_supported"] is True


async def test_a_stranger_is_told_where_to_sign_in():
    async with endpoint.running(), outside() as http:
        answer = await http.post("/mcp", json={})
        assert answer.status_code == 401
        challenge = answer.headers["www-authenticate"]
        assert f'resource_metadata="{SITE}/.well-known/oauth-protected-resource/mcp"' in challenge
        assert 'scope="files:read chats:read ask"' in challenge and "error=" not in challenge
        wrong = await http.post("/mcp", headers={"Authorization": "Bearer ams_access_x"})
        assert wrong.status_code == 401
        assert 'error="invalid_token"' in wrong.headers["www-authenticate"]


async def test_a_browser_is_led_to_the_docs():
    async with outside() as http:
        page = await http.get("/mcp", headers={"Accept": "text/html,*/*"})
        assert (page.status_code, page.headers["location"]) == (303, f"{SITE}/docs/mcp")
        stream = await http.get("/mcp", headers={"Accept": "text/event-stream"})
        assert stream.status_code == 401


async def test_other_websites_and_long_requests_are_refused(client):
    key = await key_of(client)
    headers = {"Accept": "application/json, text/event-stream"}
    async with endpoint.running(), outside(key) as http:
        foreign = await http.post("/mcp", json={}, headers={"Origin": "https://evil.example"})
        assert foreign.status_code == 403
        long = {"jsonrpc": "2.0", "id": 1, "method": "ping", "params": {"x": "a" * 300_000}}
        assert (await http.post("/mcp", json=long, headers=headers)).status_code == 413
        assert (await http.get("/mcp", headers=headers)).status_code == 405


# --- the way itself ---


async def test_an_app_connects_and_is_listed(client):
    app = App()
    registered = (await app.register(token_endpoint_auth_method="client_secret_post")).json()
    assert registered["token_endpoint_auth_method"] == "none" and "client_secret" not in registered
    page = (await client.get("/connect/request", params=app.wish())).json()
    assert page["name"] == "Example app" and page["website"] is None
    assert page["place"] == "app.example.com" and page["on_this_computer"] is False
    assert page["scopes"] == EVERYTHING and page["problem"] is None

    back = await app.allowed_by(client, ["files:read", "ask"])
    assert back["state"] == "the state" and back["iss"] == SITE
    assert (await client.get("/connections")).json()["connections"] == []
    answer = await app.exchange(back["code"])
    tokens = answer.json()
    assert answer.headers["cache-control"] == "no-store"
    assert tokens["scope"] == "files:read ask" and tokens["expires_in"] == 3600
    assert await status_of(tokens["access_token"]) == 200

    listed = (await client.get("/connections")).json()
    assert listed["url"] == MCP
    [row] = listed["connections"]
    assert row["name"] == "Example app" and row["kind"] == "app"
    assert row["place"] == "app.example.com" and row["last_used_at"]
    async with SessionLocal() as db:
        stored = [
            *await db.scalars(select(McpToken.token_hash)),
            *await db.scalars(select(McpConnection.secret_hash)),
            *await db.scalars(select(McpCode.code_hash)),
        ]
    assert not any(t in stored for t in (back["code"], *tokens.values()))


async def test_disconnecting_works_at_once(client):
    app, tokens = await sign_in(client)
    [row] = (await client.get("/connections")).json()["connections"]
    assert (await client.delete(f"/connections/{row['id']}")).status_code == 204
    assert await status_of(tokens["access_token"]) == 401
    assert (await app.refresh(tokens["refresh_token"])).json()["error"] == "invalid_grant"
    key = await key_of(client)
    await sign_in(client)
    assert (await client.delete("/connections")).status_code == 204
    assert await status_of(key) == 401 and await count(McpConnection) == 0


async def test_saying_no(client):
    app = App()
    await app.register()
    body = {"wish": app.wish(), "allow": False}
    back = came_back((await client.post("/connect/request", json=body)).json()["back"])
    assert back == {"error": "access_denied", "state": "the state", "iss": SITE}
    assert await count(McpCode) == 0


async def test_only_what_was_asked_for_can_be_allowed(client):
    app = App()
    await app.register()
    back = await app.allowed_by(client, scope="files:read openid")
    assert (await app.exchange(back["code"])).json()["scope"] == "files:read"
    page = await client.get("/connect/request", params=app.wish(scope="openid"))
    assert page.json()["scopes"] == EVERYTHING


async def test_a_page_of_another_site_cannot_press_allow(client):
    app = App()
    await app.register()
    body = {"wish": app.wish(), "allow": True, "scopes": EVERYTHING}
    refused = await client.post(
        "/connect/request", json=body, headers={"Origin": "https://evil.example"}
    )
    assert refused.status_code == 403
    async with outside() as http:
        assert (await http.post("/api/v1/connect/request", json=body)).status_code == 401


# --- attacks ---


async def test_a_wrong_verifier_ends_the_code(client):
    app = App()
    await app.register()
    code = (await app.allowed_by(client))["code"]
    wrong = await app.exchange(code, code_verifier="x" * 43)
    assert (wrong.status_code, wrong.json()["error"]) == (400, "invalid_grant")
    assert (await app.exchange(code)).json()["error"] == "invalid_grant"


async def test_a_code_used_twice_ends_the_connection(client):
    app = App()
    await app.register()
    code = (await app.allowed_by(client))["code"]
    tokens = (await app.exchange(code)).json()
    assert (await app.exchange(code)).json()["error"] == "invalid_grant"
    assert await status_of(tokens["access_token"]) == 401


async def test_a_code_used_twice_at_the_same_moment_gives_nothing_that_lasts(client):
    app = App()
    await app.register()
    code = (await app.allowed_by(client))["code"]
    answers = await asyncio.gather(*(app.exchange(code) for _ in range(4)))
    assert sorted(a.status_code for a in answers) == [200, 400, 400, 400]
    assert await count(McpConnection) == 0


async def test_a_code_is_for_one_app_one_address_and_two_minutes(client):
    app, other = App(), App()
    await app.register()
    await other.register()

    async def fresh() -> str:
        return (await app.allowed_by(client))["code"]

    for values in (
        {"client_id": other.client_id},
        {"redirect_uri": "https://app.example.com/other"},
    ):
        assert (await app.exchange(await fresh(), **values)).json()["error"] == "invalid_grant"
    code = await fresh()
    answer = await app.exchange(code, resource="https://other.example/mcp")
    assert answer.json()["error"] == "invalid_target"
    await shift(McpCode, "expires_at", HOUR)
    assert (await app.exchange(code)).json()["error"] == "invalid_grant"
    # OAuth 2.1 does not repeat the address, and older apps do not name the server.
    answer = await app.exchange(await fresh(), redirect_uri=None, resource=None)
    assert answer.status_code == 200


async def test_nobody_is_sent_to_an_address_that_was_not_registered(client):
    app = App()
    await app.register()
    for address in (
        "https://evil.example/callback",
        BACK + "/more",
        BACK + "?a=1",
        BACK.replace("https", "http"),
        "https://app.example.com@evil.example/callback",
        "javascript:alert(1)",
    ):
        wish = app.wish(redirect_uri=address)
        for answer in (
            await client.get("/connect/request", params=wish),
            await client.post("/connect/request", json={"wish": wish, "allow": True}),
        ):
            assert answer.status_code == 400, address
            assert answer.json()["error"]["code"] == "connect_bad_return"
    unknown = await client.get("/connect/request", params=app.wish(client_id="ams_app_x"))
    assert unknown.json()["error"]["code"] == "connect_unknown_app"


@pytest.mark.parametrize(
    ("change", "error"),
    [
        ({"code_challenge_method": "plain"}, "invalid_request"),
        ({"code_challenge_method": None}, "invalid_request"),
        ({"code_challenge": None}, "invalid_request"),
        ({"response_type": "token"}, "unsupported_response_type"),
        ({"resource": "https://other.example/mcp"}, "invalid_target"),
        ({"resource": f"{SITE}/api/v1"}, "invalid_target"),
    ],
)
async def test_a_wish_that_is_not_safe_is_refused(client, change, error):
    app = App()
    await app.register()
    page = (await client.get("/connect/request", params=app.wish(**change))).json()
    assert page["problem"] == error and came_back(page["back"])["error"] == error
    body = {"wish": app.wish(**change), "allow": True, "scopes": EVERYTHING}
    back = (await client.post("/connect/request", json=body)).json()["back"]
    assert came_back(back)["error"] == error and "code" not in came_back(back)


@pytest.mark.parametrize(
    ("known", "asked", "right"),
    [
        ("http://localhost/callback", "http://localhost:3118/callback", True),
        ("http://127.0.0.1:1/cb", "http://127.0.0.1:60000/cb", True),
        ("http://[::1]/cb", "http://[::1]:9/cb", True),
        ("http://localhost/callback", "http://127.0.0.1:3118/callback", False),
        ("http://localhost/callback", "http://localhost:3118/other", False),
        ("http://localhost/callback", "http://localhost:3118/callback?x=1", False),
        ("http://localhost/callback", "http://localhost:80@evil.example/callback", False),
        ("http://localhost/callback", "http://localhost:3118\\@evil.example/callback", False),
        ("https://a.example/cb", "https://a.example:8443/cb", False),
        ("cursor://anysphere.cursor-mcp/oauth/callback", "cursor://other/oauth/callback", False),
    ],
)
def test_only_the_port_on_this_computer_may_differ(known, asked, right):
    assert clients.matches(known, asked) is right


def test_addresses_an_app_may_register():
    fine = [BACK, "http://localhost:1/cb", "cursor://x/cb", "com.example.app:/cb"]
    bad = [
        "http://example.com/cb",
        "javascript:alert(1)",
        "data:text/html,x",
        "file:///etc/passwd",
        "https://a.example/cb#part",
        "https://user@a.example/cb",
        "https://a.example/ cb",
        "https://a.example:port/cb",
        "https:///cb",
        "ftp://a.example/cb",
        "",
    ]
    assert [u for u in fine if not clients.may_return_to(u)] == []
    assert [u for u in bad if clients.may_return_to(u)] == []


# --- refreshing ---


async def test_tokens_run_out_and_are_renewed(client):
    app, first = await sign_in(client)
    await shift(McpToken, "expires_at", HOUR + dt.timedelta(minutes=1))
    assert await status_of(first["access_token"]) == 401
    second = (await app.refresh(first["refresh_token"])).json()
    assert second["refresh_token"] != first["refresh_token"]
    assert await status_of(second["access_token"]) == 200
    assert (await client.get("/connections")).json()["connections"][0]["name"] == "Example app"


async def test_an_answer_that_got_lost_can_be_asked_for_again(client):
    app, first = await sign_in(client)
    lost = await app.refresh(first["refresh_token"])
    again = await app.refresh(first["refresh_token"])
    assert lost.status_code == again.status_code == 200
    assert (await app.refresh(again.json()["refresh_token"])).status_code == 200


@pytest.mark.parametrize("rotations", [1, 3])
async def test_a_copied_refresh_token_ends_the_connection(client, rotations):
    app, first = await sign_in(client)
    latest = first
    for _ in range(rotations):
        latest = (await app.refresh(latest["refresh_token"])).json()
        await shift(McpToken, "used_at", HOUR)
    assert (await app.refresh(first["refresh_token"])).json()["error"] == "invalid_grant"
    assert await status_of(latest["access_token"]) == 401
    assert (await app.refresh(latest["refresh_token"])).json()["error"] == "invalid_grant"


async def test_a_refresh_token_is_for_one_app_and_for_a_while(client):
    app, tokens = await sign_in(client)
    other = await app.refresh(tokens["refresh_token"], client_id="ams_app_other")
    assert other.json()["error"] == "invalid_grant"
    assert await count(McpConnection) == 1  # a stranger's try ends nothing
    await shift(McpToken, "expires_at", connections.REFRESH_LIFE + HOUR)
    assert (await app.refresh(tokens["refresh_token"])).json()["error"] == "invalid_grant"


async def test_the_token_address_speaks_oauth(client):
    app = App()
    async with outside() as http:
        for form, status, error in (
            ({}, 401, "invalid_client"),
            ({"client_id": "x", "grant_type": "password"}, 400, "unsupported_grant_type"),
            ({"client_id": "x", "grant_type": "authorization_code"}, 400, "invalid_request"),
            ({"client_id": "x", "grant_type": "refresh_token"}, 400, "invalid_grant"),
        ):
            answer = await http.post(f"{OAUTH}/token", data=form | {"x": "1"})
            assert (answer.status_code, answer.json()["error"]) == (status, error)
        twice = await http.post(f"{OAUTH}/token", content="client_id=a&client_id=b")
        assert twice.json()["error"] == "invalid_request"
        long = await http.post(f"{OAUTH}/register", content=b"x" * 50_000)
        assert long.status_code == 413
    assert (await app.register(redirect_uris=["http://evil.example/"])).status_code == 400
    assert (await app.register(redirect_uris=None)).json()["error"] == "invalid_redirect_uri"


async def test_an_app_can_end_its_own_connection(client):
    for which in ("access_token", "refresh_token"):
        _, tokens = await sign_in(client)
        async with outside() as http:
            answer = await http.post(f"{OAUTH}/revoke", data={"token": tokens[which]})
            assert answer.status_code == 200
            assert (await http.post(f"{OAUTH}/revoke", data={"token": "x"})).status_code == 200
        assert await status_of(tokens["access_token"]) == 401


# --- apps ---


async def test_an_app_with_a_document(client, monkeypatch):
    address = "https://claude.ai/oauth/claude-code-client-metadata"
    about = {
        "client_id": address,
        "client_name": "Claude\u202e Code",
        "redirect_uris": ["http://localhost/callback", "http://127.0.0.1/callback"],
        "token_endpoint_auth_method": "none",
    }

    async def fetch(url):
        assert url == address
        return about

    monkeypatch.setattr(clients, "fetch_json", fetch)
    monkeypatch.setattr(clients, "_documents", {})
    app = App("http://localhost:3118/callback")
    app.client_id = address
    page = (await client.get("/connect/request", params=app.wish())).json()
    assert page["name"] == "Claude Code" and page["website"] == "claude.ai"
    assert page["place"] == "localhost" and page["on_this_computer"] is True
    tokens = await app.exchange((await app.allowed_by(client))["code"])
    assert tokens.status_code == 200 and await count(McpClient) == 0


@pytest.mark.parametrize(
    "change",
    [
        {"client_id": "https://claude.ai/other"},
        {"redirect_uris": []},
        {"redirect_uris": ["http://evil.example/"]},
        {"token_endpoint_auth_method": "client_secret_basic"},
    ],
)
async def test_a_document_that_does_not_fit_is_refused(client, monkeypatch, change):
    address = "https://claude.ai/client.json"
    about = {"client_id": address, "client_name": "Claude", "redirect_uris": [BACK]} | change

    async def fetch(_):
        return about

    monkeypatch.setattr(clients, "fetch_json", fetch)
    monkeypatch.setattr(clients, "_documents", {})
    app = App()
    app.client_id = address
    answer = await client.get("/connect/request", params=app.wish())
    assert answer.json()["error"]["code"] == "connect_unknown_app"


@pytest.mark.parametrize(
    "address", ["https://127.0.0.1/client.json", "https://localhost/client.json"]
)
async def test_the_address_of_an_app_cannot_reach_inside(client, monkeypatch, address):
    monkeypatch.setattr(clients, "_documents", {})
    app = App()
    app.client_id = address
    answer = await client.get("/connect/request", params=app.wish())
    assert answer.json()["error"]["code"] == "connect_lookup"
    for odd in ("http://a.example/c.json", "https://a.example", "https://a.example/../c.json"):
        answer = await client.get("/connect/request", params=app.wish(client_id=odd))
        assert answer.json()["error"]["code"] == "connect_unknown_app"


async def test_apps_that_nobody_uses_are_forgotten(client):
    app, _ = await sign_in(client)
    await App().register()
    await shift(McpClient, "created_at", dt.timedelta(days=2))
    await App().register()
    async with SessionLocal() as db:
        left = set(await db.scalars(select(McpClient.id)))
    assert app.client_id in left and len(left) == 2


async def test_registering_has_a_limit():
    allowed = auth_api.REGISTRATIONS_PER_MINUTE
    statuses = [(await App().register()).status_code for _ in range(allowed + 1)]
    assert statuses[-1] == 429 and set(statuses[:-1]) == {201}


# --- keys ---


async def test_a_key_is_shown_once_and_opens_only_mcp(client):
    made = await make_key(client, ["files:read"])
    key = made["key"]
    assert key.startswith("ams_key_") and key.endswith(made["connection"]["hint"])
    assert key not in (await client.get("/connections")).text
    assert await status_of(key) == 200
    async with outside(key) as http:
        for path in ("/account", "/documents", "/threads", "/connections", "/account/export"):
            assert (await http.get(f"/api/v1{path}")).status_code == 401, path
    _, tokens = await sign_in(client)
    async with outside(tokens["access_token"]) as http:
        assert (await http.get("/api/v1/account")).status_code == 401
    # And the other way round: a session and a refresh token do not open MCP.
    assert await status_of(client.cookies[deps.COOKIE]) == 401
    assert await status_of(tokens["refresh_token"]) == 401


async def test_a_key_ends_on_its_day(client):
    key = await key_of(client)
    await shift(McpConnection, "expires_at", dt.timedelta(days=31))
    assert await status_of(key) == 401
    assert len((await client.get("/connections")).json()["connections"]) == 1
    forever = await make_key(client, days=None)
    assert forever["connection"]["expires_at"] is None
    bad = await client.post("/connections/keys", json={"name": "x", "scopes": [], "days": 5})
    assert bad.status_code == 422


async def test_ten_keys_are_enough(client):
    body = {"name": "k", "scopes": [], "days": 30}
    made = [await client.post("/connections/keys", json=body) for _ in range(11)]
    assert [m.status_code for m in made] == [201] * 10 + [409]
    assert made[0].json()["connection"]["scopes"] == ["files:read"]


async def test_an_old_session_cannot_make_a_key(client):
    from app.db.models import AuthSession

    await shift(AuthSession, "proved_at", HOUR)
    body = {"name": "k", "scopes": [], "days": 30}
    refused = await client.post("/connections/keys", json=body)
    assert refused.json()["error"]["code"] == "proof_needed"


# --- people ---


async def test_others_cannot_see_or_end_a_connection(make_client):
    alice, bob = await make_client(), await make_client()
    key = (await make_key(alice))["connection"]["id"]
    assert (await bob.get("/connections")).json()["connections"] == []
    assert (await bob.delete(f"/connections/{key}")).status_code == 404
    await bob.delete("/connections")
    assert await count(McpConnection) == 1


async def test_an_account_that_waits_for_its_email_gets_nothing(client):
    key = await key_of(client)
    app = App()
    await app.register()
    async with SessionLocal() as db:
        await db.execute(update(User).values(email_check_due=True))
        await db.commit()
    assert await status_of(key) == 401
    for answer in (
        await client.get("/connect/request", params=app.wish()),
        await client.post("/connect/request", json={"wish": app.wish(), "allow": True}),
        await client.get("/connections"),
    ):
        assert answer.json()["error"]["code"] == "verify_email"


async def test_a_new_password_ends_every_connection(client, monkeypatch):
    app, tokens = await sign_in(client)
    key = await key_of(client)
    waiting = (await app.allowed_by(client))["code"]
    async with SessionLocal() as db:
        from app.api.auth import save_new_password

        user = await db.scalar(select(User).with_for_update())
        await save_new_password(db, user, "a new password")
    assert await status_of(tokens["access_token"]) == 401 and await status_of(key) == 401
    assert (await app.exchange(waiting)).json()["error"] == "invalid_grant"


async def test_this_was_not_me_ends_every_connection(client, monkeypatch):
    sent = []

    async def send(_, title, __, link):
        sent.append((title, link))
        return True

    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.example.org")
    monkeypatch.setattr("app.two_step.notices.send_security_notice", send)
    _, tokens = await sign_in(client)
    key = await key_of(client)
    await notices_sent()
    assert [title for title, _ in sent] == ["An app was connected", "A key was made"]
    async with SessionLocal() as db:
        assert await service.take_back(db, came_back(sent[0][1])["token"])
        await db.commit()
    assert await status_of(tokens["access_token"]) == 401 and await status_of(key) == 401


async def test_the_export_names_connections_without_secrets(client):
    import io
    import json
    import zipfile

    made = await make_key(client, name="My script")
    archive = zipfile.ZipFile(io.BytesIO((await client.get("/account/export")).content))
    text = archive.read("data.json").decode()
    [row] = json.loads(text)["account"]["connected_apps_and_keys"]
    assert row["name"] == "My script" and set(row) >= {"kind", "scopes", "created_at"}
    assert made["key"] not in text and "hash" not in text


async def test_too_many_requests(client, monkeypatch):
    key = await key_of(client)
    monkeypatch.setattr(endpoint, "PER_MINUTE", 3)
    assert [await status_of(key) for _ in range(4)] == [200, 200, 200, 429]
