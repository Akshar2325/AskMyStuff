"""An app that connects over MCP: the official client of the SDK, talking to the app in memory."""

import base64
import contextlib
import hashlib
import secrets
from collections.abc import AsyncIterator
from urllib.parse import parse_qs, urlsplit

import httpx
import httpx2
from mcp import Client as McpClient
from mcp.client.streamable_http import streamable_http_client

from app.main import app
from app.mcp_server import endpoint

SITE = "http://localhost:3000"
MCP = f"{SITE}/mcp"
OAUTH = "/api/v1/connect"
BACK = "https://app.example.com/callback"
EVERYTHING = ["files:read", "chats:read", "ask"]


def outside(token: str | None = None) -> httpx.AsyncClient:
    """Someone without a session."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test", headers=headers
    )


@contextlib.asynccontextmanager
async def connected(token: str, mode: str = "auto", **options) -> AsyncIterator[McpClient]:
    async with (
        endpoint.running(),
        httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=app),
            headers={"Authorization": f"Bearer {token}"},
        ) as http,
        McpClient(streamable_http_client(MCP, http_client=http), mode=mode, **options) as client,
    ):
        yield client


async def call(token: str, tool: str, **arguments):
    """The structured result, or the text of the error."""
    async with connected(token) as client:
        result = await client.call_tool(tool, arguments)
    return result.content[0].text if result.is_error else result.structured_content


async def make_key(client, scopes=EVERYTHING, days=30, name="Test key") -> dict:
    made = await client.post(
        "/connections/keys", json={"name": name, "scopes": scopes, "days": days}
    )
    assert made.status_code == 201, made.text
    return made.json()


async def key_of(client, scopes=EVERYTHING) -> str:
    return (await make_key(client, scopes))["key"]


class App:
    """An app that registers itself and signs in, step by step."""

    def __init__(self, redirect_uri: str = BACK):
        self.redirect_uri = redirect_uri
        self.verifier = secrets.token_urlsafe(48)
        self.client_id = ""

    async def register(self, **values) -> httpx.Response:
        body = {"client_name": "Example app", "redirect_uris": [self.redirect_uri]} | values
        async with outside() as http:
            answer = await http.post(f"{OAUTH}/register", json=body)
        if answer.status_code == 201:
            self.client_id = answer.json()["client_id"]
        return answer

    def wish(self, **values) -> dict:
        digest = hashlib.sha256(self.verifier.encode()).digest()
        wish = {
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "response_type": "code",
            "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
            "code_challenge_method": "S256",
            "scope": " ".join(EVERYTHING),
            "state": "the state",
            "resource": MCP,
        } | values
        return {k: v for k, v in wish.items() if v is not None}

    async def allowed_by(self, person, scopes=EVERYTHING, **values) -> dict:
        """What comes back to the app after the person pressed Allow."""
        answer = await person.post(
            "/connect/request",
            json={"wish": self.wish(**values), "allow": True, "scopes": scopes},
        )
        assert answer.status_code == 200, answer.text
        return came_back(answer.json()["back"])

    async def token(self, **values) -> httpx.Response:
        form = {"client_id": self.client_id, "resource": MCP} | values
        async with outside() as http:
            return await http.post(
                f"{OAUTH}/token", data={k: v for k, v in form.items() if v is not None}
            )

    async def exchange(self, code: str, **values) -> httpx.Response:
        return await self.token(
            **{
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": self.verifier,
                "redirect_uri": self.redirect_uri,
            }
            | values
        )

    async def refresh(self, token: str, **values) -> httpx.Response:
        return await self.token(**{"grant_type": "refresh_token", "refresh_token": token} | values)


def came_back(address: str) -> dict:
    return {k: v[0] for k, v in parse_qs(urlsplit(address).query).items()}


async def sign_in(person, scopes=EVERYTHING) -> tuple[App, dict]:
    """A connected app and its tokens."""
    app = App()
    await app.register()
    answer = await app.exchange((await app.allowed_by(person, scopes))["code"])
    assert answer.status_code == 200, answer.text
    return app, answer.json()


async def status_of(token: str) -> int:
    """What /mcp says to this token."""
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
    headers = {"Accept": "application/json, text/event-stream"}
    async with endpoint.running(), outside(token) as http:
        return (await http.post("/mcp", json=body, headers=headers)).status_code
