"""Excel and CSV files to rows that keep their number, and rows to passages.

Only values are read. A formula gives the result that was saved with it, and macros are never
looked at.
"""

import csv
import datetime as dt
import io
import re
import time
import warnings
import zipfile
from collections import Counter
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field

from app.ingestion.cell_format import plain, show_date, show_number
from app.ingestion.chunk import TARGET_TOKENS, ChunkDraft
from app.ingestion.errors import UnreadableFile
from app.rag.table_math import read_number, shown
from app.rag.text import token_estimate

# Rows for totals, and rows for search. Each passage costs a vector, and a total does not need one.
MAX_ROWS = 50_000
MAX_FILLED = 200_000  # cells that merged ones are written into
READ_SECONDS = 50  # a slow server reads fewer rows and says so, instead of giving up on the file
MAX_CELLS = 300_000
MAX_SEARCHED = 5_000
MAX_PASSAGES = 400
MAX_COLUMNS = 200
MAX_SHEETS = 50
MAX_CELL = 2_000
MAX_LINE = 6_000
ROWS_IN_PART = 500  # stored together, so that a total never needs all rows in memory
HEADER_WITHIN = 20
MAX_MERGED = 20_000

NO_RESULTS = (
    "Some formulas in this file have no saved result, so those cells are empty here. "
    "Open it in Excel, save it, and upload it again."
)

# A cell is what people see. A number that is shown rounded, or a date, has its exact value too.
Cell = str | list[str]
Row = tuple[int, list[Cell]]


@dataclass
class Sheet:
    name: str  # empty for CSV
    header: list[str]  # "Column B" for one that has no name
    rows: list[Row]
    before: list[Row] = field(default_factory=list)  # titles and remarks above the header


@dataclass
class Tables:
    sheets: list[Sheet]
    note: str | None


@dataclass
class _Raw:
    name: str
    rows: list[tuple[int, dict[int, Cell]]]
    # First row, last row, first column, last column.
    merged: list[tuple[int, int, int, int]] = field(default_factory=list)


class _Room:
    """What still fits, for all sheets of a file together."""

    def __init__(self) -> None:
        self.rows, self.cells, self.full = MAX_ROWS, MAX_CELLS, False
        self.ends = time.monotonic() + READ_SECONDS

    def take(self, cells: int) -> bool:
        if self.rows < 1 or self.cells < cells or time.monotonic() > self.ends:
            self.full = True
            return False
        self.rows -= 1
        self.cells -= cells
        return True


def read_xlsx(data: bytes) -> Tables:
    import openpyxl  # only here, because it takes memory that most files never need

    room, raw, formulas = _Room(), [], False
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # styles and dates it does not know
            book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    for sheet in book.worksheets[:MAX_SHEETS]:
                        merged, unsaved = _look_through(archive, sheet._worksheet_path)
                        formulas = formulas or unsaved
                        rows = _filled(_xlsx_rows(sheet), room)
                        raw.append(_Raw(sheet.title, list(rows), merged))
            finally:
                book.close()
    except UnreadableFile:
        raise
    except Exception as exc:  # a damaged file raises many kinds of error
        raise UnreadableFile("This Excel file is damaged and cannot be opened.") from exc
    return _finish(raw, room, NO_RESULTS if formulas else None)


def _xlsx_rows(sheet) -> Iterator[tuple[int, dict[int, Cell]]]:
    sheet.reset_dimensions()  # a file can claim any size
    blank = None
    for number, row in enumerate(sheet.iter_rows(max_col=MAX_COLUMNS), start=1):
        if row is blank:  # one row far down has a million of these above it, all the same object
            continue
        cells = {}
        for column, cell in enumerate(row):
            if cell.value is not None and (shown := _cell(cell.value, cell.number_format)):
                cells[column] = shown
        if cells:
            yield number, cells
        else:
            blank = row


_MERGED = re.compile(rb'<(?:\w+:)?mergeCell\s[^>]*?ref="([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)"')
# A program that writes a formula without working it out leaves the value empty.
_UNSAVED = re.compile(rb"</f><v\s*/>|</f><v></v>|</f></c>")


def _look_through(archive: zipfile.ZipFile, path: str) -> tuple[list, bool]:
    """Two things that openpyxl does not say when it reads row by row: merged cells, and formulas
    without a result."""
    merged, unsaved, rest = [], False, b""
    with archive.open(path) as source:
        while part := source.read(1024 * 1024):
            text = rest + part
            unsaved = unsaved or bool(_UNSAVED.search(text))
            end = 0
            for match in _MERGED.finditer(text):
                end = match.end()
                if len(merged) < MAX_MERGED:
                    left, top, right, bottom = match.groups()
                    merged.append((int(top), int(bottom), _column(left), _column(right)))
            rest = text[max(end, len(text) - 200) :]
    return merged, unsaved


