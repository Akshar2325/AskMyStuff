"""How an app gets access to someone's files over MCP: OAuth 2.1, as the MCP specification of
2026-07-28 asks for it. Discovery, registration, the person's yes, and the tokens.

The page `/connect` of the website shows an app to the person and sends the answer here. The rules
for tokens are in `app/mcp_server/connections.py`, those for apps in `app/mcp_server/clients.py`.
"""

import json
import re
import urllib.parse
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser, Db, client_ip, limit_visitor
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ratelimit import check_rate, check_rates
from app.mcp_server import clients, connections
from app.mcp_server.connections import FILES, SCOPES, OAuthError, server_url

router = APIRouter(prefix="/connect", tags=["mcp"])
metadata = APIRouter(tags=["mcp"], include_in_schema=False)

MAX_FORM = 20_000  # bytes
MAX_REGISTRATION = 8_000
REGISTRATIONS_PER_MINUTE = 5
REGISTRATIONS_FROM_ONE = 100  # an hour from one address. Apps on the web share theirs
REGISTRATIONS_PER_HOUR = 1000  # of everyone together
TOKENS_PER_MINUTE = 120  # an app on the web asks for all its users from one address
LOOKS_PER_MINUTE = 30
CONNECTS_PER_HOUR = 20  # each one sends an email
# The proxies in front may keep it, so an app finds it at once while the API wakes up.
CACHE = {"Cache-Control": "public, max-age=3600"}
NOT_KEPT = {"Cache-Control": "no-store", "Pragma": "no-cache"}
CHALLENGE = re.compile(r"[A-Za-z0-9_-]{43}")  # a SHA-256 in base64url
VERIFIER = re.compile(r"[A-Za-z0-9\-._~]{43,128}")


# --- discovery. Apps try several addresses, with and without the path of the server ---


@metadata.get("/.well-known/oauth-protected-resource")
@metadata.get("/.well-known/oauth-protected-resource/mcp")
async def about_the_server() -> JSONResponse:
    web = get_settings().web_url
    return JSONResponse(
        {
            "resource": server_url(),
            "authorization_servers": [web],
            "scopes_supported": list(SCOPES),
            "bearer_methods_supported": ["header"],
            "resource_name": "AskMyStuff",
            "resource_documentation": f"{web}/docs/mcp",
        },
        headers=CACHE,
    )


