"""The emails AskMyStuff sends, over SMTP. How they look is in mail_layout.py."""

import asyncio
import smtplib
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage

from app.core.config import get_settings
from app.core.logging import log
from app.core.mail_layout import CODE, NOTICE, PASSWORD, button, code, compose, note, say

# Seconds for the whole conversation with the mail server, waiting for a free thread included.
# A sign-up waits for it, and the website gives up on the API after 30.
PATIENCE = 10
# Emails have their own threads: a mail server that hangs must not hold up reading files.
_threads = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail")


async def send_verification(to: str, digits: str, link: str) -> bool:
    return await _send(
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
    return await _send(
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
                    "A new password signs you out on every device."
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
                    "If it wasn’t you, press the button. It signs everyone out, removes what was "
                    "added for signing in since then, and lets you choose a new password."
                ),
                button("This wasn’t me", link),
                note(
                    "The button works once, for 7 days, and asks before it does anything. "
                    "If you got several emails about changes that weren’t yours, use the oldest."
                ),
            ],
            site=get_settings().web_url,
        ),
    )


async def _send(to: str, message: EmailMessage) -> bool:
    """True once the mail server has taken the email. A mail server that fails must keep nobody out,
    so this never raises."""
    settings = get_settings()
    if not settings.sends_email:
        return False

    def send() -> None:
        message["From"] = settings.smtp_from or settings.smtp_user
        message["To"] = to
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=PATIENCE) as server:
            server.starttls()
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)

    try:
        async with asyncio.timeout(PATIENCE):
            await asyncio.get_running_loop().run_in_executor(_threads, send)
    except Exception as error:
        # Only the kind of error: its text can hold the address or the login.
        fields = {"error": type(error).__name__, "smtp_code": getattr(error, "smtp_code", None)}
        log.warning("email not sent", extra={"fields": fields})
        return False
    return True
