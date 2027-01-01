"""Draft CNAMEs.dev control-plane adapter.

POST /v1/domains with domain and origin_id is documented at https://cnames.dev/.
The response shape and read/delete endpoints MUST be checked against the authenticated API
reference before enabling this integration. Unknown responses fail closed.
"""

from dataclasses import dataclass
from urllib.parse import quote

import httpx

from app.core.config import get_settings
from app.core.logging import event

API = "https://api.cnames.dev"
TIMEOUT = 15


class ProviderDown(Exception):
    """No authoritative answer; retain local state for reconciliation."""


class ProviderRefused(Exception):
    """A definitive conflict or rejection."""


@dataclass(frozen=True)
class Attached:
    id: str
    name: str
    records: list[dict]
    active: bool


async def _call(method: str, path: str, body: dict | None = None) -> httpx.Response:
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as client:
            response = await client.request(
                method,
                API + path,
                json=body,
                headers={"Authorization": f"Bearer {get_settings().cnames_api_key}"},
            )
    except httpx.HTTPError as exc:
        event("cnames did not answer", error=type(exc).__name__)
        raise ProviderDown from None
    if response.is_success or (response.status_code == 404 and method in ("GET", "DELETE")):
        return response
    event("cnames said no", method=method, status=response.status_code)
    if method == "POST" and response.status_code in (400, 409, 422):
        raise ProviderRefused
    raise ProviderDown


def _data(response: httpx.Response):
    try:
        body = response.json()
        if isinstance(body, dict) and body.get("success") is True:
            return body["data"]
    except (ValueError, KeyError):
        pass
    raise ProviderDown


def _attached(body: dict, name: str) -> Attached:
    # No assumed response field is silently treated as a verified domain.
    if (
        not isinstance(body, dict)
        or body.get("domain") != name
        or body.get("origin_id") != get_settings().cnames_origin_id
        or not isinstance(body.get("id"), str)
        or not body["id"]
        or not isinstance(body.get("dns_records"), list)
        or len(body["dns_records"]) > 10
    ):
        raise ProviderDown
    records = []
    for record in body["dns_records"]:
        if (
            not isinstance(record, dict)
            or record.get("type") not in {"CNAME", "A", "AAAA", "TXT"}
            or not isinstance(record.get("name"), str)
            or not isinstance(record.get("value"), str)
            or not record["name"]
            or not record["value"]
        ):
            raise ProviderDown
        records.append({key: record[key] for key in ("type", "name", "value")})
    if not any(r["type"] in {"CNAME", "A", "AAAA"} for r in records):
        raise ProviderDown
    return Attached(body["id"], name, records, body.get("status") == "active")


async def add(name: str) -> Attached:
    response = await _call(
        "POST", "/v1/domains", {"domain": name, "origin_id": get_settings().cnames_origin_id}
    )
    return _attached(_data(response), name)


async def get(provider_id: str, name: str) -> Attached | None:
    response = await _call("GET", f"/v1/domains/{quote(provider_id, safe='')}")
    if response.status_code == 404:
        return None
    attached = _attached(_data(response), name)
    if attached.id != provider_id:
        raise ProviderDown
    return attached


async def remove(provider_id: str) -> None:
    await _call("DELETE", f"/v1/domains/{quote(provider_id, safe='')}")
