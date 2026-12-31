"""Check every citation against what was really retrieved in this turn."""

import re

from app.rag.search import Passage
from app.rag.text import best_quote

REFUSAL = "I couldn't find this in your files."
OFF_TOPIC = "I can only help with what is in your files. Ask me something about them."
# Greetings, questions back and words about the app need no source, and they are short.
MAX_UNCITED = 600
# These tools return names and headings, which have no passage to cite.
UNCITED_TOOLS = {"list_documents", "get_outline"}
MARKER = re.compile(r"[ \t]?\[(S\d+(?:\s*[,;]\s*S\d+)*)\]")


def strip_markers(text: str) -> str:
    return MARKER.sub("", text)


def check_citations(text: str, sources: dict[str, Passage]) -> tuple[str, list[dict]]:
    """Drop citations that were not retrieved, and describe the ones that were."""
    cited: dict[str, dict] = {}
    end_of_last = 0

    def replace(match: re.Match[str]) -> str:
        nonlocal end_of_last
        claim = _last_sentence(text[end_of_last : match.start()])
        if claim:
            end_of_last = match.end()
        else:  # several markers in a row support the same sentence
            claim = _last_sentence(strip_markers(text[: match.start()]))
        kept = []
        for source_id in re.findall(r"S\d+", match[1]):
            passage = sources.get(source_id)
            if passage is None:
                continue
            kept.append(source_id)
            entry = cited.setdefault(source_id, _describe(source_id, len(cited) + 1, passage))
            quote = best_quote(passage.content, claim)
            if quote and quote not in entry["quotes"]:
                entry["quotes"].append(quote)
        return f" [{', '.join(kept)}]" if kept else ""

    return MARKER.sub(replace, text), list(cited.values())


def is_ungrounded(text: str, citations: list[dict], tools: set[str]) -> bool:
    """True for code or a long answer without one real source, so not from the files.

    The rules forbid it, but a model can be talked out of its rules. It cannot change this.
    """
    if citations:
        return False
    return "```" in text or (len(text) > MAX_UNCITED and not tools & UNCITED_TOOLS)


def _last_sentence(text: str) -> str:
    parts = [p for p in re.split(r"(?<=[.!?])\s+|\n+", text.strip()) if p.strip(" .-*")]
    return parts[-1] if parts else ""


def _describe(source_id: str, number: int, passage: Passage) -> dict:
    return {
        "id": source_id,
        "number": number,
        "document_id": str(passage.document_id),
        "chunk_id": str(passage.chunk_id),
        "document_name": passage.document_name,
        "page_start": passage.page_start if passage.paged else None,
        "page_end": passage.page_end if passage.paged else None,
        "section": passage.section,
        "quotes": [],
    }
