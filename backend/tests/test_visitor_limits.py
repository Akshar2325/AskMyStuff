"""Limits per visitor hold when someone invents addresses, and reset emails are limited too."""

import pytest

from app.api.shares import VISITS_PER_MINUTE
from app.core import ratelimit
from app.core.config import get_settings
from tests.test_email_check import visitor

LIMIT = 4  # small, because checking a password takes time

PLACES = {
    "sign-in": ("/auth/sign-in", {"email": "a{}@example.com", "password": "wrong"}, LIMIT),
    "forgot": ("/auth/forgot-password", {"email": "a@example.com"}, LIMIT),
    "second step": ("/auth/second-step", {"code": "123456"}, LIMIT),
    "passkey": ("/auth/passkey-options", None, 3 * LIMIT),
    "share": ("/shares/none", None, VISITS_PER_MINUTE),
}


@pytest.fixture(autouse=True)
def small_limit(monkeypatch):
    monkeypatch.setattr(get_settings(), "auth_per_minute", LIMIT)


async def knock(name: str, number: int, ip: str, **headers) -> bool:
    """Once at this door. False if it was too often."""
    path, body, _ = PLACES[name]
    if body and "email" in body:
        body = body | {"email": body["email"].format(number)}
    method = "GET" if name == "share" else "POST"
    async with visitor(ip, **headers) as client:
        return (await client.request(method, path, json=body)).status_code != 429


@pytest.mark.parametrize("name", PLACES)
async def test_an_invented_address_does_not_get_around_a_limit(name):
    limit = PLACES[name][2]
    cloudflare = {"CF-Connecting-IP": "203.0.113.7"}
    # Each request claims to come from somewhere else. Cloudflare still sees one place.
    passed = [
        await knock(name, i, f"10.{i // 250}.0.{i % 250}", **cloudflare)
        for i in range(10 * limit + 5)
    ]
    assert passed == [True] * 10 * limit + [False] * 5
    # Someone who comes through another place is not held up.
    assert await knock(name, 0, "10.9.9.9", **{"CF-Connecting-IP": "203.0.113.8"})


@pytest.mark.parametrize("cloudflare", [{}, {"CF-Connecting-IP": "203.0.113.7"}], ids=["no", "yes"])
async def test_one_visitor_has_the_same_limit_as_before(cloudflare):
    passed = [await knock("forgot", i, "10.0.0.1", **cloudflare) for i in range(LIMIT + 3)]
    assert passed == [True] * LIMIT + [False] * 3
    # Visitors who share an address of the website's host do not share a limit.
    assert await knock("forgot", 0, "10.0.0.2", **cloudflare)


async def test_one_account_gets_five_reset_emails_an_hour(make_client, monkeypatch):
    sent = []

    async def take(to, link):
        sent.append(to)

    monkeypatch.setattr("app.api.auth.send_reset_link", take)
    await make_client("ann@example.com")
    await make_client("bob@example.com")
    answers = []
    for i in range(12):
        async with visitor(f"10.0.0.{i}") as client:
            answers.append(
                await client.post("/auth/forgot-password", json={"email": "Ann@example.com"})
            )
    assert sent == ["ann@example.com"] * 5
    # Nobody can tell that it was too often, or that there is an account at all.
    async with visitor("10.0.1.1") as client:
        body = {"email": "nobody@example.com"}
        unknown = await client.post("/auth/forgot-password", json=body)
        assert {(a.status_code, a.text) for a in answers} == {(202, unknown.text)}
        await client.post("/auth/forgot-password", json={"email": "bob@example.com"})
    assert sent[5:] == ["bob@example.com"]


async def test_a_refused_request_counts_for_nothing():
    """Someone with ever new invented addresses would otherwise fill the memory with them."""
    cloudflare = {"CF-Connecting-IP": "203.0.113.7"}
    for i in range(10 * LIMIT):
        assert await knock("forgot", i, f"10.0.1.{i}", **cloudflare)
    known = set(ratelimit._hits)
    for i in range(30):
        assert not await knock("forgot", i, f"10.0.2.{i}", **cloudflare)
    assert set(ratelimit._hits) == known
    # Nor does one visitor who asks too often use up the share of the others behind Cloudflare.
    ratelimit.reset()
    for i in range(LIMIT + 20):
        await knock("forgot", i, "10.0.3.1", **cloudflare)
    assert len(ratelimit._hits["auth-via:203.0.113.7"]) == LIMIT
