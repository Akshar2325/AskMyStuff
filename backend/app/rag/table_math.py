"""Exact sums over the rows of a table. A language model adds up only the rows it sees, and it adds
them up badly."""

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass, field
from decimal import Decimal, localcontext

OPERATIONS = ("sum", "average", "min", "max", "count")
MAX_GROUPS = 60

_SIGNS = "$€£¥₹₩₽₺₫฿₪₴₦"
_CODES = "INR|USD|EUR|GBP|JPY|CNY|AUD|CAD|CHF|AED|SGD|NZD|ZAR|BRL|MXN|SEK|NOK|DKK|PLN|Rs"
_CURRENCY = rf"(?:[A-Z]{{0,2}}[{_SIGNS}]|(?:{_CODES})\b\.?)"
_AROUND = re.compile(rf"^({_CURRENCY})?\s*(.*?)\s*({_CURRENCY})?$", re.I | re.S)
_CORE = re.compile(r"\d(?:[\d.,'’ ]*\d)?")
_LAKHS_FOR = {"₹", "RS", "INR"}
# A row that adds up the ones above it. With it, every total would count twice.
_TOTAL = re.compile(
    r"(?:(?:grand|sub|net|overall|running)[\s-]*)?totals?|sum|summe|(?:gesamt|zwischen)summe|gesamt"
    r"|insgesamt|total(?:e|es|en)?(?: g[eé]n[eé]ral)?|somme|suma|totaal|subtotaal|soma|कुल|योग|जोड़"
    r"|કુલ|સરવાળો|合计|总计|小计|合計|総計|小計|计|計",
    re.I,
)


@dataclass
class Number:
    value: Decimal
    unit: str  # "%", a currency, or empty


def read_number(text: str, comma: bool = False) -> Number | None:
    """1,234.56 and 1.234,56 and ₹12,34,567/- and (500) and 5%. None if it is anything else.

    `comma` says how to read "1,234" or "1.234", which can be either: with a comma for decimals.
    """
    parts = _split(text)
    if not parts:
        return None
    core, negative, unit = parts
    value = _value(core, comma)
    if value is None:
        return None
    if unit == "%":
        value /= 100
    return Number(-value if negative else value, unit)


def _split(text: str) -> tuple[str, bool, str] | None:
    """The digits, if they are negative, and the unit."""
    if len(text) > 60 or not any(char.isdigit() for char in text):
        return None
    text = "".join(str(unicodedata.decimal(c, c)) for c in text)
    text = re.sub(r"[\u00a0\u2007\u2009\u202f]", " ", text).replace("\u2212", "-").strip()
    text = re.sub(r"/-$", "", text)
    negative, unit = False, ""
    for _ in range(3):  # signs, brackets and the currency can stand in any order
        before = text
        if text.startswith("(") and text.endswith(")"):
            negative, text = True, text[1:-1].strip()
        if text[:1] in "+-" and text[1:2] != text[:1]:
            negative, text = negative or text[0] == "-", text[1:].strip()
        elif text.endswith("-"):
            negative, text = True, text[:-1].strip()
        if text.endswith("%") or text.startswith("%"):
            unit, text = "%", text.strip("% ")
        elif (match := _AROUND.match(text)) and (found := match[1] or match[3]):
            unit, text = found.rstrip(".").upper(), match[2]
        if text == before:
            break
    return (text, negative, unit) if _CORE.fullmatch(text) else None


def _value(core: str, comma: bool) -> Decimal | None:
    if re.search(r"[ '’]", core):
        if not re.fullmatch(r"\d{1,3}(?:[ '’]\d{3})+(?:[.,]\d+)?", core):
            return None
        core = re.sub(r"[ '’]", "", core)
        return Decimal(core.replace(",", "."))
    point = _point(core) or ("," if comma else ".")
    whole, _, fraction = core.partition(point) if core.count(point) == 1 else (core, "", "")
    other = "." if point == "," else ","
    if other in fraction or point in whole:
        return None
    if other in whole and not re.fullmatch(
        rf"\d{{1,3}}(?:\{other}\d{{2,3}})*\{other}\d{{3}}", whole
    ):
        return None
    return Decimal(whole.replace(other, "") + (f".{fraction}" if fraction else ""))


def _point(core: str) -> str | None:
    """What stands before the decimals, as far as this number alone can say."""
    dots, commas = core.count("."), core.count(",")
    if dots and commas:
        return "." if core.rfind(".") > core.rfind(",") else ","
    if not dots and not commas:
        return None
    sign = "." if dots else ","
    if dots + commas > 1:
        return "," if dots else "."
    whole, _, rest = core.partition(sign)
    if len(rest) != 3 or len(whole) > 3 or whole == "0":
        return sign
    return None


def uses_comma(texts: Iterable[str]) -> bool:
    """If the numbers of a column have a comma before their decimals. Most of them decide."""
    votes = {".": 0, ",": 0}
    for text in texts:
        if (parts := _split(text)) and (point := _point(parts[0])):
            votes[point] += 1
    return votes[","] > votes["."]


def is_total(cells: Iterable[str]) -> bool:
    return any(_TOTAL.fullmatch(cell.strip(" :*")) for cell in cells if len(cell) < 40)


