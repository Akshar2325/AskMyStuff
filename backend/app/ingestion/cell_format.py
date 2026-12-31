"""A number or a date from a spreadsheet as people see it there: 0.05 is "5%", 46113 is a date."""

import datetime as dt
import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

# Quoted words, a sign after a backslash, a sign to skip, a sign to repeat, and [parts in brackets].
_PIECE = re.compile(r'"([^"]*)"|\\(.)|_(.)|\*(.)|\[([^\]]*)\]')
_DIGITS = re.compile(r"[#0?][#0?,.]*")
_CONDITION = re.compile(r"^(<=|>=|<>|<|>|=)\s*(-?\d+(?:\.\d+)?)$")
_TEST = {
    "<": lambda a, b: a < b,
    ">": lambda a, b: a > b,
    "=": lambda a, b: a == b,
    "<=": lambda a, b: a <= b,
    ">=": lambda a, b: a >= b,
    "<>": lambda a, b: a != b,
}
MAX_DECIMALS = 10


def plain(value: int | float) -> str:
    """Every digit that counts and no more: 0.1 + 0.2 is stored as 0.30000000000000004."""
    if isinstance(value, int):
        return str(value)
    if value != value or value in (float("inf"), float("-inf")):
        return ""
    number = Decimal(f"{value:.15g}")
    return f"{number:f}" if -12 < number.adjusted() < 21 else f"{number:E}"


def show_number(value: int | float, code: str | None) -> str:
    code = (code or "").strip()
    text = plain(value)
    if not text or not code or code == "@" or "general" in code.lower():
        return text
    try:
        return _format(Decimal(text), code) or text
    except (InvalidOperation, ValueError):
        return text


def _format(number: Decimal, code: str) -> str:
    section, signed = _section(number, code)
    literal: list[str] = []
    indian = False

    def piece(match: re.Match[str]) -> str:
        """Takes what is not a digit out, and leaves a mark where it stood."""
        quoted, escaped, _, _, bracket = match.groups()
        if bracket is not None:  # [$₹-4009] is a currency, [Red] and [>5] are not shown
            text = bracket[1:].rsplit("-", 1)[0] if bracket.startswith("$") else ""
        else:
            text = quoted if quoted is not None else (escaped or "")
        if text == ",":  # "##\,##\,##0" is how Excel writes lakh and crore
            nonlocal indian
            indian = True
            return ""
        literal.append(text)
        return "\x01"

    marked = _PIECE.sub(piece, section)
    found = _DIGITS.search(marked)
    if found and ("/" in marked or re.search(r"E[+-]", marked)):
        return ""  # a fraction or a power of ten: the plain number says it better
    number *= Decimal(100) ** marked.count("%")
    digits = _digits(abs(number), found[0], indian) if found else ""
    before, after = (marked[: found.start()], marked[found.end() :]) if found else (marked, "")
    after = _DIGITS.sub("", after)
    words = iter(literal)
    text = re.sub("\x01", lambda _: next(words), before + "\x02" + after)
    minus = "-" if number < 0 and signed and digits.strip("0.,") else ""
    return " ".join((minus + text.replace("\x02", digits)).split())


def _section(number: Decimal, code: str) -> tuple[str, bool]:
    """The part of "positive;negative;zero" for this number, and if a minus has to be added."""
    sections = re.findall(r'(?:"[^"]*"|\\.|\[[^\]]*\]|[^;])+', code) or [code]
    for section in sections:
        for bracket in re.findall(r"\[([^\]]*)\]", section):
            if (test := _CONDITION.match(bracket)) and _TEST[test[1]](number, Decimal(test[2])):
                return section, True
    if any(_CONDITION.match(b) for s in sections for b in re.findall(r"\[([^\]]*)\]", s)):
        return sections[-1], True
    if number < 0 and len(sections) > 1:
        return sections[1], False
    if number == 0 and len(sections) > 2:
        return sections[2], True
    return sections[0], True


def _digits(number: Decimal, pattern: str, indian: bool) -> str:
    scaled = len(pattern) - len(pattern.rstrip(","))  # "0,," shows millions
    number /= Decimal(1000) ** scaled
    whole, _, fraction = pattern.rstrip(",").partition(".")
    fraction = re.sub(r"[^#0?]", "", fraction)[:MAX_DECIMALS]
    rounded = number.quantize(Decimal(1).scaleb(-len(fraction)), ROUND_HALF_UP)
    left, _, right = f"{rounded:f}".partition(".")
    left = left.zfill(whole.count("0"))
    if indian:
        left = _lakhs(left)
    elif "," in whole:
        left = f"{int(left):,}"
    needed = len(fraction.rstrip("#?"))
    while len(right) > needed and right.endswith("0"):
        right = right[:-1]
    return f"{left}.{right}" if right else left


def _lakhs(digits: str) -> str:
    head, tail = digits[:-3], digits[-3:]
    pairs = []
    while head:
        pairs.insert(0, head[-2:])
        head = head[:-2]
    return ",".join([*pairs, tail])


def show_date(value: dt.datetime | dt.date | dt.time | dt.timedelta, code: str | None) -> str:
    """With the month in words if the sheet has it so. Else 2026-04-01, because 01/04 is read as
    April in one country and as January in another, and the file does not say which."""
    if isinstance(value, dt.timedelta):
        minutes, seconds = divmod(round(value.total_seconds()), 60)
        hours, minutes = divmod(minutes, 60)
        return f"{hours}:{minutes:02}" + (f":{seconds:02}" if seconds else "")
    if isinstance(value, dt.time):
        return _time(value)
    pattern = re.sub(r'"[^"]*"|\[[^\]]*\]', "", code or "").lower()
    if "mmm" in pattern:
        month = f"{value:%B}" if "mmmm" in pattern else f"{value:%b}"
        parts = [str(value.day)] if "d" in pattern else []
        text = " ".join([*parts, month, *([str(value.year)] if "y" in pattern else [])])
    else:
        text = f"{value:%Y-%m-%d}"
    clock = value.time() if isinstance(value, dt.datetime) else dt.time()
    return f"{text} {_time(clock)}" if clock != dt.time() else text


def _time(value: dt.time) -> str:
    return f"{value:%H:%M:%S}" if value.second else f"{value:%H:%M}"