def _column(letters: bytes) -> int:
    number = 0
    for letter in letters:
        number = number * 26 + letter - 64
    return number - 1


def letters(column: int) -> str:
    name = ""
    column += 1
    while column:
        column, rest = divmod(column - 1, 26)
        name = chr(65 + rest) + name
    return name


def read_xls(data: bytes) -> Tables:
    import xlrd

    room, raw = _Room(), []
    try:
        # The log would print names from the file.
        book = xlrd.open_workbook(
            file_contents=data, formatting_info=True, on_demand=True, logfile=io.StringIO()
        )
        for index in range(min(book.nsheets, MAX_SHEETS)):
            sheet = book.sheet_by_index(index)
            merged = [
                (top + 1, bottom, left, right - 1)
                for top, bottom, left, right in sheet.merged_cells[:MAX_MERGED]
            ]
            raw.append(_Raw(sheet.name, list(_filled(_xls_rows(book, sheet), room)), merged))
            book.unload_sheet(index)
    except Exception as exc:
        if "encrypted" in str(exc).lower():
            raise UnreadableFile(
                "This file is password protected. Remove the password and upload it again."
            ) from exc
        raise UnreadableFile("This Excel file is damaged and cannot be opened.") from exc
    return _finish(raw, room, None)


def _xls_rows(book, sheet) -> Iterator[tuple[int, dict[int, Cell]]]:
    import xlrd

    for index in range(sheet.nrows):
        cells = {}
        for column in range(min(sheet.row_len(index), MAX_COLUMNS)):
            kind, value = sheet.cell_type(index, column), sheet.cell_value(index, column)
            code = None
            if kind in (xlrd.XL_CELL_NUMBER, xlrd.XL_CELL_DATE):
                style = book.xf_list[sheet.cell_xf_index(index, column)]
                code = book.format_map[style.format_key].format_str
            if kind == xlrd.XL_CELL_DATE:
                try:
                    value = xlrd.xldate_as_datetime(value, book.datemode)
                    if value.year < 1900:
                        value = value.time()
                except (ValueError, OverflowError, xlrd.XLDateError):
                    kind = xlrd.XL_CELL_NUMBER
            if kind == xlrd.XL_CELL_BOOLEAN:
                value = bool(value)
            elif kind == xlrd.XL_CELL_ERROR:
                value = xlrd.error_text_from_code.get(value, "#N/A")
            elif kind == xlrd.XL_CELL_NUMBER and float(value).is_integer():
                value = int(value)
            if kind not in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK) and (
                shown := _cell(value, code)
            ):
                cells[column] = shown
        yield index + 1, cells


def read_csv(data: bytes, separator: str | None = None) -> Tables:
    text = _decode(data)
    first, _, rest = text.partition("\n")
    if match := re.fullmatch(r"\s*sep=(.)\s*", first):  # a line that only Excel understands
        separator, text = match[1], rest
        start = 2
    else:
        start = 1
    room = _Room()
    csv.field_size_limit(1024 * 1024)
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=separator or _separator(text))
    lines = (
        (number, {i: cell for i, value in enumerate(row[:MAX_COLUMNS]) if (cell := _text(value))})
        for number, row in enumerate(reader, start=start)
    )
    try:
        raw = _Raw("", list(_filled(lines, room)))
    except csv.Error as exc:
        raise UnreadableFile("This table is damaged and cannot be read.") from exc
    return _finish([raw], room, None)


def _decode(data: bytes) -> str:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = data.decode("utf-16", errors="replace")
    elif b"\x00" in data[:1000]:  # UTF-16 without its mark: every second byte of Latin text is zero
        kind = "utf-16-be" if data[:1] == b"\x00" else "utf-16-le"
        text = data.decode(kind, errors="replace")
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252", errors="replace")
    return text.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")


def _separator(text: str) -> str:
    """The one that cuts most lines at the start into the same number of cells."""
    sample = text[:50_000].splitlines()[:50]

    def fits(separator: str) -> tuple[int, int]:
        try:
            counts = Counter(len(row) for row in csv.reader(sample, delimiter=separator) if row)
        except csv.Error:
            return 0, 0
        wide = {cells: lines for cells, lines in counts.items() if cells > 1}
        if not wide:
            return 0, 0
        cells, lines = max(wide.items(), key=lambda item: (item[1], item[0]))
        return lines, cells

    return max(",;\t|", key=fits)


