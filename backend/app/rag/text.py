"""Small text helpers shared by offline embeddings, offline answers and citation quotes."""

import re

STOPWORDS = frozenset(
    """
    a about according after again all also am an and any are as at back be been before being but by
    can could did do document documents does doing ever file files for from get give had happen
    happens has have having he her here him his how i if in into is it its just know let
    like many may me mean means more most much must my need no not of on or other our out
    over place please same say says she should show so some still such take takes tell than that
    the their them then there there's these they this those to up us was we were what what's
    when where which while who whom whose why will with would you your""".split()  # noqa: SIM905
)

# Hindi and Gujarati write vowels as signs on a letter, which \w leaves out.
_INDIC = "\u0900-\u0963\u0966-\u097f\u0a80-\u0aff"
_LETTERS = rf"(?:[^\W_]|[{_INDIC}])+"
_WORD = re.compile(rf"{_LETTERS}(?:[.'-]{_LETTERS})*")
_SENTENCE = re.compile(
    r"(?<=[.!?])[\"')\]]*\s+(?=[\"'(\[]?[A-Z0-9])|(?<=[।॥])\s*|(?<=[.!?])\s+(?=[\u0900-\u0aff])|\n+"
)
# "e.g." and a list number such as "2." on its own do not end a sentence.
_ABBREVIATION = re.compile(r"\b(?:e\.g|i\.e|etc|vs|no|fig|dr|mr|mrs|ms|st)\.$|^\d{1,2}\.$", re.I)


def stem(word: str) -> str:
    """Trim common English endings, so "deposits" and "deposit" match."""
    word = word.removesuffix("'s")
    for suffix, keep in (("ies", "y"), ("ing", ""), ("ed", ""), ("es", ""), ("s", ""), ("e", "")):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3 and not word.endswith("ss"):
            word = word[: -len(suffix)] + keep
            break
    # "stopped" becomes "stop", the same as "stop".
    if len(word) > 3 and word[-1] == word[-2] and word[-1] not in "ls":
        word = word[:-1]
    return word


def words(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def terms(text: str) -> list[str]:
    """Meaningful, stemmed words in order."""
    return [stem(w) for w in words(text) if w not in STOPWORDS and (len(w) > 1 or w.isdigit())]


def sentences(text: str) -> list[str]:
    out: list[str] = []
    for piece in _SENTENCE.split(text):
        piece = piece.strip()
        if not piece:
            continue
        if out and _ABBREVIATION.search(out[-1]):
            out[-1] = f"{out[-1]} {piece}"
        else:
            out.append(piece)
    return out


def best_quote(passage: str, claim: str) -> str:
    """The sentence in the passage that best supports the claim. Used for the highlight."""
    wanted = set(terms(claim))
    options = sentences(passage)
    if not options:
        return ""

    def score(sentence: str) -> float:
        have = set(terms(sentence))
        return len(wanted & have) / (len(have) + 6) if have else 0.0

    return max(options, key=score)


def token_estimate(text: str) -> int:
    return len(text) // 4 + 1
