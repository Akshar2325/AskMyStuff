"""Connect and reconcile customer domains without changing the frontend hosting account."""

import asyncio
import contextlib
import datetime as dt
import uuid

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
from app.domains import cnames
from app.domains.names import clean_domain, registrable_domain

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
            if known:
                if not known.provider_id:
                    raise down()
                await _take_from(known)
                await _let_go(known)
            elif count >= min(25, get_settings().max_own_domains):
                event("no place for another domain", limit=count)
                raise AppError(409, "domains_full", "No more domains can be connected right now.")
            # Require a fresh proof even if the customer's old CNAME still points to our service.
            proof = f"askmystuff-verify={new_token()}"
            async with SessionLocal() as db:
                domain = OwnDomain(id=uuid.uuid4(), name=name, proof=proof)
                db.add(domain)
                await db.commit()
            attached = await cnames.add(name)
        except cnames.ProviderDown:
            # A timeout may have created the remote domain. Keep the reserved row for an operator;
            # never blindly delete a provider domain by hostname.
            raise down() from None
        except cnames.ProviderRefused:
            async with SessionLocal() as db:
                await db.execute(delete(OwnDomain).where(OwnDomain.name == name))
                await db.commit()
            raise refused() from None
        # Record the provider ID before any DNS lookup so a failure can still be reconciled.
        async with SessionLocal() as db:
            await db.execute(
                update(OwnDomain).where(OwnDomain.id == domain.id).values(provider_id=attached.id)
            )
            await db.commit()
        try:
            records = await _records(name, attached, proof)
        except cnames.ProviderDown:
            raise down() from None
        async with SessionLocal() as db:
            values = {"user_id": user_id, "records": records}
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
        with contextlib.suppress(cnames.ProviderDown):  # the loop tries again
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
    if not domain.provider_id:
        event("domain requires provider reconciliation", domain_id=str(domain.id))
        return
    await cnames.remove(domain.provider_id)
    async with SessionLocal() as db:
        await db.execute(delete(OwnDomain).where(OwnDomain.id == domain.id))
        await db.commit()


# --- does it work?


async def check(domain: OwnDomain) -> OwnDomain:
    """Save what is found. When the provider gives no answer, everything stays as it is."""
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
    async with _changing:
        if not domain.provider_id or not await _is_connected(domain):
            raise cnames.ProviderRefused
        attached = await cnames.get(domain.provider_id, name)
    not_ready = "broken" if domain.worked_at else "waiting"
    if not attached:
        return not_ready, domain.records, proof
    records = await _records(name, attached, proof)
    # Never treat provider availability alone as proof of a user's ownership.
    if not proof or not all(record["found"] for record in records):
        return not_ready, records, proof
    return ("working" if attached.active else "securing"), records, proof


async def _is_connected(domain: OwnDomain) -> bool:
    async with SessionLocal() as db:
        owner = select(OwnDomain.user_id).where(OwnDomain.id == domain.id)
        return await db.scalar(owner) is not None


async def _records(name: str, attached: cnames.Attached, proof: str | None) -> list[dict]:
    apex = registrable_domain(name)
    raw = list(attached.records)
    if proof:
        raw.append({"type": "TXT", "name": f"_askmystuff.{name}", "value": proof})
    records = []
    for item in raw:
        kind, full, value = item["type"], item["name"].rstrip("."), item["value"]
        if full != apex and not full.endswith(f".{apex}"):
            raise cnames.ProviderDown
        host = full.removesuffix(apex).removesuffix(".") or "@"
        records.append(
            {
                "type": kind,
                "host": host,
                "name": full,
                "value": value,
                "found": await has_record(full, kind, value),
            }
        )
    return records


async def has_record(name: str, kind: str, value: str) -> bool:
    try:
        answer = await asyncresolver.resolve(name, kind, lifetime=5)
    except DNSException:
        return False
    if kind == "TXT":
        return any(b"".join(row.strings) == value.encode() for row in answer)
    return any(str(row).rstrip(".").lower() == value.rstrip(".").lower() for row in answer)


# --- what happens by itself


async def tend_forever() -> None:
    while True:
        _wake.clear()
        try:
            if get_settings().own_domains:
                await tend()
        except cnames.ProviderDown:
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
        with contextlib.suppress(cnames.ProviderRefused):
            await check(domain)


async def _all(*conditions) -> list[OwnDomain]:
    async with SessionLocal() as db:
        return list(await db.scalars(select(OwnDomain).where(*conditions)))