# --- cells ---------------------------------------------------------------------------------


def _text(value: str) -> str:
    text = " ".join(value.split())
    return text if len(text) <= MAX_CELL else text[: MAX_CELL - 1] + "…"


def _cell(value, code: str | None) -> Cell:
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int | float):
        shown, exact = show_number(value, code), plain(value)
        return shown if shown == exact and exact.isdigit() else [shown, exact]
    if isinstance(value, dt.datetime | dt.date | dt.time | dt.timedelta):
        shown = show_date(value, code)
        exact = value.isoformat() if isinstance(value, dt.date) else shown
        exact = exact.removesuffix("T00:00:00")
        return shown if shown == exact else [shown, exact]
    return _text(str(value))


def _is_words(cell: Cell) -> bool:
    """True for a name of a column. A year is one too, any other number or date is not."""
    if isinstance(cell, list):
        return bool(re.fullmatch(r"(19|20)\d\d", cell[0]))
    if re.fullmatch(r"(19|20)\d\d", cell):
        return True
    return read_number(cell) is None and not re.match(r"\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}", cell)


# --- sheets --------------------------------------------------------------------------------


def _filled(
    rows: Iterable[tuple[int, dict[int, Cell]]], room: _Room
) -> Iterator[tuple[int, dict[int, Cell]]]:
    for number, cells in rows:
        if not cells:
            continue
        if not room.take(len(cells)):
            return
        yield number, cells


def _finish(raw: list[_Raw], room: _Room, note: str | None) -> Tables:
    sheets = [sheet for one in raw if (sheet := _sheet(one))]
    count = sum(len(sheet.rows) for sheet in sheets)
    if room.full:  # this matters more than a formula, because every total is only a part then
        note = f"Only the first {count} rows of this file were read. It has more."
    return Tables(sheets, note)


def _sheet(raw: _Raw) -> Sheet | None:
    if not raw.rows:
        return None
    _fill_merged(raw)
    columns = sorted({column for _, cells in raw.rows for column in cells})
    at, deep = _find_header(raw.rows)

    def line(row: tuple[int, dict[int, Cell]]) -> Row:
        cells = (row[1].get(column, "") for column in columns)
        return row[0], ["" if isinstance(cell, _Spread) else cell for cell in cells]

    if at is None:
        return Sheet(_name(raw.name), _names([], columns), [line(row) for row in raw.rows])
    names = _names([raw.rows[at + i][1] for i in range(deep)], columns)
    title = raw.rows[at][1]
    # Long tables repeat their header on each printed page.
    rows = [line(row) for row in raw.rows[at + deep :] if row[1] != title]
    return Sheet(_name(raw.name), names, rows, [line(row) for row in raw.rows[:at]])


def _name(name: str) -> str:
    return " ".join(name.replace(" > ", " - ").split())


