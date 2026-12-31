"""Turn an uploaded file into text blocks that remember their page and heading level."""

import ctypes
import io
import re
import statistics
import zipfile
from dataclasses import dataclass, field

import docx
import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c

from app.core.errors import Values

PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
TXT = "text/plain"
MD = "text/markdown"
EXTENSIONS = {".pdf": PDF, ".docx": DOCX, ".txt": TXT, ".md": MD}

PART_CHARS = 3000
MAX_UNZIPPED = 100 * 1024 * 1024

_NUMBERED = re.compile(r"^(?:(?:chapter|section|part|article)\s+)?(\d+(?:\.\d+)*)[.):]?\s+\S", re.I)
# From Devanagari to Sinhala. Other scripts never get this far.
_SPACE_IN_INDIC = re.compile(r"(?<=[\u0900-\u0dff]) (?=\S)")
# A narrower gap is no space, as a share of the height of the line. In the files this was tried with
# gaps inside words were below 0.02 and spaces above 0.1.
MIN_SPACE = 0.06
MAX_SIGNS = 12  # more than one syllable is ever drawn with
_BULLET = re.compile(r"^\s*(?:[•◦▪*-]|\(?[a-z0-9]{1,2}[.)])\s+")


class UnreadableFile(Exception):
    """The file cannot be processed. The message is shown to the user and there is no retry.

    The code and the values are for an error that is answered at once, like those of AppError.
    """

    def __init__(self, message: str, code: str = "unreadable", values: Values | None = None):
        super().__init__(message)
        self.code = code
        self.values = values


@dataclass
class Block:
    text: str
    page: int
    level: int | None = None  # 1 to 6 for headings


@dataclass
class Parsed:
    blocks: list[Block]
    page_count: int
    paged: bool
    empty_pages: list[int] = field(default_factory=list)


def sniff_mime(data: bytes, extension: str) -> str:
    """Check the content itself, because a file name can say anything."""
    if data.startswith(b"%PDF-"):
        actual = PDF
    elif data.startswith(b"PK"):
        actual = _sniff_zip(data)
    else:
        actual = EXTENSIONS.get(extension) if extension in (".txt", ".md") else None
        try:
            if b"\x00" in data:
                actual = None
            data.decode("utf-8")
        except UnicodeDecodeError:
            actual = None
    if actual is None or actual != EXTENSIONS.get(extension):
        kind = extension[1:].upper()
        raise UnreadableFile(
            f"The content of this file is not a valid {kind}.", "bad_content", {"type": kind}
        )
    return actual


def _sniff_zip(data: bytes) -> str | None:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(item.file_size for item in archive.infolist()) > MAX_UNZIPPED:
                raise UnreadableFile("This file is too large once unpacked.", "too_large_unpacked")
            return DOCX if "word/document.xml" in archive.namelist() else None
    except zipfile.BadZipFile:
        return None


def parse(data: bytes, mime: str, max_pages: int) -> Parsed:
    if mime == PDF:
        return _parse_pdf(data, max_pages)
    if mime == DOCX:
        return _split_into_parts(_docx_blocks(data))
    text = data.decode("utf-8-sig")
    return _split_into_parts(_markdown_blocks(text) if mime == MD else _text_blocks(text))


# --- PDF ---------------------------------------------------------------------------------


@dataclass
class _Line:
    text: str
    size: float
    bold: bool
    top: float
    bottom: float


