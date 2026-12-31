"""Small text helpers shared by offline embeddings, offline answers and citation quotes."""

import math
import re
import unicodedata
from collections import Counter

from app.rag.numbers import is_small, missing, numbers, numbers_of_file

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

# The same for other languages. Only the checks of a source use these: search and the vectors that
# are already stored were made without them.
_GLUE_OF = {
    "Hindi": """
    है हैं था थे थी हो होता होती होते होना हुआ हुई हुए गया गई गए जा जाता जाती जाते जाना सकता
    सकती सकते करना करने करता करती करते कर किया की का के को में से पर और या तथा भी ही तो तक
    ने कि जो यह वह ये वे इस उस इसे उसे इसके उसके एक कोई कुछ लिए साथ बाद पहले द्वारा नहीं न
    अगर यदि आप आपको अपने अपनी अपना हम मैं दी दिया देना रहा रही रहे वाला वाले वाली""",
    "Gujarati": """
    છે છો હતું હતો હતી હતા હોય થાય થયા થયું જાય શકાય શકે શકો કરવું કરવા કરે કર્યું ને ના ની
    નું નો માં થી પર અને અથવા કે જો તો પણ જ આ તે એ જે એક કોઈ માટે સાથે પછી પહેલાં દ્વારા નથી
    નહીં તમે તમારે તમારી તમારું હું અમે""",
    "Spanish": """
    de la el los las un una unos unas y o en es son del al se que por con para su sus lo no
    como más si ha está este esta""",
    "French": """
    le la les de des du un une et ou est sont dans en pour sur au aux ce cette qui que ne
    pas par il elle avec se son sa ses a""",
    "German": """
    der die das den dem des ein eine einen einem einer und oder ist sind im in am an auf aus
    bei mit nach von vor zu zum zur für nicht es sich wird werden auch""",
    "Dutch": """
    de het een en of van in is zijn op te dat die niet voor met door naar wordt worden ook
    aan om bij er als dan uw je""",
    "Portuguese": """
    de o a os as um uma e ou em é são do da dos das no na nos nas ao se que por com para seu
    sua não como mais""",
    "Italian": """
    il lo la i gli le un una e o di del della dei delle in è sono al alla da dal si che per
    con non nel nella su come più""",
}
_GLUE = frozenset(word for words in _GLUE_OF.values() for word in words.split())

# Hindi and Gujarati write vowels as signs on a letter, which \w leaves out.
_INDIC = "\u0900-\u0963\u0966-\u097f\u0a80-\u0aff"
_LETTERS = rf"(?:[^\W_]|[{_INDIC}])+"
_WORD = re.compile(rf"{_LETTERS}(?:[.'-]{_LETTERS})*")
_SENTENCE = re.compile(
    r"(?<=[.!?])[\"')\]]*\s+(?=[\"'(\[]?[A-Z0-9])|(?<=[।॥。！？])\s*"
    r"|(?<=[.!?])\s+(?=[\u0900-\u0aff])|\n+"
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


# Chinese and Japanese are written without spaces, so pairs of letters stand in for words.
_UNSPACED = re.compile(r"[\u3040-\u30ff\u3400-\u9fff]{2,}")
# How much of a claim's words and numbers one sentence must have, and how much more a number
# counts than a word. Chosen with evals/claims.json.
MIN_SUPPORT = 0.3
NUMBER_WEIGHT = 2.0
# With less than this share of a claim's words, a passage matches only loosely. The same file.
MIN_SHARED = 0.1


def content_words(text: str) -> set[str]:
    """The words that carry the meaning, in any language. Numbers are left to `numbers`."""
    found = {
        stem(word)
        for word in words(text)
        if word not in STOPWORDS and word not in _GLUE and len(word) > 1 and not word[0].isdigit()
    }
    for run in _UNSPACED.findall(text):
        found.discard(run)
        found |= {run[i : i + 2] for i in range(len(run) - 1)}
    return found


def best_quote(passage: str, claim: str) -> str:
    """The sentence in the passage that supports the claim by its words or numbers.

    Empty when no sentence clearly does. An answer can sum up a passage in other words or in
    another language, and then every sentence would be a guess.
    """
    options = sentences(passage)
    wanted, figures = content_words(claim), numbers(claim)
    if not options or not (wanted or figures):
        return ""
    have = [(content_words(s), numbers_of_file(s)) for s in options]

    def weight(item: str, kind: int) -> float:
        """What stands in many sentences says little about which one is meant."""
        seen_in = sum(item in sentence[kind] for sentence in have)
        return math.log(1 + len(options) / max(seen_in, 1)) * (NUMBER_WEIGHT if kind else 1)

    weights = {(item, 0): weight(item, 0) for item in wanted}
    weights |= {(item, 1): weight(item, 1) for item in figures}
    total = sum(weights.values())

    def support(index: int) -> float:
        return sum(w for (item, kind), w in weights.items() if item in have[index][kind]) / total

    # Between two that fit equally well, the shorter sentence says it more directly.
    best = max(range(len(options)), key=lambda i: support(i) - 0.005 * len(have[i][0]))
    telling = {f for f in figures & have[best][1] if not is_small(f)}
    alone = any(sum(f in sentence[1] for sentence in have) == 1 for f in telling)
    # A number that is there twice needs a word to say which of the two lines is meant.
    enough = wanted & have[best][0] and support(best) >= MIN_SUPPORT
    return options[best] if alone or enough else ""


def _script(text: str) -> str | None:
    names = Counter(unicodedata.name(c, "?").split()[0] for c in text if c.isalpha())
    return names.most_common(1)[0][0] if names else None


def _languages(text: str) -> set[str]:
    """The languages whose small words a text has most of. Empty when it has none that we know."""
    said = words(text)
    counts = {
        name: sum(word in small for word in said)
        for name, small in {"English": STOPWORDS, **_GLUE_OF}.items()
    }
    most = max(counts.values())
    return {name for name, count in counts.items() if count == most > 0}


def _same_language(one: str, other: str) -> bool:
    """False when in doubt, because then a comparison of the words would say nothing."""
    script = _script(one)
    if script != _script(other):
        return False
    return script != "LATIN" or bool(_languages(one) & _languages(other))


def matches_loosely(claims: list[str], passage: str) -> bool:
    """True when claims have hardly any support in the passage that they cite.

    That is a number the passage does not have, or words of which it has almost none. Words only
    count when both are in the same language, and when no sentence supports a claim.
    """
    lines = [best_quote(passage, claim) for claim in claims]
    # Number words are read in English only, so a file in another language may hide its numbers.
    if numbers_of_file(passage) or "English" in _languages(passage):
        pairs = zip(claims, lines, strict=True)
        if any(missing(claim, passage, line) for claim, line in pairs):
            return True
    text = " ".join(claims)
    said = content_words(text)
    if len(said) < 3 or not _same_language(text, passage):
        return False
    if any(lines):
        return False
    have = content_words(passage)
    # PDF readers put spaces into Hindi and Gujarati words, and German joins words. A short word is
    # inside of others by chance.
    letters = re.sub(r"\s+", "", passage.lower())
    found = sum(word in have or (len(word) > 3 and word in letters) for word in said)
    figures = numbers(text)
    found += len(figures & numbers_of_file(passage))
    return found / (len(said) + len(figures)) < MIN_SHARED


def token_estimate(text: str) -> int:
    return len(text) // 4 + 1
