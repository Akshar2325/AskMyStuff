"""Measure the marked line and the label for a weak source, on claims as an AI would write them.

Run: uv run python -m evals.claims
claims.json was used to choose the limits in app/rag/text.py. claims_heldout.json was not. Many
claims are paraphrases, wrong, or in another language than the file. Needs no database and no keys.
"""

import json
from collections.abc import Iterator
from functools import cache
from pathlib import Path

from app.ingestion.chunk import make_chunks
from app.ingestion.parse import EXTENSIONS, parse
from app.rag.text import best_quote, matches_loosely

HERE = Path(__file__).parent
FILES = ("claims.json", "claims_heldout.json")


@cache
def _sections(name: str) -> dict[str, str]:
    path = HERE / "samples" / name
    blocks = parse(path.read_bytes(), EXTENSIONS[path.suffix], 200).blocks
    return {(c.section or "").split(" > ")[-1]: c.content for c in make_chunks(blocks)}


def load(name: str) -> Iterator[tuple[dict, str]]:
    """Each claim with the passage it cites.

    "line" is a part of the sentence that proves it, or null when no sentence does by its words.
    "weak" says if the reader should be warned, or null when either is fine.
    """
    for item in json.loads((HERE / name).read_text()):
        yield item, item.get("text") or _sections(item["file"])[item["section"]]


def lines(name: str) -> tuple[int, int, list[str]]:
    """Right lines, lines there are to find, and the claims for which a wrong line is marked."""
    right, wanted, wrong = 0, 0, []
    for item, passage in load(name):
        quote = best_quote(passage, item["claim"])
        found = any(part in quote for part in (item["line"] or "").split("|") if part)
        wanted += item["line"] is not None
        right += found
        if quote and not found:
            wrong.append(f"{item['claim']} => {quote}")
    return right, wanted, wrong


def weak(name: str) -> tuple[int, int, list[str]]:
    """Weak claims that are found, all weak claims, and good claims that are called weak."""
    found, wanted, false_alarms = 0, 0, []
    for item, passage in load(name):
        called = matches_loosely([item["claim"]], passage)
        wanted += item["weak"] is True
        found += called and item["weak"] is True
        if called and item["weak"] is False:
            false_alarms.append(item["claim"])
    return found, wanted, false_alarms


if __name__ == "__main__":
    for file in FILES:
        right, wanted, wrong = lines(file)
        print(f"{file:20} right lines {right}/{wanted}, wrong lines {len(wrong)}")
        print("".join(f"  WRONG {line}\n" for line in wrong), end="")
        found, wanted, false_alarms = weak(file)
        print(f"{'':20} weak found  {found}/{wanted}, false alarms {len(false_alarms)}")
        print("".join(f"  FALSE {claim}\n" for claim in false_alarms), end="")
