"""The few requests to Vercel that attach a domain to the website and read what its DNS lacks.

https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains describes them.
"""

from dataclasses import dataclass

import httpx

from app.core.config import get_settings
from app.core.logging import event

API = "https://api.vercel.com"
TIMEOUT = 15


class VercelDown(Exception):
    """No useful answer: it is down, too busy, or does not take our token. Nothing is known."""


class VercelRefused(Exception):
    """A clear no to this domain, for example because another project uses it."""


@dataclass(frozen=True)
class Attached:
    apex: str  # the domain without a subdomain, which is where the DNS records are kept
    verified: bool
    # TXT records Vercel asks for when the domain is used in another account: (name, value)
    challenges: list[tuple[str, str]]


@dataclass(frozen=True)
class Dns:
    leads_to_vercel: bool
    ready: bool  # and Vercel can make a certificate
    cname: str
    ipv4: str


async def _call(method: str, path: str, json: dict | None = None, **params: str) -> httpx.Response:
    settings = get_settings()
    if settings.vercel_team_id:
        params["teamId"] = settings.vercel_team_id
    headers = {"Authorization": f"Bearer {settings.vercel_token}"}
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            response = await client.request(
                method, API + path, json=json, params=params, headers=headers
            )
    except httpx.HTTPError as exc:
        event("vercel did not answer", error=type(exc).__name__)
        raise VercelDown from None
    if response.is_success or response.status_code == 404:
        return response
    error = _body(response).get("error") or {}
    event("vercel said no", method=method, status=response.status_code, code=error.get("code"))
    # 401, 402, 429 and the like are about our account or their servers, not about this domain.
    ours = error.get("invalidToken") or error.get("missingToken")
    if response.status_code in (400, 403, 409) and not ours:
        raise VercelRefused
    raise VercelDown


def _body(response: httpx.Response) -> dict:
    try:
        body = response.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def _domains() -> str:
    return f"/projects/{get_settings().vercel_project_id}/domains"


def _attached(response: httpx.Response) -> Attached:
    body = _body(response)
    if "apexName" not in body:
        raise VercelDown
    return Attached(
        apex=body["apexName"],
        verified=body["verified"],
        challenges=[
            (each["domain"], each["value"])
            for each in body.get("verification") or []
            if each["type"] == "TXT"
        ],
    )


async def add(name: str) -> Attached:
    response = await _call("POST", f"/v10{_domains()}", {"name": name})
    return _attached(response)  # a 404 means that the project is not there, so nobody gets one


async def get(name: str) -> Attached | None:
    response = await _call("GET", f"/v9{_domains()}/{name}")
    return None if response.status_code == 404 else _attached(response)


async def verify(name: str) -> bool:
    """Asks Vercel to look for its TXT record now."""
    try:
        response = await _call("POST", f"/v9{_domains()}/{name}/verify")
    except VercelRefused:  # 400: the record is missing or not right yet
        return False
    return _body(response).get("verified") is True


async def remove(name: str) -> None:
    """A domain that is not there any more is fine too. It stays known to the Vercel account: taking
    it off there as well could delete a domain that its owner uses for something else."""
    try:
        await _call("DELETE", f"/v9{_domains()}/{name}")
    except VercelRefused:
        raise VercelDown from None  # it has to go, so it is tried again later


async def dns(name: str) -> Dns:
    project = get_settings().vercel_project_id
    response = await _call("GET", f"/v6/domains/{name}/config", projectIdOrName=project)
    body = _body(response)
    if "misconfigured" not in body:
        raise VercelDown

    def best(key: str):
        ranked = sorted(body.get(key) or [], key=lambda each: each["rank"])
        return ranked[0]["value"] if ranked else ""

    addresses = best("recommendedIPv4")
    return Dns(
        leads_to_vercel=body.get("configuredBy") in ("A", "CNAME", "http"),
        ready=body["misconfigured"] is False,
        cname=best("recommendedCNAME"),
        ipv4=addresses[0] if addresses else "",
    )
