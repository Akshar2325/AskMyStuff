"""The address /mcp: who may come in, before the MCP library sees the request.

It is plain ASGI, because the library writes its answers by itself. Stateless: every request brings
its token, and nothing is lost when the API restarts.
"""

import contextlib
import logging
from collections.abc import AsyncIterator

from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.types import Receive, Scope, Send

from app.api.deps import limit_visitor
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ratelimit import check_rates
from app.db.session import SessionLocal
from app.mcp_server.connections import SCOPES, open_access
from app.mcp_server.server import access, server

MAX_BODY = 256 * 1024
PER_MINUTE = 120  # of one app or key. Each step of an app is a request.
PER_MINUTE_OF_ALL = 240  # of one person, all apps together
WRONG_PER_MINUTE = 120  # from one address, which all users of an app on the web share

_manager: StreamableHTTPSessionManager | None = None


@contextlib.asynccontextmanager
async def running() -> AsyncIterator[None]:
    """For as long as the API runs. A manager works once, so each start makes a new one."""
    global _manager
    # It names tools and errors, which can hold the name of a file.
    logging.getLogger("mcp").setLevel(logging.ERROR)
    # The Origin check is below. A check of the Host header is for servers on someone's own
    # computer: this one is only reached under the names that the proxies in front of it know.
    server.streamable_http_app(
        stateless_http=True,
        max_request_body_size=MAX_BODY,
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    _manager = server.session_manager
    async with _manager.run():
        try:
            yield
        finally:
            _manager = None


def metadata_url() -> str:
    return f"{get_settings().web_url}/.well-known/oauth-protected-resource/mcp"


def _challenge(error: str | None = None) -> Response:
    """Tells an app where to sign in. Without a token it is no error yet."""
    parts = [f'resource_metadata="{metadata_url()}"', f'scope="{" ".join(SCOPES)}"']
    if error:
        parts = [f'error="{error}"', 'error_description="Sign in again"', *parts]
    body = {
        "error": error or "unauthorized",
        "error_description": "Connect this app to AskMyStuff, or send a key.",
    }
    return JSONResponse(body, 401, headers={"WWW-Authenticate": f"Bearer {', '.join(parts)}"})


def _token_of(request: Request) -> str | None:
    kind, _, token = request.headers.get("authorization", "").partition(" ")
    return token.strip() if kind.lower() == "bearer" and token.strip() else None


async def _check(request: Request) -> Response | None:
    """An answer for whoever may not go on."""
    if request.method in ("GET", "HEAD") and "text/html" in request.headers.get("accept", ""):
        # Someone opened the address in a browser.
        return RedirectResponse(f"{get_settings().web_url}/docs/mcp", 303)
    origin = request.headers.get("origin")
    if origin and origin.rstrip("/") not in get_settings().origins:
        return JSONResponse({"error": "This request came from an unknown website."}, 403)
    token = _token_of(request)
    if token is None:
        return _challenge()
    async with SessionLocal() as db:
        found = await open_access(db, token)
    try:
        if found is None:
            limit_visitor(request, "mcp-wrong", WRONG_PER_MINUTE)
            return _challenge("invalid_token")
        check_rates(
            [
                (f"mcp:{found.connection_id}", PER_MINUTE),
                (f"mcp-user:{found.current.user.id}", PER_MINUTE_OF_ALL),
            ]
        )
    except AppError as error:
        return JSONResponse({"error": error.message}, error.status, headers=error.headers)
    access.set(found)
    return None


class Endpoint:
    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        answer = await _check(Request(scope))
        if answer is None and _manager is None:
            answer = JSONResponse({"error": "Starting. Try again in a moment."}, 503)
        if answer is not None:
            return await answer(scope, receive, send)
        await _manager.handle_request(scope, receive, send)
