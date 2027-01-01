"""The text of a PowerPoint file, one slide after the other."""

import io
from collections.abc import Iterator

from app.ingestion.errors import UnreadableFile
from app.ingestion.parse import Block

MAX_DEPTH = 5  # groups in groups
MAX_CHART_ROWS = 60


def open_slides(data: bytes):
    import pptx  # only here, because it takes memory that most files never need

    try:
        return pptx.Presentation(io.BytesIO(data))
    except Exception as exc:  # a damaged file raises many kinds of error
        raise UnreadableFile("This PowerPoint file is damaged and cannot be opened.") from exc


def slide_blocks(data: bytes, max_slides: int) -> tuple[list[Block], int]:
    deck = open_slides(data)
    count = len(deck.slides)
    if count > max_slides:
        raise UnreadableFile(f"This presentation has {count} slides. The limit is {max_slides}.")
    blocks: list[Block] = []
    for number, slide in enumerate(deck.slides, start=1):
        blocks += _slide(slide, number)
    return blocks, count


def _slide(slide, number: int) -> list[Block]:
    title = slide.shapes.title
    heading = _lines(title) if title is not None else ""
    skip = title.shape_id if title is not None else None
    texts = [
        text for shape in shapes_of(slide) if shape.shape_id != skip and (text := _text(shape))
    ]
    if slide.has_notes_slide and (frame := slide.notes_slide.notes_text_frame):
        notes = "\n".join(p.text.strip() for p in frame.paragraphs if p.text.strip())
        if notes:
            texts.append(f"Speaker notes: {notes}")
    if not heading and not texts:
        return []
    # Without one, the slide would seem to belong to the slide before it.
    heading = heading or next((t for t in texts[0].split("\n") if len(t) < 80), f"Slide {number}")
    heading = " ".join(heading.split())
    return [Block(heading, number, 1), *(Block(text, number) for text in texts or [heading])]


def shapes_of(slide) -> Iterator:
    """Every shape, also inside groups, in reading order."""

    def walk(shapes, depth: int) -> Iterator:
        for shape in sorted(shapes, key=lambda s: ((s.top or 0) // 100_000, s.left or 0)):
            if hasattr(shape, "shapes") and depth < MAX_DEPTH:
                yield from walk(shape.shapes, depth + 1)
            else:
                yield shape

    return walk(slide.shapes, 0)


def _text(shape) -> str:
    if getattr(shape, "has_table", False):
        rows = (" | ".join(cell.text.strip() for cell in row.cells) for row in shape.table.rows)
        return "\n".join(row for row in rows if row.strip(" |"))
    if getattr(shape, "has_chart", False):
        return _chart(shape)
    return _lines(shape) if shape.has_text_frame else ""


def _lines(shape) -> str:
    return "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())


def _chart(shape) -> str:
    """The numbers behind a chart, which nobody can read from a picture of it."""
    try:
        chart = shape.chart
        lines = [chart.chart_title.text_frame.text] if chart.has_title else []
        for plot in chart.plots:
            names = [str(name) for name in plot.categories]
            for index, name in enumerate(names[:MAX_CHART_ROWS]):
                values = [
                    f"{series.name}: {series.values[index]}"
                    for series in plot.series
                    if index < len(series.values) and series.values[index] is not None
                ]
                lines.append(" | ".join([name, *values]))
        return "\n".join(line for line in lines if line.strip())
    except Exception:  # charts come in many forms, and the slide is worth reading without one
        return ""
