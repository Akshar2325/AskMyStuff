"""Connecting a domain, finding out whether it works, and letting go of it again.

Something stands in front of the website for these domains: Custom Domain API, or our own server
with Caddy. The person chooses. It has the certificate of each domain and passes visits on to one
address of ours that shows shared chats and nothing else. This table says whose a domain is.

Custom Domain API has a list of its own, and the two can only drift apart in one direction: a name
may still be there although nobody has it here any more. Such a row has no owner, and `tend_forever`
tries until it is gone there too.
"""

import asyncio
import contextlib
import datetime as dt
import uuid

from dns import asyncresolver
from dns.exception import DNSException
from dns.resolver import NXDOMAIN, NoAnswer
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import event, log
from app.db.models import OwnDomain, ShareName
from app.db.session import SessionLocal
from app.domains import caddy, hosted
from app.domains.names import clean_domain, registrable_domain
from app.ingestion.web import fetch_json

# How long a domain may take up a place without working.
SET_UP = dt.timedelta(days=7)
BROKEN = dt.timedelta(days=30)
UNPROVEN = dt.timedelta(hours=1)  # after this, someone else may try with the same name
# How often the loop looks again. The settings page asks more often while it is open.
UNFINISHED = dt.timedelta(minutes=10)
FINISHED = dt.timedelta(hours=3)
IDLE_SECONDS = 600

PROVIDERS = {"hosted": hosted, "caddy": caddy}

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


async def connect(user_id: uuid.UUID, typed: str, provider: str | None = None) -> OwnDomain:
    """Without a provider it is the first one that has room."""
    name = clean_domain(typed)
    if name == registrable_domain(name):  # it cannot have a CNAME, and only Caddy does without
        provider = provider or ("caddy" if get_settings().caddy_host else "hosted")
        if provider == "hosted":
            example = f"Use a subdomain, such as chat.{name}."
            raise AppError(422, "needs_subdomain", example, values={"domain": name})
    async with _changing:
        async with SessionLocal() as db:
            if await of_user(db, user_id):
                raise AppError(409, "one_domain", "Remove your current domain first.")
            known = await db.scalar(select(OwnDomain).where(OwnDomain.name == name))
        # Someone who never got it to work does not keep the name from whoever can.
        unproven = known and not known.worked_at and known.created_at < _now() - UNPROVEN
        if known and known.user_id and not unproven:
            raise AppError(409, "domain_taken", "Another account has connected this domain.")
        if known:  # left over from before, or never proven
            await _take_from(known)
            try:
                await _let_go(known)
            except hosted.ProviderDown:
                raise down() from None
        async with SessionLocal() as db:
            open_ones = [each["id"] for each in await places(db) if each["used"] < each["limit"]]
        provider = provider or next(iter(open_ones), None)
        if provider not in open_ones:
            event("no place for another domain", provider=provider)
            raise AppError(409, "domains_full", "No more domains can be connected right now.")
        # Kept before the provider knows of it, and without an owner: whatever goes wrong from here
        # on, the name is found again and taken off.
        async with SessionLocal() as db:
            domain = OwnDomain(id=uuid.uuid4(), name=name, provider=provider)
            db.add(domain)
            await db.commit()
        this = OwnDomain.id == domain.id
        try:
            attached = await _attach(name, provider)
        except (hosted.ProviderDown, hosted.ProviderRefused) as exc:
            turned_down = isinstance(exc, hosted.ProviderRefused)
            if turned_down or not exc.made:  # nothing to take off, so the name is free at once
                async with SessionLocal() as db:
                    await db.execute(delete(OwnDomain).where(this))
                    await db.commit()
            raise (refused() if turned_down else down()) from None
        records = _shown(await _records(name, attached))
        async with SessionLocal() as db:
            values = {"provider_id": attached.id, "user_id": user_id, "records": records}
            await db.execute(update(OwnDomain).where(this).values(**values))
            await db.commit()
            return await db.get_one(OwnDomain, domain.id, populate_existing=True)


