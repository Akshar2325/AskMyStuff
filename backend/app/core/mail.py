import asyncio
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings
from app.core.logging import log


async def send_reset_link(to: str, link: str) -> None:
    settings = get_settings()
    if not settings.smtp_host:
        # Local use only: without an email server, the link goes to the API log.
        log.warning("password reset link (no SMTP_HOST set)", extra={"fields": {"link": link}})
        return
    message = EmailMessage()
    message["Subject"] = "Reset your AskMyStuff password"
    message["From"] = settings.smtp_from or settings.smtp_user
    message["To"] = to
    message.set_content(
        f"Open this link to choose a new password:\n\n{link}\n\n"
        "It works for one hour. If you did not ask for it, ignore this email."
    )

    def send() -> None:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            server.starttls()
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)

    await asyncio.to_thread(send)
