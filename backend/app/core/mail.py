import asyncio
import smtplib
from email.message import EmailMessage
from email.utils import make_msgid
from html import escape
from pathlib import Path
from string import Template

from app.core.config import get_settings
from app.core.logging import log

_ASSETS = Path(__file__).with_name("mail_assets")
_RESET_TEMPLATE = Template((_ASSETS / "password-reset.html").read_text(encoding="utf-8"))
_RESET_MARK = (_ASSETS / "paper-mark.gif").read_bytes()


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
        "This link is valid for one hour. If you did not request a reset, ignore this email.\n\n"
        "Built by Akshar Bhesaniya\n"
        f"AskMyStuff: {settings.web_url}/\n"
        "Portfolio: https://www.aksharbhesaniya.com/\n"
        "GitHub: https://github.com/Akshar2325\n"
        f"Privacy: {settings.web_url}/privacy"
    )
    mark_cid = make_msgid(domain="askmystuff.mail")
    message.add_alternative(
        _RESET_TEMPLATE.substitute(
            mark_cid=mark_cid[1:-1],
            reset_url=escape(link),
            project_url=escape(f"{settings.web_url}/"),
            privacy_url=escape(f"{settings.web_url}/privacy"),
        ),
        subtype="html",
    )
    message.get_body(preferencelist=("html",)).add_related(
        _RESET_MARK, maintype="image", subtype="gif", cid=mark_cid, disposition="inline"
    )

    def send() -> None:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            server.starttls()
            if settings.smtp_user:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(message)

    await asyncio.to_thread(send)
