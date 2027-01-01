"""Tests for the provisional provider contract, independent of PostgreSQL."""

import httpx
import pytest

from app.core.config import get_settings
from app.domains import cnames
from tests.fake_cnames import FakeCnames


@pytest.fixture
def transport(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "cnames_api_key", "token")
    monkeypatch.setattr(settings, "cnames_origin_id", "org_1")
    fake, real = FakeCnames(), httpx.AsyncClient

    class Web:
        def __getattr__(self, name):
            return getattr(httpx, name)

        @staticmethod
        def AsyncClient(**options):
            return real(transport=httpx.MockTransport(fake.handle), **options)

    monkeypatch.setattr(cnames, "httpx", Web())
    return fake


async def test_registration_status_and_idempotent_removal(transport):
    name = "chat.acme.com"
    attached = await cnames.add(name)
    assert not attached.active
    assert attached.name == name
    assert attached.records[0]["type"] == "CNAME"
    transport.works(name)
    assert (await cnames.get(attached.id, name)).active
    await cnames.remove(attached.id)
    assert await cnames.get(attached.id, name) is None
    await cnames.remove(attached.id)
    assert transport.attached == {}


@pytest.mark.parametrize("status", [0, 401, 402, 403, 429, 500, 503])
async def test_provider_down(transport, status):
    transport.down = status
    with pytest.raises(cnames.ProviderDown):
        await cnames.add("chat.acme.com")


async def test_conflict(transport):
    name = "chat.acme.com"
    transport.refuses.add(name)
    with pytest.raises(cnames.ProviderRefused):
        await cnames.add(name)


async def test_wrong_hostname_rejected(transport):
    attached = await cnames.add("chat.acme.com")
    with pytest.raises(cnames.ProviderDown):
        await cnames.get(attached.id, "unrelated.example.com")


@pytest.mark.parametrize("data", [{}, None, [], {"success": True, "data": {}}])
def test_unexpected_response_is_not_active(data):
    response = httpx.Response(200, json=data)
    with pytest.raises(cnames.ProviderDown):
        cnames._attached(cnames._data(response), "chat.acme.com")


def test_provider_disabled_by_default(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "cnames_enabled", False)
    monkeypatch.setattr(settings, "cnames_api_key", "token")
    monkeypatch.setattr(settings, "cnames_origin_id", "org_1")
    assert not settings.own_domains
