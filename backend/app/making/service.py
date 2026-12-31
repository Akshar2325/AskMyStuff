"""Checks what the AI wrote for a file, keeps it, and turns it into the file when it is downloaded.

Only the text is stored, so deleting a chat deletes its files, and no made file lies around in the
storage. The text has to cite passages of this turn, like an answer does.
"""

import io
import json
import re
import threading
import zipfile
from pathlib import Path
from typing import Literal

import typst
from pydantic import BaseModel, Field

from app.agent.grounding import MARKER, check_citations, drop_unknown_links
from app.core.errors import AppError
from app.making import diagrams, office, tree
from app.making.words import words_of
from app.rag.search import Passage

MAX_FILES = 5
MAX_CHARS = 60_000  # of one file, about 25 pages
MAX_TOTAL = 120_000

Format = Literal["pdf", "docx", "md", "txt", "csv", "xlsx"]
MIME = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "md": "text/markdown; charset=utf-8",
    "txt": "text/plain; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "zip": "application/zip",
}
_TEMPLATE = Path(__file__).with_name("template.typ")
# One at a time: a long PDF takes memory, and the server has little.
_press = threading.Lock()


class NewFile(BaseModel):
    title: str = Field(description="The title in the file and its name, without an ending")
    format: Format
    language: str = Field(description="Of the content, as a code such as en, hi or gu")
    content: str = Field(
        description="Markdown with a source id such as [S1] after each statement. For csv and xlsx "
        "one Markdown table for each sheet, with the ids in a last column. Do not repeat the title "
        "and do not add a list of sources: the app does both."
    )


def _wrong(hint: str) -> AppError:
    return AppError(422, "bad_made_file", "This file could not be made.", values={"hint": hint})


def file_name(title: str) -> str:
    title = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", title)
    return " ".join(title.split())[:80].strip(" .") or "file"


def check(files: list[NewFile], sources: dict[str, Passage]) -> list[dict]:
    """The files as they are stored. Each one needs a source that was found in this turn."""
    if not 1 <= len(files) <= MAX_FILES:
        raise _wrong(f"Make between 1 and {MAX_FILES} files at a time.")
    if sum(len(file.content) for file in files) > MAX_TOTAL:
        raise _wrong(f"Together the files may have {MAX_TOTAL} characters.")
    entries, names = [], set()
    known = "\n".join(passage.content for passage in sources.values())
    for file in files:
        if len(file.content) > MAX_CHARS:
            raise _wrong(f"A file may have {MAX_CHARS} characters. Make it shorter or split it.")
        text, citations = check_citations(drop_unknown_links(file.content.strip(), known), sources)
        if not citations:
            raise _wrong(
                f'"{file.title}" cites no passage of this turn. Search or read first, then write '
                "each statement with its source id, such as [S1]."
            )
        title = " ".join(file.title.split())[:120] or "File"
        language = file.language.lower().split("-")[0][:3]
        numbers = {citation["id"]: citation["number"] for citation in citations}
        entry = {
            "title": title,
            "name": _free_name(file_name(title), file.format, names),
            "format": file.format,
            "language": language if language.isalpha() and len(language) > 1 else "en",
            "content": _numbered(text, numbers),
            "sources": [{"number": c["number"], "place": _place(c, language)} for c in citations],
        }
        for block in tree.read(entry["content"]):
            if block["kind"] == "code" and block["language"] == "mermaid":
                diagrams.check(block["text"])
        entries.append(entry)
    return entries


def _free_name(base: str, ending: str, taken: set[str]) -> str:
    name, number = f"{base}.{ending}", 1
    while name.lower() in taken:
        number += 1
        name = f"{base} {number}.{ending}"
    taken.add(name.lower())
    return name


def _numbered(text: str, numbers: dict[str, int]) -> str:
    """The ids of the passages become the numbers of the sources, still written like [S1]."""

    def by_number(match: re.Match[str]) -> str:
        found = [f"S{numbers[i]}" for i in re.findall(r"\bS\d+\b", match[1]) if i in numbers]
        return f" [{', '.join(found)}]"

    return MARKER.sub(by_number, text)


def _place(citation: dict, language: str) -> str:
    words, start, end = words_of(language), citation["page_start"], citation["page_end"]
    page = None
    if start:
        page = words[1].format(start) if start == end else words[2].format(start, end)
    section = citation["section"].split(" > ")[-1] if citation["section"] else None
    return ", ".join(part for part in (citation["document_name"], page, section) if part)


# --- turning the text into a file ---