async def places(db: AsyncSession) -> list[dict]:
    """The ways that are on, and how full each one is. Rows without an owner count too: their domain
    is still there. A limit of 0 hides a way from new domains, to try it or to end it slowly."""
    rows = await db.execute(select(OwnDomain.provider, func.count()).group_by(OwnDomain.provider))
    used = {id: count for id, count in rows}
    limits = get_settings().domain_providers
    return [{"id": id, "used": used.get(id, 0), "limit": n} for id, n in limits.items() if n > 0]


def serves(domain: OwnDomain | None) -> bool:
    """True while links on this domain open. Turning a way off ends its domains at once."""
    return bool(
        domain and domain.status == "working" and domain.provider in get_settings().domain_providers
    )


async def may_have_certificate(name: str) -> bool:
    """What Caddy asks. Only for a name that someone proved to be theirs, or anyone could make it
    ask for so many certificates that nobody gets one any more."""
    name = name.lower().rstrip(".")
    settings = get_settings()
    if "caddy" not in settings.domain_providers:
        return False
    if name == settings.caddy_host:  # so the server itself can be tried with a browser
        return True
    async with SessionLocal() as db:
        known = select(OwnDomain.id).where(
            OwnDomain.name == name,
            OwnDomain.provider == "caddy",
            OwnDomain.user_id.is_not(None),
            OwnDomain.proven,
        )
        return await db.scalar(known) is not None


async def _attach(name: str, provider: str) -> hosted.Attached:
    way = PROVIDERS[provider]
    try:
        return await way.add(name)
    except hosted.ProviderRefused:
        # It may be ours already, when the answer to an earlier try got lost. Made again, it has a
        # new TXT record, so its new owner here has to prove that the name is theirs.
        try:
            found = await way.find(name)
        except hosted.ProviderDown:
            raise hosted.ProviderDown from None  # so it may well be there
        if not found:
            raise
        await way.remove(found.id)
        return await way.add(name)


async def disconnect(user_id: uuid.UUID) -> None:
    async with SessionLocal() as db:
        domain = await of_user(db, user_id)
        if not domain:
            return
        await db.execute(delete(ShareName).where(ShareName.domain_id == domain.id))
        domain.user_id = None  # nothing is served from here on
        await db.commit()
    async with _changing:
        with contextlib.suppress(hosted.ProviderDown):  # the loop tries again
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
    provider, provider_id = PROVIDERS[domain.provider], domain.provider_id
    if not provider_id:  # its answer never arrived. The name says if it was made after all.
        found = await provider.find(domain.name)
        provider_id = found.id if found else None
    if provider_id:
        await provider.remove(provider_id)
    async with SessionLocal() as db:
        await db.execute(delete(OwnDomain).where(OwnDomain.id == domain.id))
        await db.commit()


# --- does it work?


async def check(domain: OwnDomain) -> OwnDomain:
    """Save what is found. When the provider gives no answer, everything stays as it is."""
    status, records = await _look_at(domain)
    now = dt.datetime.now(dt.UTC)
    changed = status != domain.status
    values = {"status": status, "records": records, "checked_at": now}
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


async def _look_at(domain: OwnDomain) -> tuple[str, list[dict]]:
    name = domain.name
    async with _changing:
        if not domain.provider_id or not await _is_connected(domain):
            raise hosted.ProviderRefused
        attached = await PROVIDERS[domain.provider].get(domain.provider_id, name)
    not_yet = "broken" if domain.worked_at else "waiting"
    if not attached:  # someone removed it in the dashboard
        return not_yet, domain.records
    records = await _records(name, attached)
    *routing, proof = records
    if proof["found"] is None and domain.status == "working":
        # No answer from DNS says nothing. A domain that works is not switched off for that.
        return "working", domain.records
    if proof["found"] is not None:
        await _keep_proven(domain, proof["found"])
    if not proof["found"]:
        return not_yet, _shown(records)
    # A visit is worth more than what anyone says about the domain: it shows that DNS, the
    # certificate, and the way to our own address are right. The first one also makes the server
    # in front get the certificate.
    leads_here = any(record["found"] for record in routing)
    holds = leads_here if attached.active is None else attached.active
    if await opens(name):
        status = "working"
    elif holds or leads_here:
        # One visit that fails says little about a domain that worked until now.
        status = "working" if domain.status == "working" and holds else "securing"
    else:
        status = not_yet
    if status == "securing":
        await PROVIDERS[domain.provider].hurry(attached.id)
    return status, _shown(records)


