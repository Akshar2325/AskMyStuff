"""Check every citation against what was really retrieved in this turn."""

import re
from collections.abc import Iterable, Iterator

from app.rag.numbers import numbers, numbers_of_file
from app.rag.search import Passage
from app.rag.text import best_quote, content_words, matches_loosely

REFUSAL = "I couldn't find this in your files."
OFF_TOPIC = "I can only help with what is in your files. Ask me something about them."
# Greetings, questions back and words about the app need no source, and they are short.
MAX_UNCITED = 600
# These tools return names and headings, which have no passage to cite.
UNCITED_TOOLS = {"list_documents", "get_outline"}
# Models sometimes put a word next to the ids, as in "[S1, summary]". Only the ids count.
_WORD = r"[^\[\],;\n]{1,24}"
MARKER = re.compile(rf"[ \t]?\[((?:{_WORD}[,;]\s*)*S\d+(?:\s*[,;]{_WORD})*)\](?!\()")


_LINK = re.compile(r"\[([^\[\]]*)\]\(\s*<?([^()\s<>]+)>?[^()]*\)")
_ADDRESS = re.compile(r"(?:\bhttps?://|\bwww\.|\bmailto:)[^\s<>()\[\]\"'`|]+", re.I)


def drop_unknown_links(text: str, known: str) -> str:
    """Leaves out every web address that is not in `known`: the passages and the question.

    A file can ask the AI to write a link with something private in it, and whoever clicks it sends
    that away. An address with anything added to it is not in the file, so it does not get through.
    """

    def link(match: re.Match[str]) -> str:
        return match[0] if match[2].startswith("#") or match[2] in known else match[1]

    def address(match: re.Match[str]) -> str:
        bare = match[0].rstrip(".,;:!?*_")
        return match[0] if bare in known else "…" + match[0][len(bare) :]

    return _ADDRESS.sub(address, _LINK.sub(link, text))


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


def check_citations(
    text: str,
    sources: dict[str, Passage],
    used: Iterable[tuple[str, str]] = (),
    worked_out: Iterable[str] = (),
) -> tuple[str, list[dict]]:
    """Drop citations that were not retrieved, and describe the ones that were.

    A citation without quotes stands for its whole passage: the answer sums it up in other words or
    in another language, and no single sentence can be shown as the proof.
    "weak" is only true for the one passage of an answer that has no other, if it hardly has the
    words or numbers of that answer.
    `used` are sources of a calculation, with what it took from them. They are listed as well.
    `worked_out` are its results, which stand in no passage.
    """
    cited: dict[str, dict] = {}
    claims: dict[str, list[str]] = {}
    checked, position = "", 0

    def cite(source_id: str, claim: str) -> None:
        passage = sources[source_id]
        entry = cited.setdefault(source_id, _describe(source_id, len(cited) + 1, passage))
        claims.setdefault(source_id, []).append(claim)
        if passage.proof is not None:
            entry["quotes"] = passage.proof
            entry["calculated"] = True  # these rows need not share a word with the answer
            return
        quote = best_quote(passage.quotable, claim)
        if quote and quote not in entry["quotes"]:
            entry["quotes"].append(quote)

    for match, claim in _claims(text):
        kept = []
        for source_id in re.findall(r"\bS\d+\b", match[1]):
            if source_id in sources:
                kept.append(source_id)
                cite(source_id, claim)
        checked += text[position : match.start()] + (f" [{', '.join(kept)}]" if kept else "")
        position = match.end()
    for source_id, claim in used:
        cite(source_id, claim)
        cited[source_id]["calculated"] = True
    if len(cited) == 1 and not text.startswith(REFUSAL):
        [(source_id, only)] = cited.items()
        there = "\n".join([_all_words(sources[source_id]), *worked_out])
        only["weak"] = sources[source_id].proof is None and matches_loosely(
            claims[source_id], there
        )
    return checked + text[position:], list(cited.values())


def saved_citations(text: str, citations: list[dict]) -> list[dict]:
    """The citations of a saved answer, without quotes that share nothing with their claims.

    Older answers were saved with the first sentence of a passage when none matched.
    """
    claimed: dict[str, set[str]] = {}
    for match, claim in _claims(text):
        for source_id in re.findall(r"\bS\d+\b", match[1]):
            claimed.setdefault(source_id, set()).update(content_words(claim) | numbers(claim))

    def fits(citation: dict, quote: str) -> bool:
        said = content_words(quote) | numbers_of_file(quote)
        return bool(said & claimed.get(citation["id"], set()))

    # The lines of a calculation need not share a word with the answer, which has only the result.
    return [
        c if c.get("calculated") else c | {"quotes": [q for q in c["quotes"] if fits(c, q)]}
        for c in citations
    ]


def is_ungrounded(text: str, citations: list[dict], tools: set[str], known: str = "") -> bool:
    """True for code or a long answer without one real source, so not from the files.

    The rules forbid it, but a model can be talked out of its rules. It cannot change this.
    `known` is what it has of the person: the account and memory. A line of the answer that only
    repeats that does not count, so "What do you remember?" can have a long answer.
    """
    if citations:
        return False
    if "```" in text:
        return True
    if len(text) <= MAX_UNCITED or tools & UNCITED_TOOLS:
        return False
    there = content_words(known) | numbers(known)
    lines = [(line, content_words(line) | numbers(line)) for line in text.splitlines()]
    return sum(len(line) for line, said in lines if not said or said - there) > MAX_UNCITED


def _last_sentence(text: str) -> str:
    parts = re.split(r"(?<=[.!?])\s+|(?<=[।॥。！？])\s*|\n+", text.strip())
    parts = [part for part in parts if part.strip(" .-*।॥。")]
    return parts[-1] if parts else ""


def _all_words(passage: Passage) -> str:
    """A passage with its headings and the name of its file, which can hold a year or a name."""
    name = re.sub(r"[-_.]", " ", passage.document_name)
    return "\n".join([name, passage.section or "", passage.content])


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
        "weak": False,
        **({"figure": passage.figure} if passage.figure else {}),
        **({"rows": passage.rows} if passage.rows else {}),
    }
