"""The few requests to Custom Domain API, which puts a domain in front of the website.

Its reference: https://customdomainapi.com/docs/api/. It knows a domain by its name only, which
is the "reference" too, so nothing about the person goes there. And nothing here decides that a
domain works. That takes a visit, see `service.opens`.
"""

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import event
from app.core.ratelimit import check_rate

API = "https://edge.customdomainapi.com"
TIMEOUT = 15
ROUTING = {"CNAME", "A", "AAAA"}
# With these, a new domain was certainly not made.
NOTHING_MADE = {401, 402, 403, 404, 429}
# A no that is about the account, not about this domain.
FULL = "domain_limit_reached"


class ProviderDown(Exception):
    """No useful answer. `made` is False when a new domain was certainly not made by the request."""

    def __init__(self, made: bool = True):
        super().__init__()
        self.made = made


class ProviderRefused(Exception):
    """A clear no to this domain, for example because someone else has it."""


@dataclass(frozen=True)
class Attached:
    id: str
    name: str
    records: list[dict]  # type, name, value. The TXT one proves whose the name is
    active: bool | None  # None when only DNS can tell


async def _call(
    method: str, path: str, body: dict | None = None, params: dict | None = None
) -> httpx.Response:
    headers = {"Authorization": f"Bearer {get_settings().custom_domain_api_key}"}
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as client:
            response = await client.request(
                method, API + path, json=body, params=params, headers=headers
            )
    except httpx.HTTPError as exc:
        event("custom domain api did not answer", error=type(exc).__name__)
        raise ProviderDown(
            made=not isinstance(exc, httpx.ConnectError | httpx.ConnectTimeout)
        ) from None
    if response.is_success or (response.status_code == 404 and method != "POST"):
        return response
    error = _body(response).get("error")
    code = error.get("code") if isinstance(error, dict) else None
    status = response.status_code
    event("custom domain api said no", method=method, status=status, code=str(code)[:60])
    if code == FULL:
        raise ProviderDown(made=False)
    if method == "POST" and status in (400, 409, 422):
        raise ProviderRefused
    raise ProviderDown(made=status not in NOTHING_MADE)


def _body(response: httpx.Response) -> dict:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def _not_understood(what: str, answer: Any) -> ProviderDown:
    """Only the names of the fields are in the log, never what is in them."""
    fields = sorted(answer)[:20] if isinstance(answer, dict) else type(answer).__name__
    event("custom domain api answer not understood", what=what, fields=fields)
    return ProviderDown()


def _attached(found: dict, name: str) -> Attached:
    """All that is needed has to be there, and it has to be about this domain."""
    records = found.get("dns_records")
    if (
        found.get("hostname") != name
        or not isinstance(found.get("id"), str)
        or not found["id"]
        or not isinstance(records, list)
    ):
        raise _not_understood("domain", found)
    wanted = []
    for record in records:
        fields = [record.get(key) if isinstance(record, dict) else None for key in _RECORD]
        if not all(isinstance(field, str) and field for field in fields):
            raise _not_understood("record", record)
        wanted.append(dict(zip(_RECORD, fields, strict=True)))
    kinds = {record["type"] for record in wanted}
    # Without the one that proves the name, anyone could put a page on a name that leads here.
    if "TXT" not in kinds or not kinds & ROUTING or kinds - ROUTING - {"TXT"}:
        raise _not_understood("records", found)
    return Attached(found["id"], name, wanted, found.get("status") == "ready")


_RECORD = ("type", "name", "value")


async def add(name: str) -> Attached:
    response = await _call("POST", "/v1/domains", {"hostname": name, "reference": name})
    return _attached(_body(response), name)


async def get(provider_id: str, name: str) -> Attached | None:
    response = await _call("GET", f"/v1/domains/{quote(provider_id, safe='')}")
    found = _body(response)
    if response.status_code == 404 or found.get("status") == "deleting":
        return None
    return _attached(found, name)


async def find(name: str) -> Attached | None:
    """The same by its name, for a domain whose id never arrived."""
    found = _body(await _call("GET", "/v1/domains", params={"reference": name})).get("items")
    if not isinstance(found, list):
        raise _not_understood("list", found)
    for each in found:
        if isinstance(each, dict) and each.get("hostname") == name:
            return _attached(each, name)
    return None


async def remove(provider_id: str) -> None:
    """A domain that is not there any more is fine too."""
    await _call("DELETE", f"/v1/domains/{quote(provider_id, safe='')}")


async def hurry(provider_id: str) -> None:
    """Asks it to look at DNS now. By itself it waits longer after each try, up to an hour. It
    allows this once a minute for a domain, and if it does not work out, nothing is lost."""
    try:
        check_rate(f"hurry:{provider_id}", 1)
        await _call("POST", f"/v1/domains/{quote(provider_id, safe='')}/checks")
    except (AppError, ProviderDown, ProviderRefused):
        pass
