"""The emails AskMyStuff sends, over SMTP. How they look is in mail_layout.py."""

import asyncio
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings
from app.core.logging import log
from app.core.mail_layout import CODE, NOTICE, PASSWORD, button, code, compose, note, say


async def send_verification(to: str, digits: str, link: str) -> bool:
    return await _send(
        to,
        compose(
            subject=f"{digits} is your AskMyStuff code",
            title="Verify your email",
            preheader="Enter it on the page where you signed up, or use the button in this email.",
            picture=CODE,
            parts=[
                say("Enter this code on the page where you signed up:"),
                code(digits),
                say("Or press the button. It works on any of your devices.", space=24),
                button("Verify my email", link),
                note(
                    "The code and the button work once, for 15 minutes. "
                    "If you ask for a new code, only the newest email works."
                ),
                note(
                    "Didn’t sign up for AskMyStuff? Then ignore this email. Someone may have typed "
                    "your address by mistake, and they cannot use it without this code."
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


async def send_security_notice(to: str, title: str, text: str) -> bool:
    """Tells someone about a change to their account. Title and text are ours, never a user's."""
    site = get_settings().web_url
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
                    "If it wasn’t you, choose a new password now. "
                    "It signs everyone out of your account, on every device."
                ),
                button("Choose a new password", f"{site}/forgot-password"),
            ],
            site=site,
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
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            server.starttls()
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)

    try:
        await asyncio.to_thread(send)
    except Exception as error:
        # Only the kind of error: its text can hold the address or the login.
        fields = {"error": type(error).__name__, "smtp_code": getattr(error, "smtp_code", None)}
        log.warning("email not sent", extra={"fields": fields})
        return False
    return True