@metadata.get("/.well-known/oauth-authorization-server")
@metadata.get("/.well-known/oauth-authorization-server/mcp")
@metadata.get("/.well-known/openid-configuration")
@metadata.get("/.well-known/openid-configuration/mcp")
@metadata.get("/mcp/.well-known/openid-configuration")
async def about_signing_in() -> JSONResponse:
    web = get_settings().web_url
    here = f"{web}/api/v1/connect"
    return JSONResponse(
        {
            "issuer": web,
            "authorization_endpoint": f"{web}/connect",
            "token_endpoint": f"{here}/token",
            "registration_endpoint": f"{here}/register",
            "revocation_endpoint": f"{here}/revoke",
            "scopes_supported": list(SCOPES),
            "response_types_supported": ["code"],
            "response_modes_supported": ["query"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "token_endpoint_auth_methods_supported": ["none"],
            "revocation_endpoint_auth_methods_supported": ["none"],
            "code_challenge_methods_supported": ["S256"],
            "client_id_metadata_document_supported": True,
            "authorization_response_iss_parameter_supported": True,
            "service_documentation": f"{web}/docs/mcp",
        },
        headers=CACHE,
    )


# --- for apps. They read the errors of RFC 6749, not ours ---


def _error(error: OAuthError) -> JSONResponse:
    body = {"error": error.code, "error_description": error.description}
    return JSONResponse(body, error.status, headers=NOT_KEPT)


def _too_many(error: AppError) -> JSONResponse:
    body = {"error": "temporarily_unavailable", "error_description": error.message}
    return JSONResponse(body, error.status, headers=NOT_KEPT | (error.headers or {}))


async def _body(request: Request) -> bytes:
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > MAX_FORM:
            raise OAuthError("invalid_request", "This request is too long.", 413)
    return bytes(data)


async def _form(request: Request) -> dict[str, str]:
    try:
        pairs = urllib.parse.parse_qsl(
            (await _body(request)).decode(), max_num_fields=30, strict_parsing=True
        )
    except ValueError:
        raise OAuthError("invalid_request", "Send the values as a form.") from None
    if len(dict(pairs)) != len(pairs):
        raise OAuthError("invalid_request", "A value was sent twice.")
    return dict(pairs)


@router.post("/register", status_code=201)
async def register(request: Request, db: Db) -> Response:
    """RFC 7591, for apps that have no document about themselves yet."""
    try:
        limit_visitor(request, "mcp-register", REGISTRATIONS_PER_MINUTE)
        # The address that Cloudflare saw cannot be invented, so nobody uses up the limit for all.
        seen = request.headers.get("cf-connecting-ip") or client_ip(request)
        limits = [
            (f"mcp-register-hour:{seen}", REGISTRATIONS_FROM_ONE),
            ("mcp-register", REGISTRATIONS_PER_HOUR),
        ]
        check_rates(limits, seconds=3600)
        body = await _body(request)
        if len(body) > MAX_REGISTRATION:
            raise OAuthError("invalid_client_metadata", "This description is too long.", 413)
        try:
            wanted = json.loads(body)
        except (ValueError, RecursionError):
            wanted = None
        if not isinstance(wanted, dict):
            raise OAuthError("invalid_client_metadata", "Send the app as a JSON object.")
        client = await clients.register(db, wanted.get("client_name"), wanted.get("redirect_uris"))
        if client is None:
            raise OAuthError(
                "invalid_redirect_uri",
                "Send redirect_uris with https, http on localhost, or the address of a program.",
            )
    except OAuthError as error:
        return _error(error)
    except AppError as error:
        return _too_many(error)
    return JSONResponse(
        {
            "client_id": client.id,
            "client_id_issued_at": int(client.created_at.timestamp()),
            "client_name": client.name,
            "redirect_uris": client.redirect_uris,
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "scope": " ".join(SCOPES),
        },
        201,
        headers=NOT_KEPT,
    )


@router.post("/token")
async def token(request: Request, db: Db) -> Response:
    try:
        limit_visitor(request, "mcp-token", TOKENS_PER_MINUTE)
        form = await _form(request)
        client_id = form.get("client_id", "")
        if not client_id:
            raise OAuthError("invalid_client", "Send the client_id.", 401)
        if not _is_ours(form.get("resource")):
            raise OAuthError("invalid_target", f"Tokens from here are only for {server_url()}.")
        match form.get("grant_type"):
            case "authorization_code":
                verifier = form.get("code_verifier", "")
                if not VERIFIER.fullmatch(verifier):
                    raise OAuthError("invalid_request", "Send the code_verifier.")
                answer = await connections.exchange_code(
                    db, form.get("code", ""), client_id, form.get("redirect_uri"), verifier
                )
            case "refresh_token":
                answer = await connections.refresh_tokens(
                    db, form.get("refresh_token", ""), client_id
                )
            case _:
                raise OAuthError("unsupported_grant_type", "Use a code or a refresh token.")
    except OAuthError as error:
        return _error(error)
    except AppError as error:
        return _too_many(error)
    return JSONResponse(answer, headers=NOT_KEPT)


@router.post("/revoke")
async def revoke(request: Request, db: Db) -> Response:
    """RFC 7009: the same answer whether there was such a token or not."""
    try:
        limit_visitor(request, "mcp-token", TOKENS_PER_MINUTE)
        form = await _form(request)
        if value := form.get("token"):
            await connections.revoke(db, value)
    except OAuthError as error:
        return _error(error)
    except AppError as error:
        return _too_many(error)
    return Response(status_code=200, headers=NOT_KEPT)


def _is_ours(resource: str | None) -> bool:
    """Older apps do not say what the token is for. There is only one thing here."""
    if resource is None:
        return True
    ours = urllib.parse.urlsplit(server_url())
    try:
        asked = urllib.parse.urlsplit(resource)
    except ValueError:
        return False
    return (
        (asked.scheme, asked.netloc.lower()) == (ours.scheme, ours.netloc.lower())
        and asked.path.rstrip("/") == ours.path
        and not asked.query
        and not asked.fragment
    )


# --- for the person, on the page /connect ---


class Wish(BaseModel):
    """What an app asks for, as it stands in the address of the page."""

    client_id: str = Field(max_length=2000)
    redirect_uri: str = Field(max_length=2000)
    response_type: str = Field("", max_length=50)
    code_challenge: str = Field("", max_length=200)
    code_challenge_method: str = Field("", max_length=20)
    scope: str = Field("", max_length=1000)
    state: str | None = Field(None, max_length=4000)
    resource: str | None = Field(None, max_length=2000)


class Decision(BaseModel):
    wish: Wish
    allow: bool
    scopes: list[str] = Field([], max_length=10)


async def _app_of(db: Db, wish: Wish) -> clients.Client:
    """The app, once it is clear that the person may be sent back where it says. Before that, an
    error is shown and nobody is sent anywhere."""
    client = await clients.find(db, wish.client_id)
    if not any(clients.matches(known, wish.redirect_uri) for known in client.redirect_uris):
        raise AppError(
            400,
            "connect_bad_return",
            "This app wants to send you to an address that it did not register. "
            "Nothing was connected.",
        )
    return client


def _problem(wish: Wish) -> str | None:
    """The error code of RFC 6749 for a wish that cannot be granted."""
    if wish.response_type != "code":
        return "unsupported_response_type"
    if wish.code_challenge_method != "S256" or not CHALLENGE.fullmatch(wish.code_challenge):
        return "invalid_request"
    if not _is_ours(wish.resource):
        return "invalid_target"
    return None


def _wanted(scope: str) -> list[str]:
    """Names we do not know are left out, as RFC 6749 allows. Nothing named means everything, and
    reading files is always part of it."""
    asked = set(scope.split())
    return [s for s in SCOPES if s in asked | {FILES}] if asked & set(SCOPES) else list(SCOPES)


def _back(wish: Wish, **values: str) -> str:
    """The way back to the app, with our name in it, so it can tell who sent the answer."""
    values |= {"iss": get_settings().web_url} | ({"state": wish.state} if wish.state else {})
    joint = "&" if "?" in wish.redirect_uri else "?"
    return f"{wish.redirect_uri}{joint}{urllib.parse.urlencode(values)}"


@router.get("/request")
async def look(wish: Annotated[Wish, Query()], current: CurrentUser, db: Db) -> dict[str, Any]:
    """What the page shows before the person decides."""
    check_rate(f"connect-look:{current.user.id}", LOOKS_PER_MINUTE)
    client = await _app_of(db, wish)
    problem = _problem(wish)
    return {
        "name": client.name,
        "website": client.website,
        "place": clients.place_of(wish.redirect_uri),
        "on_this_computer": clients.is_on_this_computer(wish.redirect_uri),
        "scopes": _wanted(wish.scope),
        "problem": problem,
        # Only followed when the person presses the button: a bad app must not use us as a detour.
        "back": _back(wish, error=problem) if problem else None,
    }


@router.post("/request")
async def decide(decision: Decision, current: CurrentUser, db: Db) -> dict[str, str]:
    """The person's yes or no. A session cookie comes with it, so `get_signed_in` checks which site
    is asking, and no other site can show the page in a frame."""
    wish = decision.wish
    check_rate(f"connect-look:{current.user.id}", LOOKS_PER_MINUTE)
    client = await _app_of(db, wish)
    if problem := _problem(wish):
        return {"back": _back(wish, error=problem)}
    if not decision.allow:
        return {"back": _back(wish, error="access_denied")}
    check_rate(f"connect:{current.user.id}", CONNECTS_PER_HOUR, seconds=3600)
    chosen = [s for s in _wanted(wish.scope) if s in {FILES, *decision.scopes}]
    code = await connections.allow(
        db, current.user, client, wish.redirect_uri, wish.code_challenge, chosen
    )
    return {"back": _back(wish, code=code)}
