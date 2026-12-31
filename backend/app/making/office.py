"""Word, Excel and CSV files from the data of tree.py."""

import csv
import io
import re

import docx
import xlsxwriter
from docx.enum.text import WD_BREAK
from docx.shared import Cm, Pt, RGBColor

from app.core.errors import AppError
from app.making.tree import Node, plain

_NUMBER = re.compile(r"-?(?:\d{1,3}(?:,\d{3})+|\d{1,15})(?:\.\d{1,10})?")
MAX_ROWS = 5000


# --- Word ---


def to_docx(entry: dict, blocks: list[Node], pictures: dict[int, bytes], words: tuple) -> bytes:
    file = docx.Document()
    file.core_properties.author, file.core_properties.title = "AskMyStuff", entry["title"]
    file.core_properties.comments = ""
    file.styles["Normal"].font.size = Pt(11)
    file.add_heading(entry["title"], 0)
    _blocks(file, blocks, pictures)
    if entry["sources"]:
        file.add_heading(words[0], 1)
        for source in entry["sources"]:
            file.add_paragraph(f"[{source['number']}] {source['place']}")
    foot = file.sections[0].footer.paragraphs[0].add_run(words[3])
    foot.font.size, foot.font.color.rgb = Pt(8), RGBColor(0x5D, 0x64, 0x73)
    out = io.BytesIO()
    file.save(out)
    return out.getvalue()


def _blocks(file, blocks: list[Node], pictures: dict[int, bytes], depth: int = 0) -> None:
    for block in blocks:
        match block["kind"]:
            case "heading":
                _say(file.add_heading("", min(block["level"], 4)), block["words"])
            case "paragraph":
                _say(file.add_paragraph(), block["words"])
            case "list":
                name = "List Number" if block["ordered"] else "List Bullet"
                style = f"{name} {depth + 1}" if 0 < depth < 3 else name
                for item in block["items"]:
                    first, rest = (item[0], item[1:]) if item else ({"kind": ""}, [])
                    if first["kind"] == "paragraph":
                        _say(file.add_paragraph(style=style), first["words"])
                    else:
                        rest = item
                    _blocks(file, rest, pictures, depth + 1)
            case "quote":
                for inner in block["blocks"]:
                    if "words" in inner:
                        _say(file.add_paragraph(style="Intense Quote"), inner["words"])
                    else:
                        _blocks(file, [inner], pictures, depth)
            case "code":
                run = file.add_paragraph().add_run(block["text"])
                run.font.name, run.font.size = "Courier New", Pt(9)
            case "picture":
                file.add_picture(io.BytesIO(pictures[id(block)]), width=Cm(15))
            case "table":
                rows = block["rows"]
                table = file.add_table(
                    len(rows), max(len(row) for row in rows), "Light Grid Accent 1"
                )
                for cells, row in zip(table.rows, rows, strict=True):
                    for cell, words in zip(cells.cells, row, strict=False):
                        _say(cell.paragraphs[0], words)


def _say(paragraph, words: list[Node], **look: bool) -> None:
    for word in words:
        match word["kind"]:
            case "bold" | "italic" | "struck":
                _say(paragraph, word["words"], **look | {word["kind"]: True})
            case "break":
                paragraph.add_run().add_break(WD_BREAK.LINE)
            case kind:
                run = paragraph.add_run(f"[{word['text']}]" if kind == "source" else word["text"])
                run.bold, run.italic = look.get("bold"), look.get("italic")
                run.font.strike = look.get("struck")
                if kind == "source":
                    run.font.superscript = True
                if kind == "code":
                    run.font.name = "Courier New"


# --- tables ---


def tables_of(blocks: list[Node]) -> list[tuple[str, list[list[str]]]]:
    """Every table with the heading above it."""
    found, title = [], ""
    for block in blocks:
        if block["kind"] == "heading":
            title = plain(block["words"])
        if block["kind"] == "table":
            found.append((title, [[plain(cell).strip() for cell in row] for row in block["rows"]]))
    if not found or sum(len(rows) for _, rows in found) > MAX_ROWS:
        hint = (
            f"A csv or xlsx file needs its content as a Markdown table of at most {MAX_ROWS} rows."
        )
        raise AppError(422, "bad_made_file", "This file could not be made.", values={"hint": hint})
    return found


def _safe(cell: str) -> str:
    """A cell that starts like a formula could run something in a spreadsheet program."""
    return f"'{cell}" if cell[:1] in "=+-@\t\r" and not _NUMBER.fullmatch(cell) and cell else cell


def to_csv(blocks: list[Node]) -> bytes:
    out = io.StringIO()
    csv.writer(out).writerows([_safe(cell) for cell in row] for row in tables_of(blocks)[0][1])
    return b"\xef\xbb\xbf" + out.getvalue().encode()  # Excel needs the mark to read UTF-8


def to_xlsx(entry: dict, blocks: list[Node], words: tuple) -> bytes:
    out = io.BytesIO()
    book = xlsxwriter.Workbook(
        out,
        {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False},
    )
    book.set_properties({"title": entry["title"], "author": "AskMyStuff"})
    head = book.add_format({"bold": True, "bottom": 2, "text_wrap": True, "valign": "top"})
    wrap = book.add_format({"text_wrap": True, "valign": "top"})
    sheets = tables_of(blocks)
    if entry["sources"]:
        sheets.append((words[0], [[str(s["number"]), s["place"]] for s in entry["sources"]]))
    names: set[str] = set()
    for title, rows in sheets:
        sheet = book.add_worksheet(_sheet_name(title, names))
        for y, row in enumerate(rows):
            for x, cell in enumerate(row):
                look = head if y == 0 and title != words[0] else wrap
                if _NUMBER.fullmatch(cell):
                    sheet.write_number(y, x, float(cell.replace(",", "")), look)
                else:
                    sheet.write_string(y, x, cell, look)
        for x in range(max(len(row) for row in rows)):
            longest = max(len(row[x]) for row in rows if x < len(row))
            sheet.set_column(x, x, min(max(longest + 2, 8), 60))
        if title != words[0]:
            sheet.freeze_panes(1, 0)
    book.close()
    return out.getvalue()


def _sheet_name(title: str, taken: set[str]) -> str:
    base = re.sub(r"[\[\]:*?/\\']", " ", title).strip()[:27] or "Sheet"
    name, number = base, 1
    while name.lower() in taken or name.lower() == "history":
        number += 1
        name = f"{base} {number}"
    taken.add(name.lower())
    return name
