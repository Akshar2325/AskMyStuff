"""The few requests to CNAMEs.dev that put a domain in front of the website.

What is public about this API: `POST /v1/domains` with `domain`, `origin_id` and, if wanted,
`header_profile_id` (https://cnames.dev and /for/website-builders), and how an error looks. Its
reference was offline when this was written. So everything else is read with care: an answer that is
not understood counts as no answer, and nothing here decides that a domain works. That takes a
visit, see `service.opens`. Before the first use, run `python -m app.domains.try_cnames`.
"""

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import get_settings
from app.core.logging import event

API = "https://api.cnames.dev"
TIMEOUT = 15
MAX_RECORDS = 10
ROUTING = {"CNAME", "A", "AAAA"}
# With these, a new domain was certainly not made.
NOTHING_MADE = {401, 402, 403, 404, 429}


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
    records: list[dict]  # type, name, value
    active: bool


async def _call(method: str, path: str, body: dict | None = None) -> httpx.Response:
    headers = {"Authorization": f"Bearer {get_settings().cnames_api_key}"}
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as client:
            response = await client.request(method, API + path, json=body, headers=headers)
    except httpx.HTTPError as exc:
        event("cnames did not answer", error=type(exc).__name__)
        raise ProviderDown(
            made=not isinstance(exc, httpx.ConnectError | httpx.ConnectTimeout)
        ) from None
    if response.is_success or (response.status_code == 404 and method != "POST"):
        return response
    code = _body(response).get("code")
    event("cnames said no", method=method, status=response.status_code, code=str(code)[:60])
    if method == "POST" and response.status_code in (400, 409, 422):
        raise ProviderRefused
    raise ProviderDown(made=response.status_code not in NOTHING_MADE)


def _body(response: httpx.Response) -> dict:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def _not_understood(what: str, answer: Any) -> ProviderDown:
    """Only the names of the fields are in the log, never what is in them."""
    fields = sorted(answer)[:20] if isinstance(answer, dict) else type(answer).__name__
    event("cnames answer not understood", what=what, fields=fields)
    return ProviderDown()


def _data(response: httpx.Response) -> Any:
    body = _body(response)
    if body.get("success") is not True or "data" not in body:
        raise _not_understood("envelope", body)
    return body["data"]


def _attached(found: Any, name: str) -> Attached:
    """All that is needed has to be there, and it has to be about this domain at our origin."""
    if (
        not isinstance(found, dict)
        or found.get("domain") != name
        or found.get("origin_id") != get_settings().cnames_origin_id
        or not isinstance(found.get("id"), str)
        or not found["id"]
        or not isinstance(found.get("dns_records"), list)
        or len(found["dns_records"]) > MAX_RECORDS
    ):
        raise _not_understood("domain", found)
    records = []
    for record in found["dns_records"]:
        fields = [record.get(key) for key in ("type", "name", "value")] if record else []
        if not all(isinstance(field, str) and field for field in fields) or len(fields) != 3:
            raise _not_understood("record", record)
        if fields[0] not in ROUTING | {"TXT"}:
            raise _not_understood("record type", fields[0])
        records.append(dict(zip(("type", "name", "value"), fields, strict=True)))
    if not any(record["type"] in ROUTING for record in records):
        raise _not_understood("records", found)
    return Attached(found["id"], name, records, found.get("status") == "active")


async def add(name: str) -> Attached:
    settings = get_settings()
    body = {"domain": name, "origin_id": settings.cnames_origin_id}
    if settings.cnames_header_profile_id:
        body["header_profile_id"] = settings.cnames_header_profile_id
    return _attached(_data(await _call("POST", "/v1/domains", body)), name)


async def get(provider_id: str, name: str) -> Attached | None:
    response = await _call("GET", f"/v1/domains/{quote(provider_id, safe='')}")
    if response.status_code == 404:
        return None
    attached = _attached(_data(response), name)
    if attached.id != provider_id:
        raise _not_understood("another domain", None)
    return attached


async def find(name: str) -> Attached | None:
    """The same by its name, for a domain whose id never arrived. Only one at our own origin."""
    response = await _call("GET", "/v1/domains")
    if response.status_code == 404:
        raise _not_understood("list", None)
    found = _data(response)
    if isinstance(found, dict):  # a page of a list, with its length next to it
        found = next((each for each in found.values() if isinstance(each, list)), None)
    if not isinstance(found, list):
        raise _not_understood("list", found)
    origin = get_settings().cnames_origin_id
    for each in found:
        if isinstance(each, dict) and (each.get("domain"), each.get("origin_id")) == (name, origin):
            # A list may leave out the records, so it is asked for by its id.
            return await get(str(each.get("id", "")), name) if each.get("id") else None
    return None


async def remove(provider_id: str) -> None:
    """A domain that is not there any more is fine too."""
    await _call("DELETE", f"/v1/domains/{quote(provider_id, safe='')}")
