"""Two-step login: codes from an app, passkeys, backup codes, and what an attacker would try."""

import asyncio
import datetime as dt
import re
import time
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import func, select, text, update

from app.core import ratelimit
from app.core.config import get_settings
from app.db.models import (
    AuthChallenge,
    AuthenticatorApp,
    AuthSession,
    BackupCode,
    Passkey,
    PasswordReset,
    User,
)
from app.db.session import SessionLocal, engine
from app.two_step import codes, service
from tests.passkey_device import PRESENT, Device, add_passkey, use_passkey

EMAIL, PASSWORD = "ann@example.com", "correct horse"
ACCOUNT = {"email": EMAIL, "password": PASSWORD}


class Clock:
    """The time for codes, so a test need not wait 30 seconds for the next one."""

    def __init__(self):
        self.now = time.time()

    def time(self) -> float:
        return self.now

    def code(self, secret: str, steps: int = 0) -> str:
        return codes.app_code(secret, int(self.now) // 30 + steps)

    def next_code(self, secret: str) -> str:
        self.now += 30
        return self.code(secret)


@pytest.fixture
def clock(monkeypatch) -> Clock:
    clock = Clock()
    monkeypatch.setattr(codes, "time", SimpleNamespace(time=clock.time))
    return clock


@pytest.fixture
async def ann(make_client):
    return await make_client(EMAIL)


async def set_up_app(client, clock) -> tuple[str, list[str] | None]:
    begun = (await client.post("/security/app")).json()
    body = {"setup": begun["setup"], "code": clock.next_code(begun["secret"])}
    done = await client.post("/security/app/confirm", json=body)
    assert done.status_code == 200, done.text
    return begun["secret"], done.json()["backup_codes"]


async def signed_in(client) -> bool:
    return (await client.get("/account")).status_code == 200


async def two_step_on(client) -> bool:
    return (await client.get("/security")).json()["on"]


async def second_step(client, code: str):
    return await client.post("/auth/second-step", json={"code": code})


async def new_password(client, password: str = "a new password"):
    return await client.post("/auth/new-password", json={"password": password})


async def change(statement) -> None:
    async with SessionLocal() as db:
        await db.execute(statement)
        await db.commit()


async def count(table) -> int:
    async with SessionLocal() as db:
        return await db.scalar(select(func.count()).select_from(table))


async def warm_up() -> None:
    """Opens connections first. Otherwise one request is done before the next has its own."""
    async with asyncio.TaskGroup() as group:
        for _ in range(4):
            group.create_task(count(User))


async def make_session_old() -> None:
    old = dt.datetime.now(dt.UTC) - dt.timedelta(minutes=11)
    await change(update(AuthSession).values(proved_at=old))


def a_minute_later() -> None:
    """For the limits on addresses and sign-ins. Those for an hour go on."""
    for key in [key for key in ratelimit._hits if key.startswith(("auth:", "sign-in:"))]:
        ratelimit.forget(key)


def error(response) -> str:
    return response.json()["error"]["code"]


# --- codes ---


@pytest.mark.parametrize(
    ("at", "code"),
    # The examples of RFC 6238, without their first two digits.
    [(59, "287082"), (1111111109, "081804"), (1234567890, "005924"), (20000000000, "353130")],
)
def test_app_codes_follow_the_standard(at, code):
    assert codes.app_code("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", at // 30) == code


def test_a_clock_may_be_one_step_off_and_no_more(clock):
    secret = codes.new_secret()
    now = int(clock.now) // 30
    for steps in (-1, 0, 1):
        assert codes.matching_step(secret, clock.code(secret, steps)) == now + steps
    assert codes.matching_step(secret, clock.code(secret, -2)) is None
    assert codes.matching_step(secret, clock.code(secret, 2)) is None
    assert codes.matching_step(secret, clock.code(secret), after=now) is None


def test_typed_codes_are_read_kindly():
    assert codes.as_app_code(" 123 456 ") == "123456"
    assert codes.as_app_code("12345") is codes.as_app_code("١٢٣٤٥٦") is None
    code = codes.new_backup_code()
    assert re.fullmatch(r"([2-9a-hjkmnp-z]{4}-){2}[2-9a-hjkmnp-z]{4}", code)
    plain = code.replace("-", "")
    for typed in (code, code.upper(), f" {plain} ", code.replace("-", " "), code.replace("-", "–")):
        assert codes.as_backup_code(typed) == plain
    assert codes.as_backup_code(plain[:-1]) is codes.as_backup_code(f"{plain[:-1]}0") is None


def test_a_key_is_encrypted_and_lost_with_the_secret_key(monkeypatch):
    secret = codes.new_secret()
    stored = codes.encrypt(secret)
    assert secret not in stored and codes.decrypt(stored) == secret
    for key in ("another key", ""):
        monkeypatch.setattr(get_settings(), "secret_key", key)
        assert codes.decrypt(stored) is None


# --- signing in with an app ---


async def test_an_app_code_is_asked_for_and_works_once(ann, clock, anonymous):
    secret, backup_codes = await set_up_app(ann, clock)
    assert len(set(backup_codes)) == 10
    status = await ann.get("/security")
    assert status.json()["on"] and status.json()["app"]["works"]
    assert status.json()["backup_codes_left"] == 10
    assert secret not in status.text and backup_codes[0] not in status.text

    first = await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert first.json() == {"second_step": {"passkey": False, "app": True}}
    assert "ams_session" not in anonymous.cookies and not await signed_in(anonymous)
    assert (await anonymous.get("/auth/second-step")).json() == first.json()
    # The code that finished the set-up is used up as well.
    assert error(await second_step(anonymous, clock.code(secret))) == "bad_code"
    code = clock.next_code(secret)
    done = await second_step(anonymous, f"{code[:3]} {code[3:]}")
    assert done.json()["email"] == EMAIL and await signed_in(anonymous)

    await anonymous.post("/auth/sign-out")
    assert (await second_step(anonymous, clock.next_code(secret))).status_code == 401
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    replayed = clock.code(secret, -1)
    assert replayed == code
    assert error(await second_step(anonymous, replayed)) == "bad_code"


async def test_the_same_code_twice_at_once_signs_in_once(ann, clock, make_client, anonymous):
    secret, _ = await set_up_app(ann, clock)
    other = await make_client()
    for client in (anonymous, other):
        await client.post("/auth/sign-in", json=ACCOUNT)
    code = clock.next_code(secret)
    await warm_up()
    answers = await asyncio.gather(second_step(anonymous, code), second_step(other, code))
    assert sorted(answer.status_code for answer in answers) == [200, 401]


async def test_five_wrong_codes_end_the_attempt(ann, clock, anonymous):
    secret, _ = await set_up_app(ann, clock)
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    # All at once, so counting after checking would let more through.
    wrong = await asyncio.gather(*(second_step(anonymous, "000000") for _ in range(8)))
    assert sorted(error(answer) for answer in wrong) == ["bad_code"] * 4 + ["sign_in_again"] * 4
    assert error(await second_step(anonymous, clock.next_code(secret))) == "sign_in_again"
    # The right password begins a new attempt.
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert (await second_step(anonymous, clock.code(secret))).status_code == 200


async def test_wrong_codes_are_counted_for_the_account_too(ann, clock, anonymous):
    secret, backup_codes = await set_up_app(ann, clock)
    for _ in range(service.WRONG_CODES_PER_DAY // service.MAX_TRIES):
        await anonymous.post("/auth/sign-in", json=ACCOUNT)
        for _ in range(service.MAX_TRIES):
            await second_step(anonymous, "000000")
        # Neither waiting a minute between attempts nor a restart of the API helps.
        ratelimit.reset()
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    tomorrow = await second_step(anonymous, clock.next_code(secret))
    assert (tomorrow.status_code, error(tomorrow)) == (429, "wrong_codes_today")
    # A backup code cannot be guessed, so it still works. A new password starts the count again.
    assert (await second_step(anonymous, backup_codes[0])).json() == {"new_password": True}
    assert (await new_password(anonymous)).status_code == 200
    await anonymous.post("/auth/sign-in", json=ACCOUNT | {"password": "a new password"})
    assert (await second_step(anonymous, clock.code(secret))).status_code == 200


async def test_an_attempt_ends_after_ten_minutes(ann, clock, anonymous):
    secret, _ = await set_up_app(ann, clock)
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert 9 * 60 < (await time_left()).total_seconds() <= 10 * 60
    await change(update(AuthChallenge).values(expires_at=dt.datetime.now(dt.UTC)))
    assert error(await anonymous.get("/auth/second-step")) == "sign_in_again"
    assert error(await second_step(anonymous, clock.next_code(secret))) == "sign_in_again"
    # The next attempt also clears old ones away.
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert await count(AuthChallenge) == 1


async def time_left() -> dt.timedelta:
    async with SessionLocal() as db:
        return await db.scalar(select(AuthChallenge.expires_at)) - dt.datetime.now(dt.UTC)


async def test_nothing_is_on_until_a_code_from_the_app_works(ann, make_client, clock):
    begun = (await ann.post("/security/app")).json()
    link = urlparse(begun["link"])
    assert link.scheme == "otpauth" and link.path == "/AskMyStuff:ann%40example.com"
    assert parse_qs(link.query) == {"secret": [begun["secret"]], "issuer": ["AskMyStuff"]}
    body = {"setup": begun["setup"], "code": "000000"}
    assert error(await ann.post("/security/app/confirm", json=body)) == "bad_code"
    assert not await two_step_on(ann)
    # What was begun for one person is of no use to another.
    bob = await make_client()
    body["code"] = clock.code(begun["secret"])
    assert error(await bob.post("/security/app/confirm", json=body)) == "setup_expired"
    assert not await two_step_on(bob)


async def test_an_app_can_be_moved_to_another_phone(ann, clock, anonymous):
    old, _ = await set_up_app(ann, clock)
    new, backup_codes = await set_up_app(ann, clock)
    assert backup_codes is None  # the ones from before still work
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert (await second_step(anonymous, clock.next_code(old))).status_code == 401
    assert (await second_step(anonymous, clock.code(new))).status_code == 200


async def test_without_a_secret_key_there_is_no_app_and_nobody_gets_in(
    ann, clock, anonymous, monkeypatch
):
    secret, backup_codes = await set_up_app(ann, clock)
    async with engine.connect() as db:
        assert secret not in await db.scalar(select(AuthenticatorApp.secret))
    monkeypatch.setattr(get_settings(), "secret_key", "")
    status = (await ann.get("/security")).json()
    assert status["on"] and status["app"]["works"] is status["app_offered"] is False
    assert (await ann.post("/security/app")).status_code == 404
    first = await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert first.json() == {"second_step": {"passkey": False, "app": False}}
    assert error(await second_step(anonymous, clock.next_code(secret))) == "bad_code"
    assert (await second_step(anonymous, backup_codes[0])).json() == {"new_password": True}


# --- backup codes ---


async def test_a_backup_code_after_the_password_gives_a_new_password_and_signs_in(
    ann, clock, anonymous
):
    _, backup_codes = await set_up_app(ann, clock)
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    answer = await second_step(anonymous, backup_codes[0].upper())
    assert answer.json() == {"new_password": True} and not await signed_in(anonymous)
    waiting = await anonymous.get("/auth/new-password")
    assert waiting.json() == {"has_password": True, "signs_in": True}
    assert (await new_password(anonymous, "short")).status_code == 422
    assert (await new_password(anonymous)).json()["account"]["email"] == EMAIL
    # Signed in here and nowhere else, two-step login is still on, and the way in is closed.
    assert await signed_in(anonymous) and not await signed_in(ann)
    status = (await anonymous.get("/security")).json()
    assert status["on"] and status["backup_codes_left"] == 9
    assert error(await new_password(anonymous)) == "sign_in_again"
    # A lost phone can be removed straight away, without proving anything again.
    assert (await anonymous.delete("/security/app")).status_code == 204

    # The code is used up.
    await set_up_app(anonymous, clock)
    changed = ACCOUNT | {"password": "a new password"}
    await ann.post("/auth/sign-in", json=changed)
    assert error(await second_step(ann, backup_codes[0])) == "bad_code"


async def test_a_backup_code_as_password_gives_a_new_password_and_nothing_else(
    ann, clock, anonymous
):
    _, backup_codes = await set_up_app(ann, clock)
    answer = await anonymous.post("/auth/sign-in", json=ACCOUNT | {"password": backup_codes[0]})
    assert answer.status_code == 200 and answer.json() == {"new_password": True}
    waiting = await anonymous.get("/auth/new-password")
    assert waiting.json() == {"has_password": True, "signs_in": False}
    assert (await anonymous.get("/auth/second-step")).status_code == 401
    assert (await new_password(anonymous)).json() == {"account": None}
    assert not await signed_in(anonymous) and not await signed_in(ann)
    # The second step is still asked for, and another backup code counts there.
    changed = ACCOUNT | {"password": "a new password"}
    again = await anonymous.post("/auth/sign-in", json=changed)
    assert again.json() == {"second_step": {"passkey": False, "app": True}}
    assert error(await second_step(anonymous, backup_codes[0])) == "bad_code"
    assert (await second_step(anonymous, backup_codes[1])).json() == {"new_password": True}
    assert (await new_password(anonymous, "yet another one")).json()["account"]


async def test_a_backup_code_twice_at_once_works_once(ann, clock, anonymous):
    _, backup_codes = await set_up_app(ann, clock)
    body = ACCOUNT | {"password": backup_codes[0]}
    await warm_up()
    answers = await asyncio.gather(*(anonymous.post("/auth/sign-in", json=body) for _ in range(4)))
    assert sorted(answer.status_code for answer in answers) == [200, 401, 401, 401]


async def test_the_new_password_must_be_chosen_soon(ann, clock, anonymous):
    _, backup_codes = await set_up_app(ann, clock)
    await anonymous.post("/auth/sign-in", json=ACCOUNT | {"password": backup_codes[0]})
    await change(update(PasswordReset).values(expires_at=dt.datetime.now(dt.UTC)))
    assert error(await anonymous.get("/auth/new-password")) == "sign_in_again"
    assert error(await new_password(anonymous)) == "sign_in_again"
    anonymous.cookies.clear()
    assert (await anonymous.get("/auth/new-password")).status_code == 401
    assert (await anonymous.post("/auth/sign-in", json=ACCOUNT)).status_code == 200


async def test_a_wrong_backup_code_tells_nothing_about_the_account(
    ann, make_client, clock, anonymous, monkeypatch
):
    await set_up_app(ann, clock)
    await make_client("without@example.com")
    hashed = []
    real = codes.hash_backup_code
    monkeypatch.setattr(
        codes, "hash_backup_code", lambda *given: hashed.append(given) or real(*given)
    )
    answers = [
        await anonymous.post(
            "/auth/sign-in", json={"email": email, "password": codes.new_backup_code()}
        )
        for email in (EMAIL, "without@example.com", "nobody@example.com")
    ]
    assert len({(answer.status_code, answer.text) for answer in answers}) == 1
    assert error(answers[0]) == "bad_credentials"
    # The slow part is done for each of them, so the time it takes is the same too.
    assert len(hashed) == 3


async def test_a_password_that_looks_like_a_backup_code_is_a_password(anonymous):
    password = codes.new_backup_code()
    body = {"name": "Ann", "email": EMAIL, "password": password}
    assert (await anonymous.post("/auth/sign-up", json=body)).status_code == 201
    await anonymous.post("/auth/sign-out")
    answer = await anonymous.post("/auth/sign-in", json={"email": EMAIL, "password": password})
    assert answer.json()["email"] == EMAIL and await signed_in(anonymous)


async def test_new_backup_codes_end_the_old_ones(ann, clock, anonymous):
    assert error(await ann.post("/security/backup-codes")) == "two_step_off"
    _, old = await set_up_app(ann, clock)
    new = (await ann.post("/security/backup-codes")).json()["backup_codes"]
    assert len(new) == 10 and not set(new) & set(old)
    async with engine.connect() as db:
        stored = set(await db.scalars(select(BackupCode.code_hash)))
    assert len(stored) == 10 and not stored & {code.replace("-", "") for code in new}
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert error(await second_step(anonymous, old[0])) == "bad_code"
    assert (await second_step(anonymous, new[0])).json() == {"new_password": True}


async def test_a_reset_by_email_never_turns_two_step_login_off(ann, clock, anonymous, monkeypatch):
    links = []

    async def capture(to, link):
        links.append(link)

    monkeypatch.setattr("app.api.auth.send_reset_link", capture)
    secret, _ = await set_up_app(ann, clock)
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    await ann.post("/auth/forgot-password", json={"email": EMAIL})
    body = {"token": links[0].split("token=")[1], "password": "a new password"}
    assert (await ann.post("/auth/reset-password", json=body)).status_code == 204
    # Whoever was at the second step with the old password is sent back.
    assert error(await second_step(anonymous, clock.next_code(secret))) == "sign_in_again"
    changed = ACCOUNT | {"password": "a new password"}
    assert "second_step" in (await anonymous.post("/auth/sign-in", json=changed)).json()


# --- passkeys ---


async def test_a_passkey_signs_in_by_itself_and_as_second_step(ann, anonymous):
    laptop = Device()
    added = await add_passkey(ann, laptop)
    assert added.status_code == 201 and len(added.json()["backup_codes"]) == 10
    assert (await add_passkey(ann, Device(), "Phone")).json()["backup_codes"] is None

    assert (await use_passkey(anonymous, laptop)).json()["email"] == EMAIL
    assert await signed_in(anonymous)
    keys = (await anonymous.get("/security")).json()["passkeys"]
    assert [key["name"] for key in keys] == ["Laptop", "Phone"]
    assert keys[0]["last_used_at"] and keys[1]["last_used_at"] is None

    await anonymous.post("/auth/sign-out")
    first = await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert first.json() == {"second_step": {"passkey": True, "app": False}}
    options = (await anonymous.post("/auth/second-step/passkey-options")).json()
    assert options["userVerification"] == "required" and len(options["allowCredentials"]) == 2
    assert options["allowCredentials"][0]["transports"] == ["hybrid", "internal"]
    done = await anonymous.post("/auth/passkey", json={"credential": laptop.get(options)})
    assert done.status_code == 200 and await signed_in(anonymous)
    # The attempt is over, so its cookie opens nothing.
    assert (await anonymous.get("/auth/second-step")).status_code == 401


async def test_what_the_browser_is_asked_for(ann, anonymous):
    laptop = Device()
    await add_passkey(ann, laptop)
    options = (await ann.post("/security/passkeys/options")).json()
    assert options["rp"] == {"id": "localhost", "name": "AskMyStuff"}
    chosen = options["authenticatorSelection"]
    assert (chosen["residentKey"], chosen["userVerification"]) == ("required", "required")
    assert [key["id"] for key in options["excludeCredentials"]] == [laptop.create(options)["id"]]
    # The sign-in page learns nothing about who has a passkey.
    options = (await anonymous.post("/auth/passkey-options")).json()
    assert options["allowCredentials"] == [] and options["userVerification"] == "required"


async def test_someone_elses_passkey_is_not_a_second_step(ann, make_client, anonymous):
    bob, phone = await make_client(), Device()
    await add_passkey(ann, Device())
    await add_passkey(bob, phone)
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    answer = await use_passkey(anonymous, phone, "/auth/second-step/passkey-options")
    assert error(answer) == "bad_passkey" and not await signed_in(anonymous)
    # A passkey is known once: Ann cannot save Bob's as hers.
    assert error(await add_passkey(ann, phone)) == "known_passkey"


async def test_answers_that_prove_nothing_are_refused(ann, anonymous):
    laptop = Device()
    await add_passkey(ann, laptop)

    async def refused(credential: dict) -> bool:
        answer = await anonymous.post("/auth/passkey", json={"credential": credential})
        return error(answer) == "bad_passkey" and not await signed_in(anonymous)

    async def options() -> dict:
        return (await anonymous.post("/auth/passkey-options")).json()

    laptop.flags = PRESENT  # touched, but nobody checked who touched it
    assert await refused(laptop.get(await options()))
    laptop.flags = Device().flags
    laptop.origin = "https://ask-my-stuff.example"  # a copy of the site
    assert await refused(laptop.get(await options()))
    laptop.origin = Device().origin
    assert await refused(laptop.get(await options() | {"rpId": "ask-my-stuff.example"}))
    assert await refused(laptop.get({"rpId": "localhost", "challenge": "bWFkZSB1cA"}))
    forged = Device()
    forged.id, forged.user_handle = laptop.id, laptop.user_handle
    assert await refused(forged.get(await options()))
    assert await refused({})
    for broken in ({"response": []}, {"rawId": 7}, {"response": {"signature": "?"}}):
        assert await refused(broken)
        assert await refused(laptop.get(await options()) | broken)
    # A good answer works once.
    good = laptop.get(await options())
    assert (await anonymous.post("/auth/passkey", json={"credential": good})).status_code == 200
    await anonymous.post("/auth/sign-out")
    assert await refused(good)


async def test_a_challenge_is_good_for_one_purpose(ann, anonymous):
    laptop = Device()
    await add_passkey(ann, laptop)
    to_prove = (await ann.post("/security/proof/passkey-options")).json()
    answer = await anonymous.post("/auth/passkey", json={"credential": laptop.get(to_prove)})
    assert error(answer) == "bad_passkey"
    to_sign_in = (await anonymous.post("/auth/passkey-options")).json()
    phone = Device()
    creation = (await ann.post("/security/passkeys/options")).json()
    body = {
        "name": "Phone",
        "credential": phone.create(creation | {"challenge": to_sign_in["challenge"]}),
    }
    assert error(await ann.post("/security/passkeys", json=body)) == "bad_passkey"


async def test_a_new_passkey_must_check_the_person(ann):
    phone = Device()
    phone.flags = PRESENT
    assert error(await add_passkey(ann, phone)) == "bad_passkey"
    assert not await two_step_on(ann)


async def test_a_copied_key_is_noticed_by_its_count(ann, anonymous):
    key = Device(counts=True)
    await add_passkey(ann, key)
    assert (await use_passkey(anonymous, key)).status_code == 200
    await anonymous.post("/auth/sign-out")
    key.used = 0
    assert error(await use_passkey(anonymous, key)) == "bad_passkey"


async def test_passkeys_belong_to_one_person(ann, make_client):
    bob = await make_client()
    key_id = (await add_passkey(ann, Device())).json()["passkey"]["id"]
    path = f"/security/passkeys/{key_id}"
    assert (await bob.patch(path, json={"name": "mine"})).status_code == 404
    assert (await bob.delete(path)).status_code == 404
    assert (await bob.get("/security")).json()["passkeys"] == []
    renamed = await ann.patch(path, json={"name": " Work laptop "})
    assert renamed.json()["name"] == "Work laptop"
    assert (await ann.patch(path, json={"name": "  "})).status_code == 422


async def test_there_is_a_limit_on_passkeys(ann, monkeypatch):
    monkeypatch.setattr(service, "MAX_PASSKEYS", 1)
    await add_passkey(ann, Device())
    assert error(await add_passkey(ann, Device())) == "too_many_passkeys"


# --- Settings ---


SENSITIVE = [
    ("POST", "/security/app"),
    ("DELETE", "/security/app"),
    ("POST", "/security/passkeys/options"),
    ("DELETE", "/security/passkeys/{key}"),
    ("POST", "/security/backup-codes"),
    ("DELETE", "/security/two-step"),
]


async def test_an_old_session_alone_changes_nothing(ann, clock):
    laptop = Device()
    key = (await add_passkey(ann, laptop)).json()["passkey"]["id"]
    secret, _ = await set_up_app(ann, clock)
    await make_session_old()
    for method, path in SENSITIVE:
        answer = await ann.request(method, path.format(key=key))
        assert (answer.status_code, error(answer)) == (403, "proof_needed"), path
    assert (await ann.get("/security")).json()["backup_codes_left"] == 10

    async def prove(**proof) -> int:
        return (await ann.post("/security/proof", json=proof)).status_code

    async def allowed() -> bool:
        return (await ann.post("/security/app")).status_code == 200

    for wrong in ({}, {"password": "wrong"}, {"code": "000000"}, {"credential": {}}):
        assert await prove(**wrong) == 403
        assert not await allowed()
    for right in ("password", "code", "credential"):
        await make_session_old()
        assert not await allowed()
        options = (await ann.post("/security/proof/passkey-options")).json()
        proof = {
            "password": PASSWORD,
            "code": clock.next_code(secret),
            "credential": laptop.get(options),
        }
        assert await prove(**{right: proof[right]}) == 204
        assert await allowed(), right


async def test_nobody_proves_anything_with_an_account_of_their_own(ann, make_client):
    """Bob holds Ann's old session, and an account and a passkey of his own."""
    bob, phone = await make_client(), Device()
    await add_passkey(bob, phone)
    options = (await bob.post("/security/proof/passkey-options")).json()
    await make_session_old()
    answer = await ann.post("/security/proof", json={"credential": phone.get(options)})
    assert error(answer) == "bad_proof"
    assert error(await ann.post("/security/app")) == "proof_needed"


async def test_a_proof_is_no_second_place_to_guess_a_password(ann, anonymous):
    # A stranger who fails at the sign-in page is counted there, and does not keep Ann out here.
    for _ in range(get_settings().auth_per_minute):
        await anonymous.post("/auth/sign-in", json=ACCOUNT | {"password": "wrong"})
    blocked = await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert blocked.status_code == 429
    a_minute_later()
    assert (await ann.post("/security/proof", json={"password": PASSWORD})).status_code == 204

    # Waiting a minute between tries does not help someone who holds a stolen session.
    async def guess(client) -> int:
        a_minute_later()
        return (await client.post("/security/proof", json={"password": "wrong"})).status_code

    assert [await guess(ann) for _ in range(11)] == [403] * 10 + [429]
    # Only that session: the owner still gets in from another one.
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    assert await guess(anonymous) == 403


async def test_nobody_can_send_emails_without_end(ann, clock, monkeypatch):
    changes = []
    monkeypatch.setattr(service, "event", lambda message, **fields: changes.append(fields))
    await set_up_app(ann, clock)
    limit = service.ADDITIONS_PER_HOUR
    made = [(await ann.post("/security/backup-codes")).status_code for _ in range(limit)]
    assert made == [200] * (limit - 1) + [429]
    # Removing still works, or a thief could use the limit up to keep his method. It says so once.
    changes.clear()
    for path in ("/security/app", "/security/app", "/security/two-step"):
        assert (await ann.delete(path)).status_code == 204
    assert changes == [{"change": "app_removed"}] and not await two_step_on(ann)


async def test_removing_the_last_method_turns_it_off(ann, clock, anonymous):
    key = (await add_passkey(ann, Device())).json()
    await set_up_app(ann, clock)
    assert (await ann.delete("/security/app")).status_code == 204
    assert await two_step_on(ann) and await count(BackupCode) == 10
    assert (await ann.delete(f"/security/passkeys/{key['passkey']['id']}")).status_code == 204
    assert not await two_step_on(ann) and await count(BackupCode) == 0
    # The old backup codes open nothing, and the password is enough again.
    spent = ACCOUNT | {"password": key["backup_codes"][0]}
    assert (await anonymous.post("/auth/sign-in", json=spent)).status_code == 401
    assert (await anonymous.post("/auth/sign-in", json=ACCOUNT)).json()["email"] == EMAIL


async def test_turning_it_off_and_deleting_the_account_leave_nothing(ann, clock):
    tables = (AuthenticatorApp, Passkey, BackupCode, AuthChallenge, PasswordReset, AuthSession)
    await add_passkey(ann, Device())
    await set_up_app(ann, clock)
    assert (await ann.delete("/security/two-step")).status_code == 204
    assert not await two_step_on(ann)
    assert [await count(table) for table in tables] == [0, 0, 0, 0, 0, 1]
    await add_passkey(ann, Device())
    await set_up_app(ann, clock)
    await ann.post("/security/passkeys/options")
    gone = await ann.request("DELETE", "/account", json={"password": PASSWORD})
    assert gone.status_code == 204
    assert [await count(table) for table in (*tables, User)] == [0] * 7


async def test_two_first_methods_at_once_make_one_set_of_codes(ann, clock):
    phone, laptop = Device(), Device()
    options = [(await ann.post("/security/passkeys/options")).json() for _ in range(2)]
    bodies = [
        {"name": "Key", "credential": device.create(given)}
        for device, given in zip((phone, laptop), options, strict=True)
    ]
    answers = await asyncio.gather(*(ann.post("/security/passkeys", json=body) for body in bodies))
    assert [bool(answer.json()["backup_codes"]) for answer in answers].count(True) == 1
    assert await count(BackupCode) == 10


async def test_changes_are_reported_without_saying_whose(ann, clock, monkeypatch):
    noted = []
    monkeypatch.setattr(service, "event", lambda message, **fields: noted.append(fields))
    await set_up_app(ann, clock)
    await ann.post("/security/backup-codes")
    await ann.delete("/security/app")
    assert noted == [
        {"change": "app_added"},
        {"change": "backup_codes_made"},
        {"change": "app_removed"},
    ]


async def test_other_sites_cannot_finish_a_step(ann, clock, anonymous):
    secret, _ = await set_up_app(ann, clock)
    await anonymous.post("/auth/sign-in", json=ACCOUNT)
    evil = {"Origin": "https://evil.example"}
    for path in ("/auth/second-step", "/auth/passkey", "/auth/new-password"):
        assert error(await anonymous.post(path, json={}, headers=evil)) == "bad_origin"
    body = {"code": clock.next_code(secret)}
    ours = {"Origin": "http://localhost:3000"}
    done = await anonymous.post("/auth/second-step", json=body, headers=ours)
    assert done.status_code == 200


async def test_every_table_has_row_level_security():
    open_tables = text(
        "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace "
        "AND relkind = 'r' AND NOT relrowsecurity AND relname <> 'alembic_version'"
    )
    async with engine.connect() as db:
        assert list(await db.scalars(open_tables)) == []


async def test_every_change_sends_an_email_that_holds_nothing_up(ann, clock, monkeypatch):
    sent, answer = [], asyncio.Event()

    async def slow_server(to, title, text, link):
        await answer.wait()
        sent.append((to, title))
        return True

    monkeypatch.setattr(service, "send_security_notice", slow_server)
    _, backup = await set_up_app(ann, clock)  # done, although no email has gone out yet
    await ann.post("/auth/sign-out")
    await ann.post("/auth/sign-in", json=ACCOUNT)
    assert (await second_step(ann, backup[0])).status_code == 200
    assert sent == []
    answer.set()
    await service.notices_sent()
    assert {to for to, _ in sent} == {EMAIL}
    assert "A backup code was used" in {title for _, title in sent}
    assert set(service.NOTICES) == set(service.Change.__args__)
