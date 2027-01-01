"""Take the pictures and diagrams out of a file, with the words that belong to them.

Nothing is loaded from the internet: only what lies inside the file counts.
"""

import base64
import binascii
import contextlib
import hashlib
import io
import re
from collections import Counter
from dataclasses import dataclass

import pypdfium2 as pdfium

from app.ingestion import images
from app.ingestion.errors import UnreadableFile
from app.ingestion.parse import DOCX, MD, PDF, PPTX
from app.ingestion.pdf_figures import CAPTION, cut_out, find_regions

WITH_FIGURES = {PDF, DOCX, PPTX, MD}
MAX_FIGURES = 30
MIN_PIXELS = 80  # smaller ones are icons
REPEATED = 3
MAX_WORDS = 300
MAX_MERMAID = 8_000


@dataclass
class Found:
    page: int | None  # None for a file without pages
    caption: str | None = None
    around: str = ""  # words near it, for a figure without a caption
    picture: images.Picture | None = None
    mermaid: str | None = None

    @property
    def digest(self) -> str:
        data = self.picture.data if self.picture else (self.mermaid or "").encode()
        return hashlib.sha256(data).hexdigest()


def extract(data: bytes, mime: str) -> list[Found]:
    found = {PDF: _from_pdf, DOCX: _from_docx, PPTX: _from_pptx, MD: _from_markdown}[mime](data)
    unique = {one.digest: one for one in reversed(found)}  # the first of two that are the same
    return [one for one in found if unique[one.digest] is one][:MAX_FIGURES]


def _from_pdf(data: bytes) -> list[Found]:
    pdf = pdfium.PdfDocument(data)
    try:
        found = []
        for region in find_regions(pdf, MAX_FIGURES):
            if picture := cut_out(pdf, region):
                found.append(Found(region.page, region.caption, region.around, picture))
        return found
    finally:
        pdf.close()


@dataclass
class _Embedded:
    """An image as it lies in the file, before it is opened."""

    blob: bytes
    page: int | None
    before: str
    after: str
    alt: str


def _open(items: list[_Embedded]) -> list[Found]:
    often = Counter(hashlib.sha256(item.blob).digest() for item in items)
    found = []
    for item in items:
        if often[hashlib.sha256(item.blob).digest()] >= REPEATED:
            continue  # a logo
        try:
            picture = images.clean(item.blob)
        except UnreadableFile:
            continue  # old Windows drawings, which nothing here can draw
        if min(picture.width, picture.height) < MIN_PIXELS:
            continue
        near = (item.after, item.before)
        caption = next((text for text in near if CAPTION.match(text)), None) or item.alt or None
        words = " ".join(text for text in (item.before, item.after) if text)
        found.append(Found(item.page, _cut(caption), _cut(words) or "", picture))
        if len(found) == MAX_FIGURES:
            break
    return found


def _cut(text: str | None) -> str | None:
    return " ".join(text.split())[:MAX_WORDS] if text else None


_WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_BLIP = "{http://schemas.openxmlformats.org/drawingml/2006/main}blip"
_EMBED = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"
_ABOUT = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}docPr"


def _from_docx(data: bytes) -> list[Found]:
    import docx

    document = docx.Document(io.BytesIO(data))
    paragraphs = list(document.element.body.iter(f"{_WORD}p"))
    texts = ["".join(t.text or "" for t in p.iter(f"{_WORD}t")).strip() for p in paragraphs]
    items = []
    for index, paragraph in enumerate(paragraphs):
        for blip in paragraph.iter(_BLIP):
            # A picture with r:link lies on the internet and is left there.
            part = document.part.related_parts.get(blip.get(_EMBED))
            if part is None:
                continue
            about = next((a.get("descr") for a in paragraph.iter(_ABOUT) if a.get("descr")), "")
            before = next((t for t in reversed(texts[max(0, index - 3) : index]) if t), "")
            after = next((t for t in texts[index : index + 3] if t), "")
            items.append(_Embedded(part.blob, None, before, after, about))
    return _open(items)


def _from_pptx(data: bytes) -> list[Found]:
    from app.ingestion.slides import open_slides, shapes_of

    items = []
    for number, slide in enumerate(open_slides(data).slides, start=1):
        title = slide.shapes.title
        heading = title.text_frame.text if title is not None else ""
        texts = [s.text_frame.text for s in shapes_of(slide) if s.has_text_frame]
        caption = next((text for text in texts if CAPTION.match(text)), "")
        for shape in shapes_of(slide):
            try:
                blob = shape.image.blob
            except (AttributeError, KeyError, ValueError):
                continue  # not a picture, or one that is only linked
            alt = shape._element._nvXxPr.cNvPr.get("descr") or ""
            around = caption or " ".join(texts)
            items.append(_Embedded(blob, number, heading, around, "" if caption else alt))
    return _open(items)


_FENCE = re.compile(r" {0,3}(`{3,}|~{3,})\s*(\w*)")
_HEADING = re.compile(r"#{1,6}\s+(.+?)\s*#*$")
_INLINE = re.compile(r"!\[([^\]\n]{0,300})\]\(data:image/(?:png|jpe?g|webp|gif);base64,([^)\s]+)\)")


def without_pictures(text: str) -> str:
    """Markdown without the letters of the pictures inside it, which nobody can read."""
    return _INLINE.sub(lambda match: match[1], text)


def _from_markdown(data: bytes) -> list[Found]:
    """Goes through the lines once, so a long file takes no longer than it has to."""
    text = data.decode("utf-8-sig")
    found: list[Found] = []
    heading, fence, diagram = "", None, None
    for line in text.splitlines():
        if len(found) >= MAX_FIGURES:
            break
        sign = _FENCE.match(line)
        if fence:
            if sign and sign[1].startswith(fence) and not sign[2]:
                source = "\n".join(diagram or []).strip()
                if source and len(source) <= MAX_MERMAID:
                    found.append(Found(None, _cut(heading), mermaid=source))
                fence = diagram = None
            elif diagram is not None:
                diagram.append(line)
            continue
        if sign:
            fence, diagram = sign[1], [] if sign[2].lower() == "mermaid" else None
            continue
        if title := _HEADING.match(line):
            heading = title[1]
        for match in _INLINE.finditer(line):
            with contextlib.suppress(binascii.Error):
                blob = base64.b64decode(match[2], validate=True)
                found += _open([_Embedded(blob, None, heading, "", match[1])])
    return found
