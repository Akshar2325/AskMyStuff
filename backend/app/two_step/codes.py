"""The codes of two-step login: six digits from an app (RFC 6238) and backup codes.

Nothing here reads or writes the database.
"""

import base64
import hashlib
import hmac
import re
import secrets
import time
import uuid
from urllib.parse import quote, urlencode

from argon2.low_level import Type, hash_secret_raw
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import get_settings

ISSUER = "AskMyStuff"
STEP_SECONDS = 30
BACKUP_CODES = 10
# No 0 and o, no 1, i and l. Twelve of these are about 60 bits.
ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"
_BACKUP_CODE = re.compile(f"[{ALPHABET}]{{12}}")


# --- encryption ---


def _cipher() -> Fernet:
    key = HKDF(SHA256(), length=32, salt=None, info=b"askmystuff two-step login")
    return Fernet(base64.urlsafe_b64encode(key.derive(get_settings().secret_key.encode())))


def encrypt(text: str) -> str:
    return _cipher().encrypt(text.encode()).decode()


def decrypt(token: str, max_age: int | None = None) -> str | None:
    """None if SECRET_KEY is missing or not the one it was encrypted with, or if it is too old."""
    if not get_settings().secret_key:
        return None
    try:
        return _cipher().decrypt(token, ttl=max_age).decode()
    except InvalidToken:
        return None


# --- codes from an app ---


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def app_code(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), step.to_bytes(8, "big"), hashlib.sha1).digest()
    start = digest[-1] & 15
    number = int.from_bytes(digest[start : start + 4], "big") & 0x7FFFFFFF
    return f"{number % 1_000_000:06}"


def matching_step(secret: str, code: str, after: int = 0) -> int | None:
    """The time step this code belongs to: now, or one step to either side for a clock that is off.

    Steps up to `after` were used already, so their codes no longer count.
    """
    now = int(time.time()) // STEP_SECONDS
    for step in (now, now - 1, now + 1):
        if step > after and secrets.compare_digest(app_code(secret, step), code):
            return step
    return None


def as_app_code(text: str) -> str | None:
    """The six digits, with or without the space that apps show in the middle."""
    digits = "".join(text.split())
    return digits if re.fullmatch("[0-9]{6}", digits) else None


def app_link(secret: str, email: str) -> str:
    """What the QR code says."""
    query = urlencode({"secret": secret, "issuer": ISSUER})
    return f"otpauth://totp/{ISSUER}:{quote(email)}?{query}"


# --- backup codes ---


def new_backup_code() -> str:
    code = "".join(secrets.choice(ALPHABET) for _ in range(12))
    return "-".join((code[:4], code[4:8], code[8:]))


def as_backup_code(text: str) -> str | None:
    """The code without its dashes, or None for a text that cannot be one."""
    plain = re.sub(r"[\s‐-―-]", "", text).lower()
    return plain if _BACKUP_CODE.fullmatch(plain) else None


def hash_backup_code(user_id: uuid.UUID, code: str) -> str:
    """Slow on purpose, so a leaked database cannot be searched for codes. The person's id is the
    salt: the same code always gives the same hash, and the row is found by it."""
    return hash_secret_raw(
        code.encode(), user_id.bytes, 2, 19_456, 1, hash_len=32, type=Type.ID
    ).hex()
