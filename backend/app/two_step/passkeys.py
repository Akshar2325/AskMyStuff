"""Passkeys (WebAuthn): what the browser is asked for, and the check of what it sends back.

Nothing here reads or writes the database.
"""

import json
from collections.abc import Iterable
from urllib.parse import urlsplit

from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import (
    base64url_to_bytes,
    bytes_to_base64url,
    generate_challenge,
    options_to_json_dict,
)
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)
from webauthn.registration.verify_registration_response import VerifiedRegistration

from app.core.config import get_settings
from app.core.logging import event
from app.db.models import Passkey, User
from app.two_step.codes import ISSUER

# How long the browser may wait for the person, in milliseconds.
WAIT = 5 * 60 * 1000
_TRANSPORTS = {transport.value for transport in AuthenticatorTransport}
# A made-up answer can fail in the parser before the checks of the library.
_REFUSED = (WebAuthnException, ValueError, TypeError, KeyError, AttributeError)


def _site() -> str:
    """Passkeys belong to this host, and a browser offers them on no other site."""
    return urlsplit(get_settings().web_url).hostname or ""


def _describe(passkeys: Iterable[Passkey]) -> list[PublicKeyCredentialDescriptor]:
    return [
        PublicKeyCredentialDescriptor(
            id=key.credential_id, transports=[AuthenticatorTransport(t) for t in key.transports]
        )
        for key in passkeys
    ]


def options_to_add(user: User, existing: Iterable[Passkey]) -> tuple[str, dict]:
    """The challenge, and the options for the browser."""
    challenge = generate_challenge()
    options = generate_registration_options(
        rp_id=_site(),
        rp_name=ISSUER,
        user_id=user.id.bytes,
        user_name=user.email,
        user_display_name=user.name,
        challenge=challenge,
        timeout=WAIT,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=_describe(existing),
    )
    return bytes_to_base64url(challenge), options_to_json_dict(options)


def options_to_use(passkeys: Iterable[Passkey] = ()) -> tuple[str, dict]:
    """Without passkeys the browser shows every one it has for this site."""
    challenge = generate_challenge()
    options = generate_authentication_options(
        rp_id=_site(),
        challenge=challenge,
        timeout=WAIT,
        allow_credentials=_describe(passkeys),
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return bytes_to_base64url(challenge), options_to_json_dict(options)


def challenge_of(credential: dict) -> str:
    """The challenge an answer claims to be for. It must still be looked up."""
    try:
        data = json.loads(base64url_to_bytes(credential["response"]["clientDataJSON"]))
        return str(data["challenge"])
    except _REFUSED:
        return ""


def id_of(credential: dict) -> bytes:
    try:
        return base64url_to_bytes(credential["rawId"])
    except _REFUSED:
        return b""


def transports_of(credential: dict) -> list[str]:
    """How the browser can reach the device again. Only a hint, so unknown words are dropped."""
    given = credential["response"].get("transports")
    return sorted(_TRANSPORTS.intersection(map(str, given))) if isinstance(given, list) else []


def verify_new(credential: dict, challenge: str) -> VerifiedRegistration | None:
    try:
        return verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(challenge),
            expected_rp_id=_site(),
            expected_origin=get_settings().web_url,
            require_user_verification=True,
        )
    except _REFUSED as error:
        event("passkey refused", step="add", reason=type(error).__name__)
        return None


def verify_use(credential: dict, challenge: str, passkey: Passkey) -> int | None:
    """The new sign count, or None if this answer does not prove anything.

    A count that does not grow means the key may have been copied, and is refused. Synced passkeys
    always send 0, which is fine as long as they never sent more.
    """
    try:
        handle = credential["response"].get("userHandle")
        if handle and base64url_to_bytes(handle) != passkey.user_id.bytes:
            raise ValueError("made for someone else")
        return verify_authentication_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(challenge),
            expected_rp_id=_site(),
            expected_origin=get_settings().web_url,
            credential_public_key=passkey.public_key,
            credential_current_sign_count=passkey.sign_count,
            require_user_verification=True,
        ).new_sign_count
    except _REFUSED as error:
        event("passkey refused", step="use", reason=type(error).__name__)
        return None
