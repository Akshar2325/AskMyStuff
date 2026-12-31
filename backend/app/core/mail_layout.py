"""How every email looks: one layout, and small parts that each write their HTML and plain text.

Everything a part shows is escaped. Never put words another person typed into an email, such as a
name: anyone can sign up with someone else's address, and would be writing to them in our name.
"""

from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import make_msgid
from html import escape
from pathlib import Path
from string import Template

_ASSETS = Path(__file__).with_name("mail_assets")
_LAYOUT = Template((_ASSETS / "layout.html").read_text(encoding="utf-8"))
_FONT = "'Schibsted Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif"
# Fills the preview in the inbox, so it does not run on into the text of the email.
_FILLER = "&#847;&zwnj;&nbsp;" * 80


@dataclass(frozen=True)
class Picture:
    file: str
    surface: str  # the same color as the picture, shown until it loads
    alt: str


CODE = Picture("code.gif", "#a8d8c4", "Your code, stamped and checked")
PASSWORD = Picture("password.gif", "#fcab79", "A lock that gets a new password")
NOTICE = Picture("notice.gif", "#f5e9d4", "The newest change to your account, highlighted")


@dataclass(frozen=True)
class Part:
    html: str
    text: str


def _row(space: int, content: str, style: str = "", name: str = "") -> str:
    return (
        f'            <tr><td class="{name}" style="padding:{space}px 0 0;'
        f'font-family:{_FONT};{style}">{content}</td></tr>'
    )


def say(text: str, space: int = 14) -> Part:
    style = "color:#333840;font-size:16px;line-height:26px"
    return Part(_row(space, escape(text), style, "text"), text)


def note(text: str) -> Part:
    style = "color:#5c616b;font-size:14px;line-height:22px"
    return Part(_row(20, escape(text), style, "quiet"), text)


def code(value: str) -> Part:
    """Marked like a line in a file. One run of text, so a double click selects all of it."""
    mark = (
        '<span class="code" style="display:inline-block;padding:4px 8px 4px 16px;border-radius:3px;'
        "background-color:#f4d35e;color:#181d26;font-size:46px;line-height:56px;font-weight:500;"
        f'letter-spacing:8px;mso-line-height-rule:exactly">{escape(value)}</span>'
    )
    return Part(_row(20, mark), value)


def button(label: str, url: str) -> Part:
    link = (
        f'<a href="{escape(url)}" style="display:inline-block;padding:14px 25px;border-radius:12px;'
        # Gmail leaves a dark button dark on its dark page. The border is what still shows it there.
        "border:1px solid #5c616b;"
        f"background-color:#181d26;color:#ffffff;font-family:{_FONT};font-size:16px;line-height:22px;"
        f'font-weight:500;text-decoration:none;mso-padding-alt:0">{escape(label)}</a>'
    )
    # Outlook takes the padding from the cell. Everything else takes it from the link.
    cell = (
        '<table role="presentation" cellspacing="0" cellpadding="0" border="0" class="wide"><tr>'
        '<td bgcolor="#181d26" class="button" style="border-radius:12px;background-color:#181d26;'
        f'mso-padding-alt:15px 26px">{link}</td></tr></table>'
    )
    return Part(_row(24, cell), f"{label}:\n{url}")


def compose(
    subject: str, title: str, preheader: str, picture: Picture, parts: list[Part], site: str
) -> EmailMessage:
    """The whole email, without its sender and receiver."""
    message = EmailMessage()
    message["Subject"] = subject
    footer = (
        "AskMyStuff answers questions from your own files "
        "and shows the page each answer comes from.\n"
        f"{site}\n"
        f"Privacy: {site}/privacy\n"
        "Made by Akshar Bhesaniya: https://www.aksharbhesaniya.com/\n"
        "GitHub: https://github.com/Akshar2325"
    )
    message.set_content("\n\n".join([title, *(part.text for part in parts), f"-- \n{footer}"]))
    mark, scene = make_msgid(domain="askmystuff.mail"), make_msgid(domain="askmystuff.mail")
    html = _LAYOUT.substitute(
        title=escape(title),
        preheader=escape(preheader),
        filler=_FILLER,
        font=_FONT,
        mark=mark[1:-1],
        picture=scene[1:-1],
        surface=picture.surface,
        alt=escape(picture.alt),
        parts="\n".join(part.html for part in parts),
        site=escape(site),
    )
    message.add_alternative(html, subtype="html")
    body = message.get_body(preferencelist=("html",))
    for file, cid in (("mark.png", mark), (picture.file, scene)):
        data = (_ASSETS / file).read_bytes()
        kind = file.rpartition(".")[2]
        body.add_related(data, maintype="image", subtype=kind, cid=cid, disposition="inline")
    return message
