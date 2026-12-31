"""Fetch one public web page and turn it into a file.

The address comes from a user, so it could point at this server or its private network. Only public
IPv4 addresses are allowed, the connection goes to the very address that was checked, and every
redirect is checked again.
"""

import asyncio
import ipaddress
import json
import re
import socket
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

from app.core.config import get_settings
from app.core.errors import AppError, Values

TIMEOUT = 25
JSON_TIMEOUT = 5
MAX_REDIRECTS = 4
MIN_TEXT = 200
PORTS = {"http": 80, "https": 443}
TYPES = {"application/pdf": ".pdf", "text/plain": ".txt", "text/markdown": ".md"}
HTML = ("text/html", "application/xhtml+xml")


@dataclass
class WebFile:
    name: str
    data: bytes


def _refuse(code: str, message: str, values: Values | None = None) -> AppError:
    return AppError(422, code, message, values=values)


async def _resolve(host: str, port: int) -> str:
    """One public address of this host. A host with any private address is refused."""
    try:
        found = await asyncio.get_running_loop().getaddrinfo(
            host, port, family=socket.AF_INET, type=socket.SOCK_STREAM
        )
    except OSError:
        raise _refuse(
            "web_no_site", "There is no website at this address. Check it for typos."
        ) from None
    addresses = [ipaddress.ip_address(entry[4][0]) for entry in found]
    if not addresses or any(not a.is_global or a.is_multicast for a in addresses):
        raise _refuse("web_not_public", "Only public web pages can be added.")
    return str(addresses[0])


def _client() -> httpx.AsyncClient:
    # No proxy from the environment: it would connect by name and undo the address check.
    return httpx.AsyncClient(timeout=15, trust_env=False, follow_redirects=False)


async def fetch(url: str) -> WebFile:
    try:
        async with asyncio.timeout(TIMEOUT), _client() as client:
            for _ in range(MAX_REDIRECTS + 1):
                result = await _get(client, url)
                if isinstance(result, WebFile):
                    return result
                url = result
    except (TimeoutError, httpx.HTTPError):
        raise _refuse("web_no_answer", "This website did not answer. Try again later.") from None
    raise _refuse("web_moves", "This address keeps sending visitors somewhere else.")


async def fetch_json(url: str, max_bytes: int = 50_000) -> dict:
    """A small public JSON document, with the same checks. It may not move somewhere else."""
    refused = _refuse("web_no_answer", "This website did not answer. Try again later.")
    try:
        async with asyncio.timeout(JSON_TIMEOUT), _client() as client:
            host, target = await _checked(url)
            headers = {"Host": host, "User-Agent": "AskMyStuff", "Accept": "application/json"}
            async with client.stream(
                "GET", target, headers=headers, extensions={"sni_hostname": host}
            ) as response:
                if response.status_code != 200:
                    raise refused
                data = bytearray()
                async for part in response.aiter_bytes():
                    data += part
                    if len(data) > max_bytes:
                        raise refused
        found = json.loads(data)
    except (TimeoutError, httpx.HTTPError, ValueError, RecursionError):
        raise refused from None
    if not isinstance(found, dict):
        raise refused
    return found


async def _checked(url: str) -> tuple[str, httpx.URL]:
    """The host, and the address to connect to instead of it: one that was just checked."""
    try:
        parts = urlsplit(url)
        host, port = parts.hostname, parts.port or PORTS.get(parts.scheme)
    except ValueError:
        raise _refuse("web_not_address", "This is not a web address.") from None
    if parts.scheme not in PORTS or not host:
        raise _refuse("web_no_scheme", "Use an address that starts with https:// or http://.")
    if parts.username or parts.password or port != PORTS[parts.scheme]:
        raise _refuse("web_not_public", "Only public web pages can be added.")
    host = host.encode("idna").decode() if not host.isascii() else host
    address = await _resolve(host, port)
    target = httpx.URL(
        scheme=parts.scheme,
        host=address,
        port=port,
        raw_path=httpx.URL(url).raw_path,
    )
    return host, target


async def _get(client: httpx.AsyncClient, url: str) -> WebFile | str:
    """The page as a file, or the next address when it moved."""
    host, target = await _checked(url)
    headers = {
        "Host": host,
        "User-Agent": "AskMyStuff",
        "Accept": "text/html, application/pdf, text/plain, text/markdown",
    }
    # The certificate is still checked against the name of the site, not the address.
    async with client.stream(
        "GET", target, headers=headers, extensions={"sni_hostname": host}
    ) as response:
        if response.is_redirect:
            return urljoin(url, response.headers.get("location", ""))
        if response.status_code in (401, 403):
            raise _refuse("web_sign_in", "This page does not let visitors in without signing in.")
        if response.status_code != 200:
            status = response.status_code
            message = f"The website answered with error {status}."
            raise _refuse("web_status", message, {"status": status})
        data = bytearray()
        async for part in response.aiter_bytes():
            data += part
            if len(data) > get_settings().max_file_bytes:
                raise AppError(413, "web_too_large", "This page is over the size limit for a file.")
        kind = response.headers.get("content-type", "").split(";")[0].strip().lower()
        charset = response.charset_encoding
    # A large page takes a while to read, and other people are waiting for their answers.
    return await asyncio.to_thread(_to_file, url, kind, bytes(data), charset)


