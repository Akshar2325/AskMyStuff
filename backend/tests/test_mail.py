"""The emails themselves, and handing them to a mail server. A stand-in replaces the server."""

import asyncio
import logging
import re
import smtplib
import threading
import time
from unittest.mock import MagicMock, call

import pytest
from PIL import Image

from app.core import mail
from app.core.config import BACKEND_DIR, get_settings
from app.core.logging import JsonFormatter

PICTURES = BACKEND_DIR.parent / "frontend" / "public" / "email"
SITE = "https://askmystuff.example.org"
NOT_ME = f"{SITE}/not-me?token=example&source=email"
RESET = f"{SITE}/reset-password?token=example&source=email"
VERIFY = f"{SITE}/verify-email?token=example&source=email"
ADDRESS = "reader@example.org"

EMAILS = {
    "verification": lambda: mail.send_verification(ADDRESS, "048213", VERIFY),
    "reset": lambda: mail.send_reset_link(ADDRESS, RESET),
    "notice": lambda: mail.send_security_notice(
        ADDRESS, "Something changed", "It was <b>this</b>.", NOT_ME
    ),
    "address code": lambda: mail.send_address_code(ADDRESS, "048213"),
}


@pytest.fixture
def smtp(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.org")
    monkeypatch.setattr(settings, "smtp_user", "smtp-login")
    monkeypatch.setattr(settings, "smtp_password", "example-password")
    monkeypatch.setattr(settings, "smtp_from", "no-reply@example.org")
    monkeypatch.setattr(settings, "web_url", SITE)
    smtp = MagicMock()
    monkeypatch.setattr("app.core.mail.smtplib.SMTP", smtp)
    return smtp


@pytest.fixture
def log(monkeypatch):
    """Everything logged, with its fields."""
    lines = []
    handler = logging.Handler()
    handler.emit = lambda record: lines.append(JsonFormatter().format(record))
    mail.log.addHandler(handler)
    yield lines
    mail.log.removeHandler(handler)


def sent(smtp):
    message = smtp.return_value.__enter__.return_value.send_message.call_args.args[0]
    plain = message.get_body(preferencelist=("plain",)).get_content()
    return message, message.get_body(preferencelist=("html",)).get_content(), plain


async def test_an_email_goes_to_the_mail_server(smtp):
    assert await mail.send_reset_link(ADDRESS, RESET) is True
    settings = get_settings()
    smtp.assert_called_once_with(settings.smtp_host, settings.smtp_port, timeout=10)
    server = smtp.return_value.__enter__.return_value
    assert server.method_calls[:2] == [
        call.starttls(),
        call.login(settings.smtp_user, settings.smtp_password),
    ]
    message, html, text = sent(smtp)
    # Without a name, an inbox shows only "no-reply".
    assert message["To"] == ADDRESS and message["From"] == f"AskMyStuff <{settings.smtp_from}>"
    assert RESET in text and f'href="{RESET.replace("&", "&amp;")}"' in html
    for body in (text, html):
        assert "one hour" in body and "ignore this email" in body


async def test_the_verification_email_has_the_code_and_the_button(smtp):
    assert await mail.send_verification(ADDRESS, "048213", VERIFY) is True
    message, html, text = sent(smtp)
    # The subject also shows the code in a notification.
    assert message["Subject"] == "048213 is your AskMyStuff code"
    # In one piece, so that it can be copied.
    assert ">048213<" in html and "\n048213\n" in text
    assert VERIFY in text and f'href="{VERIFY.replace("&", "&amp;")}"' in html
    for body in (text, html):
        assert "15 minutes" in body and "ignore this email" in body
        # The button works nowhere else. A stranger may have made the account with this address.
        assert "in the browser where you signed up" in body
        assert "cannot use it without this code" in body


@pytest.mark.parametrize("name", EMAILS)
async def test_every_email_works_everywhere(smtp, name):
    await EMAILS[name]()
    message, html, text = sent(smtp)
    assert len(html.encode()) < 30_000  # Gmail cuts off an email at 102 KB
    # The margin once, not on the table and again on its cell, or a phone has no room for the words.
    assert html.count('class="page"') == 1 and "background-color:#ffffff" not in html
    assert "$" not in html and "<" not in text.replace("<b>", "").replace("</b>", "")
    for body in (text, html):
        assert "Akshar Bhesaniya" in body and "https://github.com/Akshar2325" in body
        assert "https://www.aksharbhesaniya.com/" in body and f"{SITE}/privacy" in body
    # Gmail lists pictures inside an email as attachments called "noname", so they are links. Everyone
    # gets the same ones, so that they do not tell who has read it.
    assert [part.get_content_type() for part in message.walk()] == [
        "multipart/alternative",
        "text/plain",
        "text/html",
    ]
    assert len(re.findall(r"<img [^>]*alt=", html)) == html.count("<img ") == 2
    links = re.findall(r'src="([^"]*)"', html)
    assert links[0] == f"{SITE}/email/mark.png" and "<link" not in html
    for link in links:
        assert (PICTURES / link.removeprefix(f"{SITE}/email/")).is_file()
    picture = PICTURES / links[1].removeprefix(f"{SITE}/email/")
    with Image.open(picture) as image:
        assert image.is_animated and image.info["loop"] == 0
        # Outlook shows only the first frame, so it is the finished picture, and it stays longest.
        assert image.info["duration"] >= 2000
    assert picture.stat().st_size < 200_000


async def test_a_code_for_someone_who_is_signed_in_has_no_button(smtp):
    await EMAILS["address code"]()
    message, html, text = sent(smtp)
    assert message["Subject"] == "048213 is your AskMyStuff code" and ">048213<" in html
    # One press by someone else would prove an address that is not theirs.
    assert "verify-email" not in html + text and 'class="button"' not in html


async def test_words_are_escaped_and_the_button_takes_the_change_back(smtp):
    await EMAILS["notice"]()
    message, html, text = sent(smtp)
    assert NOT_ME in text and f'href="{NOT_ME.replace("&", "&amp;")}"' in html
    for body in (text, html):
        assert "This wasn’t me" in body and "3 days" in body and "use the oldest" in body
    assert message["Subject"] == "Something changed"
    assert "It was &lt;b&gt;this&lt;/b&gt;." in html and "It was <b>this</b>." in text


@pytest.mark.parametrize(
    "problem",
    [
        TimeoutError("timed out"),
        ConnectionRefusedError(111, "refused"),
        smtplib.SMTPAuthenticationError(535, b"smtp-login is not allowed"),
        smtplib.SMTPRecipientsRefused({ADDRESS: (550, b"no such user")}),
        UnicodeEncodeError("ascii", ADDRESS, 0, 1, "not ascii"),
    ],
    ids=lambda problem: type(problem).__name__,
)
async def test_a_mail_server_that_fails_is_reported_without_private_words(smtp, log, problem):
    smtp.return_value.__enter__.return_value.send_message.side_effect = problem
    assert await mail.send_verification(ADDRESS, "048213", VERIFY) is False
    assert len(log) == 1 and "email not sent" in log[0] and type(problem).__name__ in log[0]
    for private in (ADDRESS, "048213", "token=", "smtp-login", "example-password"):
        assert private not in log[0]


async def test_a_server_that_is_rude_at_the_goodbye_has_the_email(smtp):
    smtp.return_value.__exit__.side_effect = smtplib.SMTPResponseException(500, b"no")
    assert await mail.send_reset_link(ADDRESS, RESET) is True


async def test_without_a_mail_server_only_the_reset_link_is_logged(monkeypatch, log):
    monkeypatch.setattr(get_settings(), "smtp_host", "")
    assert await mail.send_verification(ADDRESS, "048213", VERIFY) is False
    assert await mail.send_security_notice(ADDRESS, "Title", "Text", NOT_ME) is False
    assert log == []
    assert await mail.send_reset_link(ADDRESS, RESET) is False
    assert len(log) == 1 and RESET in log[0]


async def test_a_mail_server_that_hangs_holds_up_nothing_else(smtp, monkeypatch):
    monkeypatch.setattr(mail, "PATIENCE", 0.3)
    over, threads = threading.Event(), set()

    def hang(_):
        threads.add(threading.current_thread().name)
        over.wait(5)

    server = smtp.return_value.__enter__.return_value
    server.send_message.side_effect = hang
    try:
        begun = time.monotonic()
        # More than there are threads for codes. The rest gives up as well, but for another reason.
        waiting = [asyncio.create_task(EMAILS["verification"]()) for _ in range(6)]
        await asyncio.sleep(0.1)
        other = time.monotonic()
        assert await asyncio.to_thread(lambda: "a file was read") and time.monotonic() - other < 0.1
        ends = await asyncio.gather(*waiting, return_exceptions=True)
        assert ends[:2] == [False] * 2 and [type(end) for end in ends[2:]] == [mail.MailBusy] * 4
        assert time.monotonic() - begun < 1
        assert len(threads) == 2 and all(name.startswith("mail-code") for name in threads)
    finally:
        over.set()
    # What was still waiting is not sent later, and the next email goes out again.
    server.send_message.side_effect = None
    assert await EMAILS["verification"]() is True
    assert server.send_message.call_count == 3


async def test_a_sender_with_a_name_keeps_it(smtp, monkeypatch):
    monkeypatch.setattr(get_settings(), "smtp_from", "Files <no-reply@example.org>")
    await mail.send_reset_link(ADDRESS, RESET)
    assert sent(smtp)[0]["From"] == "Files <no-reply@example.org>"
