"""Connecting a domain, finding out whether it works, and taking it off Vercel again.

Vercel attaches a domain to the website and makes its certificate. This table says whose it is. The
two can only drift apart in one direction: a name may still be at Vercel although nobody has it here
any more. Such a row has no owner, and `tend_forever` tries until Vercel has let go of it.
"""

import asyncio
import contextlib
import datetime as dt
import uuid
from urllib.parse import urlsplit

import httpx
from dns import asyncresolver
from dns.exception import DNSException
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import event, log
from app.core.security import new_token
from app.db.models import OwnDomain, ShareName
from app.db.session import SessionLocal
from app.domains import vercel
from app.domains.names import clean_domain

# How long a domain may take up a place without working.
SET_UP = dt.timedelta(days=7)
BROKEN = dt.timedelta(days=30)
UNPROVEN = dt.timedelta(hours=1)  # after this, someone else may try with the same name
# How often the loop looks again. The settings page asks more often while it is open.
UNFINISHED = dt.timedelta(minutes=10)
FINISHED = dt.timedelta(hours=3)
IDLE_SECONDS = 600

_wake = asyncio.Event()
# One change to the list at a time, so the limit holds and a name that is being connected is not
# taken for one that was left over.
_changing = asyncio.Lock()


def wake() -> None:
    _wake.set()


def down() -> AppError:
    message = "The service that connects domains is not answering. Try again in a few minutes."
    return AppError(503, "domains_down", message)


def refused() -> AppError:
    message = "This domain could not be connected. It may already be in use by another website."
    return AppError(409, "domain_refused", message)


# --- what the owner does


async def connect(user_id: uuid.UUID, typed: str) -> OwnDomain:
    name = clean_domain(typed)
    async with _changing:
        async with SessionLocal() as db:
            if await of_user(db, user_id):
                raise AppError(409, "one_domain", "Remove your current domain first.")
            known = await db.scalar(select(OwnDomain).where(OwnDomain.name == name))
            count = await db.scalar(select(func.count()).select_from(OwnDomain))
        # Someone who never got it to work does not keep the name from whoever can.
        unproven = known and not known.worked_at and known.created_at < _now() - UNPROVEN
        if known and known.user_id and not unproven:
            raise AppError(409, "domain_taken", "Another account has connected this domain.")
        try:
            if known:  # left over from before, or never proven
                await _take_from(known)
                await _let_go(known)
            elif count >= get_settings().max_own_domains:
                event("no place for another domain", limit=count)
                raise AppError(409, "domains_full", "No more domains can be connected right now.")
            # A name that leads to Vercel already may belong to someone who only forgot to remove
            # their DNS record. Without this, anyone could put a page on it.
            before = await vercel.dns(name)
            proof = f"askmystuff-verify={new_token()}" if before.leads_to_vercel else None
            # Kept before Vercel knows of it, and without an owner: whatever goes wrong from here
            # on, the name is found again and taken off.
            async with SessionLocal() as db:
                domain = OwnDomain(id=uuid.uuid4(), name=name, proof=proof)
                db.add(domain)
                await db.commit()
            attached = await vercel.add(name)
        except vercel.VercelDown:
            raise down() from None
        except vercel.VercelRefused:
            async with SessionLocal() as db:
                await db.execute(delete(OwnDomain).where(OwnDomain.name == name))
                await db.commit()
            raise refused() from None
        async with SessionLocal() as db:
            values = {"user_id": user_id, "records": _records(name, attached, before, proof)}
            await db.execute(update(OwnDomain).where(OwnDomain.id == domain.id).values(**values))
            await db.commit()
            return await db.get_one(OwnDomain, domain.id, populate_existing=True)


async def disconnect(user_id: uuid.UUID) -> None:
    async with SessionLocal() as db:
        domain = await of_user(db, user_id)
        if not domain:
            return
        await db.execute(delete(ShareName).where(ShareName.domain_id == domain.id))
        domain.user_id = None  # nothing is served from here on
        await db.commit()
    async with _changing:
        with contextlib.suppress(vercel.VercelDown):  # the loop tries again
            await _let_go(domain)


async def of_user(db: AsyncSession, user_id: uuid.UUID) -> OwnDomain | None:
    return await db.scalar(select(OwnDomain).where(OwnDomain.user_id == user_id))


def kept_until(domain: OwnDomain) -> dt.datetime | None:
    """When a domain that does not work is taken off by itself."""
    if domain.status == "broken":
        return domain.changed_at + BROKEN
    return None if domain.worked_at else domain.created_at + SET_UP


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


async def _take_from(domain: OwnDomain) -> None:
    async with SessionLocal() as db:
        await db.execute(delete(ShareName).where(ShareName.domain_id == domain.id))
        await db.execute(update(OwnDomain).where(OwnDomain.id == domain.id).values(user_id=None))
        await db.commit()


async def _let_go(domain: OwnDomain) -> None:
    await vercel.remove(domain.name)
    async with SessionLocal() as db:
        await db.execute(delete(OwnDomain).where(OwnDomain.id == domain.id))
        await db.commit()


# --- does it work?