def _to_file(url: str, kind: str, data: bytes, charset: str | None) -> WebFile:
    path = urlsplit(url).path.rstrip("/").rsplit("/", 1)[-1]
    if kind in TYPES:
        stem = path.rsplit(".", 1)[0] or urlsplit(url).hostname or "page"
        if kind != "application/pdf":
            data = _decode(data, charset).encode()
        return WebFile(_clean(stem) + TYPES[kind], data)
    if kind not in HTML:
        raise _refuse(
            "web_type", "Only web pages, PDF, TXT and MD files can be added from an address."
        )
    title, text = to_markdown(_decode(data, charset))
    if len(text) < MIN_TEXT:
        raise _refuse(
            "web_no_text",
            "This page has almost no text to read. Save it as a PDF in your browser and upload it.",
        )
    title = title or path or urlsplit(url).hostname or "Web page"
    return WebFile(_clean(title) + ".md", f"# {title}\n\nSource: {url}\n\n{text}\n".encode())


def _decode(data: bytes, charset: str | None) -> str:
    if not charset and (
        match := re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", data[:4096], re.I)
    ):
        charset = match[1].decode()
    try:
        return data.decode(charset or "utf-8", errors="replace").replace("\x00", "")
    except LookupError:
        return data.decode("utf-8", errors="replace").replace("\x00", "")


def read_html(data: bytes) -> str:
    """An uploaded web page as Markdown. What it links to is never loaded."""
    title, text = to_markdown(_decode(data, None))
    return f"# {title}\n\n{text}" if title else text


def _clean(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|\s]+', " ", name).strip(" .")[:80] or "Web page"


class _Reader(HTMLParser):
    SKIP = frozenset(
        {
            "script",
            "style",
            "noscript",
            "template",
            "svg",
            "nav",
            "footer",
            "aside",
            "button",
            "select",
            "iframe",
        }
    )
    BREAK = frozenset(
        {
            "p",
            "div",
            "section",
            "article",
            "main",
            "header",
            "ul",
            "ol",
            "table",
            "tr",
            "blockquote",
            "pre",
            "figure",
            "dl",
            "dt",
            "dd",
            "br",
            "hr",
        }
    )

    def __init__(self) -> None:
        super().__init__()
        self.title = ""
        self.blocks: list[tuple[bool, str]] = []  # (inside the main part, text)
        self.words: list[str] = []
        self.prefix = ""
        self.skipping: str | None = None
        self.depth = 0
        self.main = 0
        self.in_title = False

    def flush(self) -> None:
        text = " ".join("".join(self.words).split()).strip(" |")
        if text:
            self.blocks.append((self.main > 0, self.prefix + text))
        self.words, self.prefix = [], ""

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if self.skipping:
            self.depth += tag == self.skipping
        elif tag in self.SKIP:
            self.skipping, self.depth = tag, 1
        elif tag == "title":
            self.in_title = True
        elif re.fullmatch("h[1-6]", tag):
            self.flush()
            self.prefix = "#" * int(tag[1]) + " "
        elif tag == "li":
            self.flush()
            self.prefix = "- "
        elif tag in ("td", "th"):
            self.words.append(" | ")
        elif tag in self.BREAK:
            # A paragraph inside a list item belongs to that item.
            if "".join(self.words).strip():
                self.flush()
            self.main += tag in ("main", "article")

    def handle_endtag(self, tag: str) -> None:
        if self.skipping:
            self.depth -= tag == self.skipping
            if self.depth == 0:
                self.skipping = None
        elif tag == "title":
            self.in_title = False
        elif tag == "li" or re.fullmatch("h[1-6]", tag) or tag in self.BREAK:
            self.flush()
            self.main = max(0, self.main - (tag in ("main", "article")))

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title += data
        elif not self.skipping:
            self.words.append(data)


def to_markdown(html: str) -> tuple[str, str]:
    """The title and the readable text, without menus. Nothing from the page is ever run."""
    reader = _Reader()
    reader.feed(html)
    reader.close()
    reader.flush()
    main = "\n\n".join(text for inside, text in reader.blocks if inside)
    everything = "\n\n".join(text for _, text in reader.blocks)
    return " ".join(reader.title.split()), main if len(main) >= MIN_TEXT else everything