def _parse_pdf(data: bytes, max_pages: int) -> Parsed:
    try:
        pdf = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as exc:
        if "password" in str(exc).lower():
            raise UnreadableFile(
                "This PDF is password protected. Remove the password and upload it again."
            ) from exc
        raise UnreadableFile("This PDF is damaged and cannot be opened.") from exc
    try:
        if len(pdf) > max_pages:
            raise UnreadableFile(f"This PDF has {len(pdf)} pages. The limit is {max_pages}.")
        pages = [_pdf_lines(pdf[i]) for i in range(len(pdf))]
    finally:
        pdf.close()

    sizes = [
        line.size for lines in pages for line in lines for _ in range(len(line.text) // 20 + 1)
    ]
    body = statistics.median(sizes) if sizes else 0
    # Some files are bold from start to end, or their font says so. Then bold is not a heading.
    letters = sum(len(line.text) for lines in pages for line in lines)
    bold = sum(len(line.text) for lines in pages for line in lines if line.bold)
    if bold > letters / 2:
        for lines in pages:
            for line in lines:
                line.bold = False
    heading_sizes = sorted(
        {round(line.size) for lines in pages for line in lines if line.size >= body * 1.15},
        reverse=True,
    )
    blocks: list[Block] = []
    for number, lines in enumerate(pages, start=1):
        blocks += _pdf_blocks(lines, number, body, heading_sizes)
    empty = [n for n, lines in enumerate(pages, start=1) if not lines]
    return Parsed(blocks, len(pages), paged=True, empty_pages=empty)


def _pdf_lines(page: pdfium.PdfPage) -> list[_Line]:
    textpage = page.get_textpage()
    text = textpage.get_text_range()
    broken = _spaces_in_words(page, textpage, text)
    lines, index = [], 0
    for raw in text.split("\n"):
        stripped = raw.strip()
        if stripped:
            first = index + (len(raw) - len(raw.lstrip()))
            # The loose box covers the full line height, so "e" and "T" measure the same.
            _, bottom, _, top = textpage.get_charbox(first, loose=True)
            lines.append(
                _Line(
                    text=_without(raw, index, broken).strip() if broken else stripped,
                    size=pdfium_c.FPDFText_GetFontSize(textpage, first),
                    bold=pdfium_c.FPDFText_GetFontWeight(textpage, first) >= 600,
                    top=top,
                    bottom=bottom,
                )
            )
        index += len(raw) + 1
    return lines


def _without(raw: str, index: int, broken: set[int]) -> str:
    return "".join(char for i, char in enumerate(raw, start=index) if i not in broken)


def _spaces_in_words(page: pdfium.PdfPage, textpage: pdfium.PdfTextPage, text: str) -> set[int]:
    """Where pdfium put a space into a word of an Indian script.

    There, several signs often stand for one syllable, and the file gives the text of all of them to
    the first. pdfium skips the others and takes the room they fill for a space: "कि रा या". So this
    looks at what is drawn in that room. A space that people can see is much wider.
    """
    spaces = [
        match.start()
        for match in _SPACE_IN_INDIC.finditer(text)
        if pdfium_c.FPDFText_IsGenerated(textpage, match.start()) == 1
    ]
    if not spaces:
        return set()
    # The pieces of text on the page in the order they are drawn, so a skipped sign comes right
    # after the one that has its text. A dense page has thousands, so the buffers are used again.
    pieces = [
        pdfium_c.FPDFPage_GetObject(page, i) for i in range(pdfium_c.FPDFPage_CountObjects(page))
    ]
    order = {_address(piece): i for i, piece in enumerate(pieces)}
    left, low, right, high = (ctypes.c_float() for _ in range(4))
    x, y = ctypes.c_double(), ctypes.c_double()
    broken = set()
    for i in spaces:
        first = order.get(_address(pdfium_c.FPDFText_GetTextObject(textpage, i - 1)))
        after = order.get(_address(pdfium_c.FPDFText_GetTextObject(textpage, i + 1)))
        if first is None or after is None or not first < after <= first + MAX_SIGNS:
            continue
        _, bottom, _, top = textpage.get_charbox(i - 1, loose=True)
        pdfium_c.FPDFText_GetCharOrigin(textpage, i + 1, x, y)
        if not bottom - (top - bottom) / 4 < y.value < top:
            continue  # the next line
        end = 0.0
        for piece in pieces[first:after]:
            pdfium_c.FPDFPageObj_GetBounds(piece, left, low, right, high)
            end = max(end, right.value)
        # A letter can begin a little before its place, and a thin one like "।" well after it.
        pdfium_c.FPDFPageObj_GetBounds(pieces[after], left, low, right, high)
        if min(x.value, left.value) - end < (top - bottom) * MIN_SPACE:
            broken.add(i)
    return broken


def _address(piece) -> bytes:
    return bytes(piece)


def _pdf_blocks(
    lines: list[_Line], page: int, body: float, heading_sizes: list[int]
) -> list[Block]:
    blocks: list[Block] = []
    previous: _Line | None = None
    for line in lines:
        level = _pdf_heading_level(line, body, heading_sizes)
        gap = previous.bottom - line.top if previous else 0
        joins = (
            blocks
            and previous
            and level is None
            and blocks[-1].level is None
            and gap < line.size * 0.7
            and not _BULLET.match(line.text)
        )
        if joins:
            # pdfium marks a word split across two lines with U+FFFE.
            if blocks[-1].text.endswith("\ufffe"):
                blocks[-1].text = blocks[-1].text[:-1] + line.text
            else:
                blocks[-1].text += " " + line.text
        else:
            blocks.append(Block(line.text, page, level))
        previous = line
    return blocks


def _pdf_heading_level(line: _Line, body: float, heading_sizes: list[int]) -> int | None:
    if len(line.text) > 120 or line.text.endswith((".", ",", ";")) or len(line.text) < 3:
        return None
    if line.size >= body * 1.15:
        return min(heading_sizes.index(round(line.size)) + 1, 6) if heading_sizes else 1
    if line.bold and line.size >= body * 0.98 and len(line.text) < 80:
        return min(len(heading_sizes) + 1, 6)
    return None


# --- DOCX, Markdown and text ---------------------------------------------------------------


def _docx_blocks(data: bytes) -> list[Block]:
    try:
        document = docx.Document(io.BytesIO(data))
    except Exception as exc:  # python-docx raises many kinds of error for damaged files
        raise UnreadableFile("This Word file is damaged and cannot be opened.") from exc
    blocks = []
    for item in document.iter_inner_content():
        if isinstance(item, docx.table.Table):
            rows = [" | ".join(cell.text.strip() for cell in row.cells) for row in item.rows]
            blocks.append(Block("\n".join(rows), 1))
            continue
        text = item.text.strip()
        if not text:
            continue
        style = item.style.name if item.style else ""
        if style == "Title":
            blocks.append(Block(text, 1, 1))
        elif match := re.match(r"Heading (\d)", style):
            blocks.append(Block(text, 1, min(int(match[1]), 6)))
        else:
            blocks.append(Block(text, 1))
    return blocks


def _markdown_blocks(text: str) -> list[Block]:
    blocks: list[Block] = []
    paragraph: list[str] = []
    in_code = False

    def flush() -> None:
        if paragraph:
            blocks.append(Block("\n".join(paragraph).strip(), 1))
            paragraph.clear()

    for line in text.splitlines():
        if line.strip().startswith("```"):
            in_code = not in_code
            paragraph.append(line)
        elif not in_code and (match := re.match(r"^(#{1,6})\s+(.+?)\s*#*$", line)):
            flush()
            blocks.append(Block(match[2], 1, len(match[1])))
        elif not in_code and not line.strip():
            flush()
        else:
            paragraph.append(line)
    flush()
    return [b for b in blocks if b.text]


def _text_blocks(text: str) -> list[Block]:
    blocks = []
    for paragraph in re.split(r"\n\s*\n", text):
        paragraph = paragraph.strip()
        if not paragraph:
            continue
        one_line = "\n" not in paragraph and len(paragraph) < 80
        if one_line and not paragraph.endswith((".", ",", ";", ":")):
            if match := _NUMBERED.match(paragraph):
                blocks.append(Block(paragraph, 1, min(match[1].count(".") + 1, 6)))
                continue
            if paragraph.isupper():
                blocks.append(Block(paragraph, 1, 1))
                continue
        blocks.append(Block(paragraph, 1))
    return blocks


def _split_into_parts(blocks: list[Block]) -> Parsed:
    """Files without pages are read in parts of a few thousand characters."""
    part, size = 1, 0
    for block in blocks:
        if size and size + len(block.text) > PART_CHARS:
            part, size = part + 1, 0
        block.page = part
        size += len(block.text)
    return Parsed(blocks, part, paged=False)