async def check(domain: OwnDomain) -> OwnDomain:
    """Looks now and saves what it finds. When Vercel gives no answer, everything stays as it is."""
    status, records, proof = await _look_at(domain)
    now = dt.datetime.now(dt.UTC)
    changed = status != domain.status
    values = {"status": status, "records": records, "proof": proof, "checked_at": now}
    if changed:
        values["changed_at"] = now
        event("domain", status=status, before=domain.status)
    if status == "working" and not domain.worked_at:
        values["worked_at"] = now
    async with SessionLocal() as db:
        await db.execute(update(OwnDomain).where(OwnDomain.id == domain.id).values(**values))
        await db.commit()
    for field, value in values.items():
        setattr(domain, field, value)
    return domain


async def _look_at(domain: OwnDomain) -> tuple[str, list[dict], str | None]:
    name, proof = domain.name, domain.proof
    # Someone may have removed it in the dashboard of Vercel.
    # Under the same lock as removing it, or a check could put it back a moment later.
    async with _changing:
        if not await _is_connected(domain):
            raise vercel.VercelRefused
        attached = await vercel.get(name) or await vercel.add(name)
    if not attached.verified and await vercel.verify(name):
        attached = vercel.Attached(attached.apex, True, [])
    if proof and await has_txt(f"_askmystuff.{name}", proof):
        proof = None
    dns = await vercel.dns(name)
    status = "broken" if domain.worked_at else "waiting"
    if attached.verified and not proof:
        # A visit is worth more than what Vercel thinks of the records: it also shows that the
        # certificate is there. A name that leads elsewhere is not visited.
        likely = dns.leads_to_vercel or dns.ready or domain.status == "working"
        if likely and await opens(name):
            status = "working"
        elif dns.ready:
            # One visit that fails says little about a domain that worked until now.
            status = "working" if domain.status == "working" else "securing"
    return status, _records(name, attached, dns, proof), proof


async def _is_connected(domain: OwnDomain) -> bool:
    async with SessionLocal() as db:
        owner = select(OwnDomain.user_id).where(OwnDomain.id == domain.id)
        return await db.scalar(owner) is not None


def _records(
    name: str, attached: vercel.Attached, dns: vercel.Dns, proof: str | None
) -> list[dict]:
    """Both ways to write a name, because some providers want only the part before the domain."""

    def record(kind: str, full: str, value: str, found: bool = False) -> dict:
        host = full.removesuffix(attached.apex).removesuffix(".") or "@"
        return {"type": kind, "host": host, "name": full, "value": value, "found": found}

    # The domain itself cannot have a CNAME, because it also has other records.
    kind, value = ("A", dns.ipv4) if name == attached.apex else ("CNAME", dns.cname)
    records = [record(kind, name, value, dns.ready)]
    records += [record("TXT", full, value) for full, value in attached.challenges]
    if proof:
        records.append(record("TXT", f"_askmystuff.{name}", proof))
    return records


async def has_txt(name: str, value: str) -> bool:
    try:
        answer = await asyncresolver.resolve(name, "TXT", lifetime=5)
    except DNSException:
        return False
    return any(b"".join(row.strings) == value.encode() for row in answer)


async def opens(name: str) -> bool:
    """Does https://name lead to this website? Its first page sends everyone to our own address."""
    try:
        # Nothing is read. The certificate has to be right for this name, so a name that leads into
        # our own network gets no further than the handshake.
        async with (
            httpx.AsyncClient(timeout=10, follow_redirects=False) as client,
            client.stream("GET", f"https://{name}/") as response,
        ):
            target = response.headers.get("location", "")
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        return False
    return urlsplit(target).hostname == urlsplit(get_settings().web_url).hostname


# --- what happens by itself


async def tend_forever() -> None:
    while True:
        _wake.clear()
        try:
            if get_settings().own_domains:
                await tend()
        except vercel.VercelDown:
            pass  # it is in the log, and the next round tries again
        except Exception:
            log.exception("domain loop error")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(_wake.wait(), IDLE_SECONDS)


async def tend() -> None:
    now = dt.datetime.now(dt.UTC)
    never_worked = OwnDomain.worked_at.is_(None) & (OwnDomain.created_at < now - SET_UP)
    long_broken = (OwnDomain.status == "broken") & (OwnDomain.changed_at < now - BROKEN)
    async with SessionLocal() as db:
        await db.execute(
            update(OwnDomain).where(or_(never_worked, long_broken)).values(user_id=None)
        )
        await db.commit()
    async with _changing:
        for domain in await _all(OwnDomain.user_id.is_(None)):
            await _let_go(domain)
    finished = OwnDomain.status == "working"
    due = or_(
        finished & (OwnDomain.checked_at < now - FINISHED),
        ~finished & (OwnDomain.checked_at < now - UNFINISHED),
    )
    for domain in await _all(OwnDomain.user_id.is_not(None), due):
        with contextlib.suppress(vercel.VercelRefused):
            await check(domain)


async def _all(*conditions) -> list[OwnDomain]:
    async with SessionLocal() as db:
        return list(await db.scalars(select(OwnDomain).where(*conditions)))
