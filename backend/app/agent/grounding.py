"""Check every citation against what was really retrieved in this turn."""

import re
from collections.abc import Iterator

from app.rag.search import Passage
from app.rag.text import best_quote, content_words, numbers, numbers_of_file

REFUSAL = "I couldn't find this in your files."
OFF_TOPIC = "I can only help with what is in your files. Ask me something about them."
# Greetings, questions back and words about the app need no source, and they are short.
MAX_UNCITED = 600
# These tools return names and headings, which have no passage to cite.
UNCITED_TOOLS = {"list_documents", "get_outline"}
MARKER = re.compile(r"[ \t]?\[(S\d+(?:\s*[,;]\s*S\d+)*)\]")


def strip_markers(text: str) -> str:
    return MARKER.sub("", text)


def _claims(text: str) -> Iterator[tuple[re.Match[str], str]]:
    """Every marker with the sentence it stands behind."""
    end_of_last = 0
    for match in MARKER.finditer(text):
        claim = _last_sentence(text[end_of_last : match.start()])
        if claim:
            end_of_last = match.end()
        else:  # several markers in a row support the same sentence
            claim = _last_sentence(strip_markers(text[: match.start()]))
        yield match, claim


def check_citations(text: str, sources: dict[str, Passage]) -> tuple[str, list[dict]]:
    """Drop citations that were not retrieved, and describe the ones that were.

    A citation without quotes stands for its whole passage: the answer sums it up in other words or
    in another language, and no single sentence can be shown as the proof.
    """
    cited: dict[str, dict] = {}
    checked, position = "", 0
    for match, claim in _claims(text):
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
        checked += text[position : match.start()] + (f" [{', '.join(kept)}]" if kept else "")
        position = match.end()
    return checked + text[position:], list(cited.values())


def saved_citations(text: str, citations: list[dict]) -> list[dict]:
    """The citations of a saved answer, without quotes that share nothing with their claims.

    Older answers were saved with the first sentence of a passage when none matched.
    """
    claimed: dict[str, set[str]] = {}
    for match, claim in _claims(text):
        for source_id in re.findall(r"S\d+", match[1]):
            claimed.setdefault(source_id, set()).update(content_words(claim) | numbers(claim))

    def fits(citation: dict, quote: str) -> bool:
        said = content_words(quote) | numbers_of_file(quote)
        return bool(said & claimed.get(citation["id"], set()))

    return [c | {"quotes": [q for q in c["quotes"] if fits(c, q)]} for c in citations]


def is_ungrounded(text: str, citations: list[dict], tools: set[str]) -> bool:
    """True for code or a long answer without one real source, so not from the files.

    The rules forbid it, but a model can be talked out of its rules. It cannot change this.
    """
    if citations:
        return False
    return "```" in text or (len(text) > MAX_UNCITED and not tools & UNCITED_TOOLS)


def _last_sentence(text: str) -> str:
    parts = re.split(r"(?<=[.!?])\s+|(?<=[।॥。！？])\s*|\n+", text.strip())
    parts = [part for part in parts if part.strip(" .-*।॥。")]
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