async def _keep_proven(domain: OwnDomain, proven: bool) -> None:
    """Saved before the visit, because Caddy asks for it in the middle of that."""
    if domain.proven != proven:
        async with SessionLocal() as db:
            this = update(OwnDomain).where(OwnDomain.id == domain.id)
            await db.execute(this.values(proven=proven))
            await db.commit()
        domain.proven = proven


def _shown(records: list[dict]) -> list[dict]:
    return [record | {"found": bool(record["found"])} for record in records]


async def _is_connected(domain: OwnDomain) -> bool:
    async with SessionLocal() as db:
        owner = select(OwnDomain.user_id).where(OwnDomain.id == domain.id)
        return await db.scalar(owner) is not None


async def _records(name: str, attached: hosted.Attached) -> list[dict]:
    """What to add, with both ways to write a name, because some DNS providers want only the part
    before the domain. The one that proves whose the name is comes last."""
    apex = registrable_domain(name)
    wanted = [(each["type"], each["name"], each["value"]) for each in attached.records]
    wanted.sort(key=lambda record: record[0] == "TXT")
    records = []
    for kind, given, value in wanted:
        full = given.rstrip(".").lower()
        if full in ("", "@"):
            full = apex
        elif full != apex and not full.endswith(f".{apex}"):
            full = f"{full}.{apex}"  # only the part before the domain
        host = full.removesuffix(apex).removesuffix(".") or "@"
        found = await has_record(full, kind, value)
        records.append({"type": kind, "host": host, "name": full, "value": value, "found": found})
    return records


async def has_record(name: str, kind: str, value: str) -> bool | None:
    """None when DNS did not answer, which is something else than an answer without the record."""
    try:
        answer = await asyncresolver.resolve(name, kind, lifetime=5)
    except (NXDOMAIN, NoAnswer):
        return False
    except DNSException:
        return None
    if kind == "TXT":
        return any(b"".join(row.strings) == value.encode() for row in answer)
    return any(str(row).rstrip(".").lower() == value.rstrip(".").lower() for row in answer)


async def opens(name: str) -> bool:
    """Does https://name show our page for shared chats, and does that page know where it is?

    Only after the name was proven. `fetch_json` connects to public addresses only, and the
    certificate has to be right for the name.
    """
    try:
        answer = await fetch_json(f"https://{name}/share/domain.json", max_bytes=1000)
    except AppError:
        return False
    if answer.get("site") != "askmystuff":
        return False
    if answer.get("domain") != name:
        # It is our page, but without the name of the domain every chat would be "not found".
        event("the website does not get the name of the domain")
        return False
    return True


# --- what happens by itself


async def tend_forever() -> None:
    while True:
        _wake.clear()
        try:
            if get_settings().own_domains:
                await tend()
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
            update(OwnDomain).where(_is_on(), or_(never_worked, long_broken)).values(user_id=None)
        )
        await db.commit()
    async with _changing:
        for domain in await _all(OwnDomain.user_id.is_(None)):
            with contextlib.suppress(hosted.ProviderDown):  # one of them must not stop the others
                await _let_go(domain)
    finished = OwnDomain.status == "working"
    due = or_(
        finished & (OwnDomain.checked_at < now - FINISHED),
        ~finished & (OwnDomain.checked_at < now - UNFINISHED),
    )
    for domain in await _all(OwnDomain.user_id.is_not(None), due):
        with contextlib.suppress(hosted.ProviderRefused, hosted.ProviderDown):
            await check(domain)


async def _all(*conditions) -> list[OwnDomain]:
    """Only of the ways that are on. The others wait until theirs is on again."""
    async with SessionLocal() as db:
        return list(await db.scalars(select(OwnDomain).where(_is_on(), *conditions)))


def _is_on():
    return OwnDomain.provider.in_(get_settings().domain_providers)
