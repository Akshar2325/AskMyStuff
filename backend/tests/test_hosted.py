"""The requests to Custom Domain API, and answers that are not what was expected."""

import httpx
import pytest

from app.core.config import get_settings
from app.domains import hosted, try_hosted
from tests.fake_hosted import CHALLENGE, OURS, FakeHosted

CHAT = "chat.acme.com"


@pytest.fixture
def transport(monkeypatch):
    monkeypatch.setattr(get_settings(), "custom_domain_api_key", "token")
    fake, real = FakeHosted(), httpx.AsyncClient

    class Web:
        def __getattr__(self, name):
            return getattr(httpx, name)

        @staticmethod
        def AsyncClient(**options):
            return real(transport=httpx.MockTransport(fake.handle), **options)

    monkeypatch.setattr(hosted, "httpx", Web())
    return fake


async def test_adding_reading_finding_and_removing(transport):
    attached = await hosted.add(CHAT)
    assert not attached.active and attached.name == CHAT
    assert attached.records == [
        {"type": "TXT", "name": f"{CHALLENGE}.{CHAT}", "value": "custom-domain-verify=1"},
        {"type": "CNAME", "name": CHAT, "value": OURS},
    ]
    transport.works(CHAT)
    assert (await hosted.get(attached.id, CHAT)).active
    assert (await hosted.find(CHAT)).id == attached.id
    assert await hosted.find("other.acme.com") is None
    await hosted.remove(attached.id)
    assert await hosted.get(attached.id, CHAT) is None
    await hosted.remove(attached.id)
    assert transport.attached == {}


@pytest.mark.parametrize("status", [0, 401, 402, 403, 429, 500, 503])
async def test_provider_down(transport, status):
    transport.down = status
    with pytest.raises(hosted.ProviderDown):
        await hosted.add(CHAT)
    await hosted.hurry("id-1")  # never an error


async def test_a_name_that_someone_else_has(transport):
    transport.refuses.add(CHAT)
    with pytest.raises(hosted.ProviderRefused):
        await hosted.add(CHAT)


async def test_a_full_account_says_nothing_about_the_name(transport):
    transport.down, transport.code = 409, "domain_limit_reached"
    with pytest.raises(hosted.ProviderDown) as full:
        await hosted.add(CHAT)
    assert not full.value.made


async def test_the_trial_run_leaves_nothing_behind(transport, capsys):
    assert await try_hosted.run(CHAT)
    assert transport.attached == {} and "token" not in capsys.readouterr().out
    transport.refuses.add(CHAT)
    assert not await try_hosted.run(CHAT)


async def test_another_domain_in_the_answer_is_no_answer(transport):
    attached = await hosted.add(CHAT)
    with pytest.raises(hosted.ProviderDown):
        await hosted.get(attached.id, "unrelated.example.com")


ROUTE = {"type": "CNAME", "name": CHAT, "value": OURS}
PROOF = {"type": "TXT", "name": f"{CHALLENGE}.{CHAT}", "value": "x"}


@pytest.mark.parametrize(
    "records",
    [
        None,
        [],
        [ROUTE],  # nothing would prove whose the name is
        [PROOF],
        [ROUTE, PROOF | {"value": ""}],
        [ROUTE, PROOF, "text"],
        [ROUTE, PROOF, {"type": "MX", "name": CHAT, "value": "x"}],
    ],
)
def test_records_that_are_not_complete_are_no_answer(records):
    with pytest.raises(hosted.ProviderDown):
        hosted._attached({"id": "1", "hostname": CHAT, "dns_records": records}, CHAT)
    fine = {"id": "1", "hostname": CHAT, "status": "ready", "dns_records": [ROUTE, PROOF]}
    assert hosted._attached(fine, CHAT).active


def test_it_is_off_without_a_key(monkeypatch):
    monkeypatch.setattr(get_settings(), "custom_domain_api_key", "")
    assert not get_settings().own_domains
