"""Our own server with Caddy in front of the website, as the other way next to Custom Domain API.

Nothing has to be told to it. Caddy asks `GET /own-domain/allowed` before it gets a certificate, and
passes each visit on with the name of the domain. So the only thing that a domain needs is DNS that
leads to the server. How to set one up: docs/own-domains/caddy.md.
"""

from dns import asyncresolver
from dns.exception import DNSException

from app.core.config import get_settings
from app.core.logging import event
from app.core.security import new_token
from app.domains.hosted import Attached, ProviderDown
from app.domains.names import registrable_domain


async def add(name: str) -> Attached:
    return await _attached(name, new_token())


async def get(provider_id: str, name: str) -> Attached | None:
    return await _attached(name, provider_id)


async def hurry(provider_id: str) -> None:
    """Nobody waits here: the first visit gets the certificate."""


async def find(name: str) -> Attached | None:
    return None  # there is never anything to take off


async def remove(provider_id: str) -> None:
    """Caddy asks again before it renews a certificate, and then the answer is no."""


async def _attached(name: str, token: str) -> Attached:
    host = get_settings().caddy_host
    if name != registrable_domain(name):
        records = [{"type": "CNAME", "name": name, "value": f"{host}."}]
    else:
        # The domain itself cannot have a CNAME, because it also has other records.
        records = [{"type": "A", "name": name, "value": ip} for ip in await _addresses(host)]
    # Always asked for. A name may lead here because someone forgot to remove an old DNS record, and
    # without this anyone could put a page on it. The token is the id too, so it stays the same.
    proof = f"askmystuff-verify={token}"
    records.append({"type": "TXT", "name": f"_askmystuff.{name}", "value": proof})
    return Attached(token, name, records, active=None)


async def _addresses(host: str) -> list[str]:
    try:
        return sorted(str(row) for row in await asyncresolver.resolve(host, "A", lifetime=5))
    except DNSException as exc:
        event("the address of the Caddy server is unknown", error=type(exc).__name__)
        raise ProviderDown(made=False) from None
