"""Which names people may connect, and which short names they may give a link."""

import re
from functools import lru_cache
from urllib.parse import urlsplit

import idna
from publicsuffixlist import PublicSuffixList

from app.core.config import get_settings
from app.core.errors import AppError

LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?")
# They lead nowhere on the internet, or only inside one house (RFC 2606, 6761, 6762, 7686, 8375).
NOT_PUBLIC = {
    "alt",
    "arpa",
    "example",
    "home",
    "internal",
    "invalid",
    "lan",
    "local",
    "localhost",
    "onion",
    "test",
}
PROVIDER_NAMES = ("vercel.app", "vercel.dev", "vercel.com", "now.sh", "customdomainapi.com")

# Never as long as the token of a link (43), so an address can only mean one of the two.
SHORT_NAME = re.compile(r"[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])")
# Pages of the website. On another domain they do not exist, and nothing should look like one.
RESERVED = {
    "account",
    "admin",
    "api",
    "app",
    "askmystuff",
    "docs",
    "forgot-password",
    "login",
    "mcp",
    "not-me",
    "oauth",
    "onboarding",
    "pdfjs",
    "privacy",
    "reset-password",
    "share",
    "sign-in",
    "sign-up",
    "terms",
    "tour",
    "verify-email",
    "www",
}


@lru_cache
def _suffixes() -> PublicSuffixList:
    """The list that comes with the package, so nothing is loaded from the internet."""
    return PublicSuffixList()


def _within(name: str, parent: str) -> bool:
    return name == parent or name.endswith(f".{parent}")


def _not_allowed() -> AppError:
    return AppError(422, "domain_not_allowed", "This name can't be connected. Use one you own.")


def registrable_domain(name: str) -> str:
    return _suffixes().privatesuffix(name) or name


def clean_domain(typed: str) -> str:
    """The name as DNS knows it, or an error that says what to type."""
    bad = AppError(422, "domain_invalid", "Enter just the name of the domain: chat.example.com.")
    name = re.sub(r"^https?://", "", typed.strip().lower()).removesuffix("/").removesuffix(".")
    try:
        name = idna.encode(name, uts46=True).decode()  # also refuses names that are too long
    except (idna.IDNAError, UnicodeError):
        raise bad from None
    labels = name.split(".")
    if len(labels) < 2 or not all(LABEL.fullmatch(label) for label in labels):
        raise bad
    if labels[-1].isdigit():  # an IP address
        raise bad
    own_host = urlsplit(get_settings().web_url).hostname or ""
    # The whole domain, not only the website's own name. Its other subdomains are ours too, and
    # They must never be claimable as customer-controlled domains.
    ours = _suffixes().privatesuffix(own_host) or own_host
    if (
        labels[-1] in NOT_PUBLIC
        or _within(name, ours)
        or any(_within(name, parent) for parent in PROVIDER_NAMES)
        or _suffixes().privatesuffix(name) is None  # "co.uk" belongs to nobody
    ):
        raise _not_allowed()
    return name


def clean_short_name(typed: str) -> str:
    name = typed.strip().lower()
    if not SHORT_NAME.fullmatch(name):
        raise AppError(
            422,
            "short_name_invalid",
            "Use 3 to 40 letters, digits and hyphens. It can't start or end with a hyphen.",
        )
    if name in RESERVED:
        raise AppError(422, "short_name_reserved", "This name is reserved. Choose another one.")
    return name
