"""Numbers in a text, in one spelling, so that the ways to write one can be compared.

Contracts write "twenty-one days" and "Rs 1,50,000", and an answer says "21 days" and "₹1.5 lakh".
Digits are read in every script, number words in English only.
"""

import re
import unicodedata
from decimal import Decimal
from functools import lru_cache

# Small numbers turn up everywhere and files often spell them out, so alone they prove nothing.
SMALL = 12

# 1,450.00 and 1,45,000 and 3.5.
_DIGITS = (
    r"(?<!\d)(?:"
    r"\d{1,3}(?:[,.'’\u00a0\u202f]\d{3})+(?!\d)(?:[.,]\d{1,2}(?!\d))?"
    r"|\d{1,2}(?:,\d{2})+,\d{3}(?!\d)(?:\.\d{1,2}(?!\d))?"
    r"|\d+(?:[.,]\d{1,2}(?![\d.,]*\d))?"
    r"|\d+)"
)
_SCALES = {
    "hundred": 100,
    **dict.fromkeys(["thousand", "k", "हज़ार", "हजार", "હજાર"], 10**3),
    **dict.fromkeys(["lakh", "lakhs", "lac", "lacs", "लाख", "લાખ"], 10**5),
    **dict.fromkeys(["million", "mn"], 10**6),
    **dict.fromkeys(["crore", "crores", "cr", "करोड़", "करोड", "કરોડ"], 10**7),
    **dict.fromkeys(["billion", "bn"], 10**9),
}
# A capital M is a million. A small one is mostly a metre.
_SCALED = re.compile(
    rf"({_DIGITS})(?:[\s-]*((?i:{'|'.join(sorted(_SCALES, key=len, reverse=True))}))|\s?(M))?(?!\w)"
    rf"|({_DIGITS})"
)

_ONES = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen"
_ONES += " sixteen seventeen eighteen nineteen"
_ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth"
_ORDINALS += " thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth"
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety"
_WORDS = {word: i for names in (_ONES, _ORDINALS) for i, word in enumerate(names.split(), 1)}
_WORDS |= {word: i * 10 for i, word in enumerate(_TENS.split(), 2)}
_WORDS |= {word.replace("ty", "tieth"): _WORDS[word] for word in _TENS.split()}
_BIG_WORDS = {w: n for w, n in _SCALES.items() if n > 100 and len(w) > 2 and w.isascii()}
_WORD = "|".join(sorted([*_WORDS, "hundred", *_BIG_WORDS], key=len, reverse=True))
# "million" alone is not a number: in "1.2 million" it belongs to the digits before it.
_SPELLED_OUT = re.compile(
    rf"\b(?:an?\s+(?={'|'.join(['hundred', *_BIG_WORDS])})|(?<!\d\s)(?=hundred|{'|'.join(_WORDS)}))"
    rf"(?:{_WORD})(?:[\s-]+(?:and[\s-]+)?(?:a[\s-]+half|{_WORD}))*\b",
    re.I,
)

_AFTERNOON = re.compile(r"\b(\d{1,2})(?:[:.]\d{2})?\s*p\.?m\b", re.I)
_GROUPED = re.compile(r"(?<=\d) (?=\d{3}(?!\d))")  # the space in "1 450"
_MINUTES = {"minute": 1, "hour": 60, "day": 1440, "week": 10080}
_MONTHS = {"month": 1, "year": 12}
_UNIT = "|".join([*_MINUTES, *_MONTHS])
_DURATION = re.compile(rf"({_DIGITS})[\s-]*({_UNIT})s?\b", re.I)


def is_small(number: str) -> bool:
    return number.isdigit() and int(number) <= SMALL


def numbers(text: str) -> set[str]:
    """The numbers in a text: "1,450.00" and "१४५०" are "1450", and "1.2 million" is "1200000".

    The 256 of a name such as SHA256 is not a number.
    """
    return set(_read(_without_names(text)))


def numbers_of_file(text: str) -> set[str]:
    """Every number a file could mean: also the 35 of "Rs35", the 21 of "twenty-one", the 17 of
    "5 pm", the 1450 of "1 450", and the 1.2 of "1.2 million" next to 1200000."""
    found = _all_of_file(text)
    return set(found) | set(found.values()) - {""}