# --- over the rows of a table --------------------------------------------------------------


@dataclass
class Group:
    name: str | None
    unit: str
    value: Decimal | str
    rows: int
    at: int | None = None  # the row with the lowest or the highest


@dataclass
class Answer:
    groups: list[Group] = field(default_factory=list)
    used: list[int] = field(default_factory=list)  # the numbers of the rows
    skipped: list[int] = field(default_factory=list)  # with something else than a number
    empty: int = 0
    totals: list[int] = field(default_factory=list)  # rows that are a total themselves
    loose: bool = False  # no cell was the wanted value, some only had it inside
    more_groups: int = 0


Rows = Iterable[tuple[int, list]]


def shown(cell) -> str:
    return cell if isinstance(cell, str) else cell[0]


def _same(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def calculate(
    rows: Rows,
    column: int,
    operation: str,
    where: tuple[int, str] | None = None,
    group_by: int | None = None,
) -> Answer:
    answer = Answer()
    exact, loose = [], []
    for number, cells in rows:
        texts = [shown(cell) for cell in cells]
        if is_total(texts):
            answer.totals.append(number)
            continue
        found = (number, cells[column], texts[group_by] if group_by is not None else None)
        if where is None:
            exact.append(found)
            continue
        have, wanted = _same(texts[where[0]]), _same(where[1])
        if have == wanted or _equal(have, wanted):
            exact.append(found)
        elif wanted and wanted in have:
            loose.append(found)
    answer.loose = not exact and bool(loose)
    chosen = exact or loose
    comma = uses_comma(cell for _, cell, _ in chosen if isinstance(cell, str))

    values: dict[tuple[str | None, str], list] = {}
    names: dict[str, str] = {}  # the first spelling of each group
    for number, cell, group in chosen:
        text = shown(cell)
        if not text:
            answer.empty += 1
            continue
        found = Number(Decimal(1), "") if operation == "count" else _read(cell, comma, operation)
        if found is None:
            answer.skipped.append(number)
            continue
        if group is not None:
            group = names.setdefault(_same(group), group or "(empty)")
        values.setdefault((group, found.unit), []).append((found.value, number))
        answer.used.append(number)
    _without_bare(values)
    for (group, unit), pairs in list(values.items())[:MAX_GROUPS]:
        value = _work_out([value for value, _ in pairs], operation)
        at = next(n for v, n in pairs if v == value) if operation in ("min", "max") else None
        answer.groups.append(Group(group, unit, value, len(pairs), at))
    answer.more_groups = max(0, len(values) - MAX_GROUPS)
    return answer


def _equal(one: str, other: str) -> bool:
    a, b = read_number(one), read_number(other)
    return bool(a and b and a.value == b.value)


def _read(cell, comma: bool, operation: str) -> Number | None:
    if isinstance(cell, str):
        found = read_number(cell, comma)
    else:  # what is shown can be rounded, so the exact value counts
        found = read_number(cell[0])
        try:
            found = Number(Decimal(cell[1]), found.unit if found else "")
        except ArithmeticError:
            found = None
    if found is None and operation in ("min", "max"):
        exact = cell if isinstance(cell, str) else cell[1]
        if re.match(r"\d{4}-\d\d-\d\d", exact):  # the first or the last date
            return Number(exact.replace("T", " "), "date")  # type: ignore[arg-type]
    return found


def _without_bare(values: dict) -> None:
    """ "1,200" between amounts in ₹ is ₹ too. With two currencies nobody can tell."""
    for group in {group for group, _ in values}:
        units = [unit for name, unit in values if name == group and unit not in ("", "date")]
        if len(units) == 1 and units[0] != "%" and (group, "") in values:
            values[group, units[0]] += values.pop((group, ""))


def _work_out(values: list, operation: str) -> Decimal | str:
    if operation == "count":
        return Decimal(len(values))
    if operation in ("min", "max"):
        return min(values) if operation == "min" else max(values)
    with localcontext(prec=60):
        total = sum(values, Decimal(0))
        return total if operation == "sum" else total / len(values)


def show(value: Decimal | str, unit: str) -> str:
    """The way people write it: 12,34,567.50 with ₹, 1,234,567.5 otherwise."""
    if isinstance(value, str):
        return value
    if unit == "%":
        value *= 100
    text = f"{round(value, 6):f}"
    whole, _, fraction = text.lstrip("-").partition(".")
    fraction = fraction.rstrip("0")
    if len(fraction) == 1 and unit not in ("", "%"):
        fraction += "0"
    if unit in _LAKHS_FOR and len(whole) > 3:
        head = re.sub(r"(?<=\d)(?=(?:\d\d)+$)", ",", whole[:-3])
        whole = f"{head},{whole[-3:]}"
    else:
        whole = f"{int(whole):,}"
    digits = f"{whole}.{fraction}" if fraction else whole
    minus = "-" if value < 0 else ""
    if unit == "%":
        return f"{minus}{digits}%"
    if not unit:
        return minus + digits
    unit = unit.replace("RS", "Rs")
    return f"{minus}{unit}{digits}" if unit[-1] in _SIGNS else f"{minus}{unit} {digits}"
