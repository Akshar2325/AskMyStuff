"""The emails AskMyStuff sends, over SMTP. How they look is in mail_layout.py."""

import asyncio
import smtplib
from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from email.utils import formataddr, parseaddr

from app.core.config import get_settings
from app.core.logging import log
from app.core.mail_layout import CODE, NOTICE, PASSWORD, button, code, compose, note, say

# Seconds. A page waits for a code, so its email may stand in line for this long and then talk to
# the mail server for this long. The website gives up on the API after 30.
PATIENCE = 10
# Emails have their own threads: a mail server that hangs must not hold up reading files. And they
# stand in three lines, because anyone can fill the one for codes with sign-ups. A security notice,
# which may be the only sign of a thief, must not wait behind them, and neither must a reset link.
_codes = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail-code")
_resets = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mail-reset")
_notices = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mail-notice")
# Seconds between the tries for a reset link, which works for an hour.
PAUSES = (10, 30, 120, 600)
_trying: set[asyncio.Task] = set()


class MailBusy(Exception):
    """The email never got its turn. This says nothing about the mail server."""


async def send_verification(to: str, digits: str, link: str) -> bool:
    return await _send_now(
        to,
        compose(
            subject=f"{digits} is your AskMyStuff code",
            title="Verify your email",
            preheader="Enter it on the page where you signed up. It works for 15 minutes.",
            picture=CODE,
            parts=[
                say("Enter this code on the page where you signed up:"),
                code(digits),
                say(
                    "Reading this in the browser where you signed up? Then the button does it too.",
                    space=24,
                ),
                button("Verify my email", link),
                note(
                    "The code and the button work once, for 15 minutes. "
                    "If you ask for a new code, only the newest email works."
                ),
                note(
                    "Didn’t sign up for AskMyStuff? Then ignore this email. Someone may have typed "
                    "your address by mistake. They cannot use it without this code, so give it to "
                    "nobody."
                ),
            ],
            site=get_settings().web_url,
        ),
    )


async def send_address_code(to: str, digits: str) -> bool:
    """For someone who is signed in and has an address nobody ever checked. It has no button: the
    account may be a stranger's, and one press would tell us that the address is theirs."""
    return await _send_now(
        to,
        compose(
            subject=f"{digits} is your AskMyStuff code",
            title="Verify your email",
            preheader="Enter it in the window that asks for it.",
            picture=CODE,
            parts=[
                say("Enter this code in the window that asks for it:"),
                code(digits),
                note(
                    "The code works once, for 15 minutes. "
                    "If you ask for a new code, only the newest email works."
                ),
                note(
                    "Didn’t ask for this? Then ignore this email and give the code to nobody. "
                    "Someone may have an account with your address, and nothing changes "
                    "without this code."
                ),
            ],
            site=get_settings().web_url,
        ),
    )


async def send_reset_link(to: str, link: str) -> bool:
    settings = get_settings()
    if not settings.sends_email:
        # Local use only: without an email server, the link goes to the API log.
        log.warning("password reset link (no SMTP_HOST set)", extra={"fields": {"link": link}})
        return False
    return await _send(
        _resets,
        to,
        compose(
            subject="Choose a new AskMyStuff password",
            title="Choose a new password",
            preheader="The link in this email works once, for one hour.",
            picture=PASSWORD,
            parts=[
                say("We were asked to reset your password. Choose a new one here:"),
                button("Choose a new password", link),
                note(
                    "The link works once, for one hour. "
                    "A new password signs you out on every device and disconnects all apps and "
                    "keys."
                ),
                note("Didn’t ask for this? Then ignore this email. Your password stays as it is."),
            ],
            site=settings.web_url,
        ),
    )


async def send_security_notice(to: str, title: str, text: str, link: str) -> bool:
    """Tells someone about a change to their account, with the link that takes it back. Title and
    text are ours, never a user's."""
    return await _send(
        _notices,
        to,
        compose(
            subject=title,
            title=title,
            preheader=text,
            picture=NOTICE,
            parts=[
                say(text),
                say("If this was you, there is nothing to do."),
                say(
                    "If it wasn’t you, press the button. It signs everyone out, disconnects all "
                    "apps and keys, removes what was added for signing in since then, and lets "
                    "you choose a new password."
                ),
                button("This wasn’t me", link),
                note(
                    "The button works once, for 3 days, and asks before it does anything. "
                    "If you got several emails about changes that weren’t yours, use the oldest."
                ),
            ],
            site=get_settings().web_url,
        ),
    )


async def keep_trying(send: Callable[..., Awaitable[bool]], *email: str) -> None:
    """Returns at once and goes on by itself, with growing pauses. A restart ends it."""

    async def tries() -> None:
        for pause in PAUSES if get_settings().sends_email else ():
            if await send(*email) is not False:
                return
            await asyncio.sleep(pause)
        await send(*email)

    task = asyncio.create_task(tries())
    _trying.add(task)
    task.add_done_callback(_trying.discard)
    await asyncio.sleep(0)  # the first one begins now


def _deliver(to: str, message: EmailMessage) -> None:
    """One conversation with the mail server, in a thread. Each of its answers may take PATIENCE."""
    settings = get_settings()
    # Without a name, an inbox shows only "noreply".
    name, address = parseaddr(settings.smtp_from or settings.smtp_user)
    message["From"] = formataddr((name or "AskMyStuff", address))
    message["To"] = to
    taken = False
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=PATIENCE) as server:
            server.starttls()
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)
            taken = True
    except Exception:
        # A server that is rude at the goodbye has the email all the same.
        if not taken:
            raise


def _report(error: Exception) -> None:
    # Only the kind of error: its text can hold the address or the login.
    fields = {"error": type(error).__name__, "smtp_code": getattr(error, "smtp_code", None)}
    # A mistyped address or a long line is no fault of ours, so nobody is alerted about it.
    ours = not isinstance(error, smtplib.SMTPRecipientsRefused | UnicodeError | MailBusy)
    log.warning("email not sent", extra={"fields": fields, "cause": error if ours else None})


async def _send(line: ThreadPoolExecutor, to: str, message: EmailMessage) -> bool:
    """Waits as long as it takes. True once the mail server has taken the email. Never raises."""
    if not get_settings().sends_email:
        return False
    try:
        await asyncio.get_running_loop().run_in_executor(line, _deliver, to, message)
    except Exception as error:
        _report(error)
        return False
    return True


async def _send_now(to: str, message: EmailMessage) -> bool:
    """While someone waits for the answer. False only if the mail server failed or was too slow,
    which must keep nobody out. Raises MailBusy if too many other emails are in front."""
    if not get_settings().sends_email:
        return False
    loop, begun = asyncio.get_running_loop(), asyncio.Event()

    def send() -> None:
        loop.call_soon_threadsafe(begun.set)
        _deliver(to, message)

    job = _codes.submit(send)
    try:
        async with asyncio.timeout(PATIENCE):
            await begun.wait()
    except TimeoutError:
        # It cannot be taken back once it has begun, even if that was just now.
        if job.cancel():
            busy = MailBusy()
            _report(busy)
            raise busy from None
    try:
        async with asyncio.timeout(PATIENCE):
            await asyncio.wrap_future(job)
    except Exception as error:
        _report(error)
        return False
    return True