def _fill_merged(raw: _Raw) -> None:
    """A label over several rows counts for each of them. A number does not, or a total would count
    it several times."""
    if not raw.merged:
        return
    by_number = dict(raw.rows)
    left_over = MAX_FILLED  # for all together, because they may lie on top of each other
    for top, bottom, left, _ in raw.merged:
        value = by_number.get(top, {}).get(left)
        if bottom == top or not isinstance(value, str) or read_number(value) is not None:
            continue
        last = min(bottom, top + left_over)
        left_over -= last - top
        for number in range(top + 1, last + 1):
            if number in by_number:
                by_number[number].setdefault(left, value)
    first = {row[0] for row in raw.rows[:HEADER_WITHIN]}
    for top, _, left, right in raw.merged[: MAX_FILLED // MAX_COLUMNS]:
        # To the right only near the top, where a title stands over several columns.
        cells = by_number.get(top, {})
        if top in first and left in cells and right < MAX_COLUMNS:
            # Marked, because this is no value of its own.
            for column in range(left + 1, right + 1):
                cells.setdefault(column, _Spread(shown(cells[left])))


class _Spread(str):
    """A title that was merged over this column too."""


def _find_header(rows: list[tuple[int, dict[int, Cell]]]) -> tuple[int | None, int]:
    """Where the names of the columns are and how many rows they take, or None if there are none."""
    top = rows[:HEADER_WITHIN]
    own = [sum(not isinstance(cell, _Spread) for cell in cells.values()) for _, cells in top]
    wide = max(own)
    for index, (_, cells) in enumerate(top):
        if own[index] < max(2 if wide > 1 else 1, wide * 0.6):
            continue
        # Two rows of names, such as "Q1" over "Jan", "Feb" and "Mar".
        above = index - 1
        if above >= 0 and any(isinstance(c, _Spread) for c in top[above][1].values()):
            group = top[above][1]
            grouped = (
                len(set(map(shown, group.values()))) > 1 and top[above][0] + 1 == top[index][0]
            )
            if grouped and all(map(_is_words, cells.values())) and index + 1 < len(rows):
                return above, 2
        if index + 1 == len(rows) or not all(map(_is_words, cells.values())):
            return None, 0
        if wide == 1 and all(map(_is_words, rows[index + 1][1].values())):
            return None, 0  # one column of words is a list, and its first line is not a name
        if any(isinstance(cell, _Spread) for cell in cells.values()):
            below = rows[index + 1][1]
            under = {c for c, cell in cells.items() if isinstance(cell, _Spread)}
            under |= {c - 1 for c in under}
            alone = all(c in under or below[c] == cells.get(c) for c in below)
            if alone and all(map(_is_words, below.values())) and index + 2 < len(rows):
                return index, 2
        return index, 1
    return None, 0


def _names(header: list[dict[int, Cell]], columns: list[int]) -> list[str]:
    names: list[str] = []
    for column in columns:
        parts = dict.fromkeys(shown(cells[column]) for cells in header if column in cells)
        name = " ".join(parts)[:100] or f"Column {letters(column)}"
        same = sum(re.sub(r" \(\d+\)$", "", known) == name for known in names)
        names.append(f"{name} ({same + 1})" if same else name)
    return names


# --- passages ------------------------------------------------------------------------------


def place(sheet: str, first: int, last: int) -> str:
    """ "Rent, rows 12-20". The website says it in the language of the page: citationPlace in
    lib/citations.ts reads this again."""
    rows = f"rows {first}-{last}" if last > first else f"row {first}"
    return f"{sheet}, {rows}" if sheet else rows


def row_line(header: list[str] | None, cells: list[Cell]) -> str:
    """A row that makes sense alone, so that a quote of it does too. A row above the header has no
    names."""
    names = header or [""] * len(cells)
    values = [(name, shown(cell)) for name, cell in zip(names, cells, strict=True)]
    text = " | ".join(f"{name}: {value}" if name else value for name, value in values if value)
    return text if len(text) <= MAX_LINE else text[: MAX_LINE - 1] + "…"


def make_table_chunks(tables: Tables) -> list[ChunkDraft]:
    """Rows in groups. What does not fit into the search is still there for totals."""
    chunks: list[ChunkDraft] = []
    left, everything = MAX_SEARCHED, 0
    for sheet in tables.sheets:
        everything += len(sheet.rows)
        for header, rows in ((None, sheet.before), (sheet.header, sheet.rows)):
            for group in _groups(header, rows[: max(left, 0)]):
                if len(chunks) == MAX_PASSAGES:
                    break
                left -= len(group)
                first, last = group[0][0], group[-1][0]
                text = "\n".join(line for _, line in group)
                chunks.append(ChunkDraft(text, place(sheet.name, first, last), first, last))
    searched = sum(chunk.content.count("\n") + 1 for chunk in chunks)
    searched -= sum(len(sheet.before) for sheet in tables.sheets)
    if searched < everything and not tables.note:
        tables.note = (
            f"Search covers the first {max(searched, 0)} of {everything} rows. "
            "Totals use all of them."
        )
    return chunks


def _groups(header: list[str] | None, rows: list[Row]) -> Iterator[list[tuple[int, str]]]:
    group: list[tuple[int, str]] = []
    size = 0
    for number, cells in rows:
        line = row_line(header, cells)
        cost = token_estimate(line)
        if group and size + cost > TARGET_TOKENS:
            yield group
            group, size = [], 0
        group.append((number, line))
        size += cost
    if group:
        yield group


def make_table_tree(tables: Tables) -> list[dict]:
    """One entry for each sheet, with its rows as the "pages" and the names of its columns."""
    return [
        {
            "title": sheet.name,
            "page_start": (sheet.before or sheet.rows)[0][0],
            "page_end": (sheet.rows or sheet.before)[-1][0],
            "children": [],
            "columns": sheet.header,
            "rows": len(sheet.rows),
        }
        for sheet in tables.sheets
    ]
