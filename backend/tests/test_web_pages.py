"""Adding a public web page, and everything an address must not be able to do."""

import socket

import httpx
import pytest

from app.ingestion import web

PAGE = f"""<!doctype html><html><head><title>Bike &amp; shed rules</title><style>p{{}}</style></head>
<body><nav><a href="/">Home</a></nav><main><h1>Shed</h1><p>The shed opens at <b>7 am</b>.</p>
<ul><li><p>Lock it</p></li></ul><script>alert("no")</script>
<table><tr><th>Day</th><td>Monday</td></tr></table><p>{"Bikes stay dry. " * 20}</p></main>
<footer>Imprint</footer></body></html>"""


@pytest.fixture
def site(monkeypatch):
    """Plays the internet: names have addresses, and requests go to the handler of the test."""
    names = {"example.org": "93.184.215.14", "inside.example": "10.0.0.5"}
    seen: list[httpx.Request] = []

    def install(handler):
        def answer(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return handler(request)

        monkeypatch.setattr(
            web, "_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(answer))
        )
        return seen

    import asyncio

    loop_type = type(asyncio.get_event_loop_policy().new_event_loop())
    real = loop_type.getaddrinfo

    async def lookup(self, host, port, **options):
        if host in names:
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (names[host], port))]
        return await real(self, host, port, **options)

    monkeypatch.setattr(loop_type, "getaddrinfo", lookup)
    return install


def html(_: httpx.Request) -> httpx.Response:
    return httpx.Response(200, html=PAGE)


async def test_a_page_becomes_a_file_that_answers(client, site):
    seen = site(html)
    added = await client.post("/documents/from-url", json={"url": "https://example.org/shed?a=1"})
    assert added.status_code == 202, added.text
    assert added.json()["name"] == "Bike & shed rules.md"
    # Connects to the address that was checked, and still says which site it wants.
    assert seen[0].url.host == "93.184.215.14" and seen[0].headers["host"] == "example.org"
    assert seen[0].url.raw_path == b"/shed?a=1"
    assert seen[0].extensions["sni_hostname"] == "example.org"

    text = (await client.get(f"/documents/{added.json()['id']}/file")).text
    assert text.startswith("# Bike & shed rules\n\nSource: https://example.org/shed?a=1")
    assert "# Shed\n\nThe shed opens at 7 am." in text and "- Lock it" in text
    assert "Day | Monday" in text
    assert not any(word in text for word in ("alert", "Home", "Imprint", "p{"))
    again = await client.post("/documents/from-url", json={"url": "https://example.org/shed?a=1"})
    assert again.status_code == 409


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://localhost/",
        "http://2130706433/",
        "http://169.254.169.254/latest/meta-data/",
        "http://192.168.1.1/",
        "http://100.64.0.1/",
        "http://224.0.0.1/",
        "http://[::1]/",
        "http://inside.example/",
        "https://example.org:8000/",
        "https://user:pass@example.org/",
        "file:///etc/passwd",
        "ftp://example.org/",
        "https://[broken/",
        "not an address",
    ],
)
async def test_private_and_odd_addresses_are_never_asked(client, site, url):
    seen = site(html)
    answer = await client.post("/documents/from-url", json={"url": url})
    assert answer.status_code == 422, answer.text
    assert seen == []


async def test_a_redirect_cannot_lead_inside(client, site):
    seen = site(lambda _: httpx.Response(302, headers={"location": "http://inside.example/admin"}))
    answer = await client.post("/documents/from-url", json={"url": "https://example.org/"})
    assert answer.status_code == 422 and len(seen) == 1
    endless = site(lambda _: httpx.Response(302, headers={"location": "/again"}))
    answer = await client.post("/documents/from-url", json={"url": "https://example.org/"})
    assert answer.status_code == 422 and len(endless) == 1 + web.MAX_REDIRECTS + 1


async def test_pages_that_cannot_be_used_say_why(client, site, monkeypatch):
    async def add() -> dict:
        answer = await client.post("/documents/from-url", json={"url": "https://example.org/x"})
        assert answer.status_code >= 400
        error = answer.json()["error"]
        return f"{error['code']} {error.get('values')} {error['message']}"

    site(lambda _: httpx.Response(200, html="<div id=root></div>"))
    assert "web_no_text" in await add()
    site(lambda _: httpx.Response(404))
    assert "web_status {'status': 404}" in await add()
    site(lambda _: httpx.Response(200, content=b"x", headers={"content-type": "image/png"}))
    assert "web_type" in await add()
    monkeypatch.setattr(web.get_settings(), "max_file_mb", 0)
    site(html)
    assert "web_too_large" in await add()