def missing(claim: str, passage: str, line: str) -> set[str]:
    """The numbers of a claim that its passage does not have in any form.

    A small one is never missing, because files spell them out and answers count things. `line` is
    the sentence that supports the claim by its words. There, "two years" also stands for 24 months.
    """
    there = _all_of_file(passage)
    raw = set(there.values())
    gone = set()
    for number, written in _read(_without_names(_GROUPED.sub("", claim))).items():
        # "1.2 million" is not in a file that says "1.2 billion", but it is in a table with 1.2.
        known = number in there or (written in there if written else number in raw)
        if not known and not is_small(number):
            gone.add(number)
    if gone and line:
        as_long = {length for _, length in _durations(line)}
        gone -= {number for number, length in _durations(claim) if length in as_long}
    return gone


def _without_names(text: str) -> str:
    return re.sub(r"[^\W\d_]\d[\d.,]*", " ", text)


@lru_cache(maxsize=32)  # one passage is asked for each claim, and for each of its sentences
def _all_of_file(text: str) -> dict[str, str]:
    text = _in_digits(text)
    afternoon = {str(int(hour) + 12): "" for hour in _AFTERNOON.findall(text)}
    return afternoon | _read(_GROUPED.sub("", text)) | _read(text)


def _read(text: str) -> dict[str, str]:
    """Each number, with how it was written if a word such as "million" stands behind it."""
    text = re.sub(r"[^\x00-\x7f]", lambda m: str(unicodedata.decimal(m[0], m[0])), text)
    found: dict[str, str] = {}
    for number, scale, mega, alone in _SCALED.findall(text):
        written = _one_spelling(number or alone)
        if scale or mega:
            value = Decimal(written) * (_SCALES[scale.lower()] if scale else 10**6)
            found[_plain(value)] = written
        else:
            found[written] = ""
    return found


def _plain(value: Decimal) -> str:
    return f"{value.normalize():f}"


def _one_spelling(number: str) -> str:
    fraction = re.search(r"[.,](\d{1,2})$", number)
    whole = number[: fraction.start()] if fraction else number
    decimals = fraction[1].rstrip("0") if fraction else ""
    whole = re.sub(r"\D", "", whole).lstrip("0") or "0"
    return f"{whole}.{decimals}" if decimals else whole


def _in_digits(text: str) -> str:
    """The text with its English number words as digits: "within 21 days"."""
    return _SPELLED_OUT.sub(lambda match: _value_of(match[0]), text)


def _value_of(phrase: str) -> str:
    """ "two crore fifty lakh" is 25000000. Words that make no number together stay apart."""
    done: list[Decimal] = []
    total = part = Decimal(0)
    smallest = None  # the last scale: after a lakh there can be a thousand, but no crore
    for word in re.findall(r"[a-z]+", phrase.lower()):
        if word == "half":
            part += Decimal("0.5")
        elif word == "hundred":
            if part >= 100:  # "two hundred two hundred": the first one was complete
                done.append(total + part // 100 * 100)
                total, part, smallest = Decimal(0), part % 100, None
            part = (part or 1) * 100
        elif word in _BIG_WORDS:
            scale = _BIG_WORDS[word]
            if smallest and scale >= smallest:
                done.append(total)
                total = Decimal(0)
            total, part, smallest = total + (part or 1) * scale, Decimal(0), scale
        elif word in _WORDS:
            number = _WORDS[word]
            room = part % 100 == 0 or (part % 10 == 0 and part % 100 > 10 and number < 10)
            if not room:
                done.append(total + part)
                total, part, smallest = Decimal(0), Decimal(0), None
            part += number
    return " ".join(_plain(number) for number in [*done, total + part])


def _durations(text: str) -> set[tuple[str, tuple[str, Decimal]]]:
    """Each number with a unit of time, and how long that is. A month is not a number of days."""
    found = set()
    for number, unit in _DURATION.findall(_in_digits(text)):
        spelling, unit = _one_spelling(number), unit.lower()
        family = "months" if unit in _MONTHS else "minutes"
        found.add((spelling, (family, Decimal(spelling) * (_MINUTES | _MONTHS)[unit])))
    return found
