"""One chat as a Markdown file, with its sources as footnotes."""

import re

from app.agent.grounding import MARKER, saved_citations
from app.db.models import Message, Thread

# For the only source of an answer if it hardly matches it. Older answers do not say.
WEAK = "This answer is based on one passage that matches only loosely. Check it in the file."


def _place(citation: dict) -> str:
    start, end = citation["page_start"], citation["page_end"]
    page = None
    if start:
        page = f"page {start}" if start == end else f"pages {start} to {end}"
    section = citation["section"].split(" > ")[-1] if citation["section"] else None
    return ", ".join(part for part in (citation["document_name"], page, section) if part)


def _answer(message: Message, turn: int) -> str:
    text = "".join(p["text"] for p in message.parts if p["type"] == "text")
    failed = [p["data"]["message"] for p in message.parts if p["type"] == "data-failed"]
    citations = saved_citations(text, message.citations)
    numbers = {c["id"]: c["number"] for c in citations}

    def note(match: re.Match[str]) -> str:
        found = [numbers[i] for i in re.findall(r"S\d+", match[1]) if i in numbers]
        return "".join(f"[^{turn}-{number}]" for number in found)

    lines = [MARKER.sub(note, text)] if text else []
    lines += [f"*{reason}*" for reason in failed]
    if any(c.get("weak") for c in citations):
        lines.append(f"*{WEAK}*")
    for citation in citations:
        quotes = " … ".join(" ".join(q.split()) for q in citation["quotes"])
        lines.append(
            f"[^{turn}-{citation['number']}]: {_place(citation)}" + (f': "{quotes}"' * bool(quotes))
        )
    return "\n\n".join(lines)


def to_markdown(thread: Thread, messages: list[Message]) -> str:
    parts = [f"# {thread.title}"]
    for turn, message in enumerate(messages, start=1):
        if message.role == "user":
            question = "".join(p["text"] for p in message.parts if p["type"] == "text")
            parts.append("\n".join(f"> {line}".rstrip() for line in question.splitlines()))
        else:
            parts.append(_answer(message, turn))
    return "\n\n".join(parts) + "\n"


def file_name(title: str) -> str:
    return (re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", title).strip(" .") or "chat")[:80] + ".md"