def render(name: str, entries: list[dict]) -> bytes:
    """One file as it is, several as a ZIP."""
    if not name.endswith(".zip"):
        return _file(entries[0])
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for entry in entries:
            archive.writestr(entry["name"], _file(entry))
    return out.getvalue()


def _file(entry: dict) -> bytes:
    kind, words = entry["format"], words_of(entry["language"])
    if kind == "md":
        return _markdown(entry, words).encode()
    blocks = _sources(tree.read(entry["content"]), as_place=kind in ("csv", "xlsx") and entry)
    first = blocks[0] if blocks else {"kind": ""}
    if first["kind"] == "heading" and tree.plain(first["words"]).strip() == entry["title"]:
        blocks = blocks[1:]
    if kind == "csv":
        return office.to_csv(blocks)
    if kind == "xlsx":
        return office.to_xlsx(entry, blocks, words)
    if kind == "txt":
        lines = [entry["title"], "=" * min(len(entry["title"]), 72), "", tree.as_text(blocks), ""]
        lines += [f"{words[0]}:", *(f"[{s['number']}] {s['place']}" for s in entry["sources"])]
        return ("\n".join(lines) + "\n").encode()
    blocks = _pictures(blocks)
    with _press:
        if kind == "pdf":
            return _pdf(entry, blocks, words)
        drawn = {id(b): _png(b["svg"]) for b in _all(blocks) if b["kind"] == "picture"}
        return office.to_docx(entry, blocks, drawn, words)


def _markdown(entry: dict, words: tuple) -> str:
    def notes(match: re.Match[str]) -> str:
        return "".join(f"[^{number}]" for number in re.findall(r"S(\d+)", match[1]))

    text = MARKER.sub(notes, entry["content"])
    title = "" if text.startswith("# ") else f"# {entry['title']}\n\n"
    found = "\n".join(f"[^{s['number']}]: {s['place']}" for s in entry["sources"])
    return f"{title}{text}\n\n{found}\n"


def _all(blocks: list[dict]) -> list[dict]:
    found = []
    for block in blocks:
        inner = [*block.get("blocks", []), *(b for item in block.get("items", []) for b in item)]
        found += [block, *_all(inner)]
    return found


def _sources(blocks: list[dict], as_place: dict | bool) -> list[dict]:
    """Cuts the source numbers out of the words. In a table for Excel they become the place."""
    places = {s["number"]: s["place"] for s in as_place["sources"]} if as_place else {}

    def cut(words: list[dict]) -> list[dict]:
        done: list[dict] = []
        for word in words:
            if "words" in word:
                done.append(word | {"words": cut(word["words"])})
                continue
            if word["kind"] != "text":
                done.append(word)
                continue
            position, text = 0, word["text"]
            for match in MARKER.finditer(text):
                done.append({"kind": "text", "text": text[position : match.start()]})
                numbers = [int(number) for number in re.findall(r"S(\d+)", match[1])]
                if as_place:
                    # Next to a number it would turn the cell into text.
                    if not re.search(r"\d\s*$", text[position : match.start()]):
                        place = "; ".join(places[n] for n in numbers if n in places)
                        done.append({"kind": "text", "text": f" {place}"})
                else:
                    done += [{"kind": "source", "text": str(number)} for number in numbers]
                position = match.end()
            done.append({"kind": "text", "text": text[position:]})
        return [word for word in done if word.get("text", "x")]

    for block in _all(blocks):
        if "words" in block:
            block["words"] = cut(block["words"])
        if "rows" in block:
            block["rows"] = [[cut(cell) for cell in row] for row in block["rows"]]
    return blocks


def _pictures(blocks: list[dict]) -> list[dict]:
    for block in _all(blocks):
        drawn = block["kind"] == "code" and block["language"] == "mermaid"
        if drawn and (svg := diagrams.as_svg(block["text"])):
            block |= {"kind": "picture", "svg": svg}
    return blocks


def _pdf(entry: dict, blocks: list[dict], words: tuple) -> bytes:
    data = {
        "title": entry["title"],
        "lang": entry["language"],
        "blocks": blocks,
        "sources": [{"number": str(s["number"]), "text": s["place"]} for s in entry["sources"]],
        "sources_title": words[0],
        "footer": words[3],
    }
    return typst.compile(
        _TEMPLATE.read_bytes(), format="pdf", sys_inputs={"file": json.dumps(data)}
    )


def _png(svg: str) -> bytes:
    page = b"""#set page(width: auto, height: auto, margin: 4pt)
#image(bytes(sys.inputs.at("svg")), format: "svg")"""
    return typst.compile(page, format="png", ppi=160, sys_inputs={"svg": svg})
