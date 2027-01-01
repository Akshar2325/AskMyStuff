"""Find the pictures and drawings on the pages of a PDF, and cut them out of the drawn page.

A PDF does not say what a figure is. It has photos, and lines and shapes that someone sees as a
chart, a table or a border. So what is drawn close together is put into one group, and a group is a
figure when it has what a table or a border never has: curves, slanted lines, or bars of different
length.
"""

import ctypes
import re
import time
from collections import Counter, deque
from dataclasses import dataclass, field

import pypdfium2 as pdfium
import pypdfium2.raw as c

from app.ingestion import images

SECONDS = 60  # for the whole file. What was not reached by then is left out.
MAX_OBJECTS = 20_000  # on one page. A map can have a million.
MAX_DEPTH = 5
CELL = 6  # points. Shapes with less than about two cells between them belong together.
MIN_WIDTH, MIN_HEIGHT = 60, 44
WHOLE_PAGE = 0.85
MIN_TELLING = 3  # curves or slanted lines
# More text than that is a page with ornaments, or a paragraph in a box.
MAX_CHARS = 1200
MAX_DENSITY = 0.007  # letters in a square point. A paragraph has about twice as many.
REPEATED = 3  # pages with the same picture at the same place: a logo
CAPTION = re.compile(
    r"^\s*(?:fig(?:ure|\.|\b)|image|diagram|chart|graph|exhibit|illustration|scheme|abb(?:ildung|\.)"
    r"|bild|grafik|diagramm|figura|imagen|gr[aá]fic[oa]|imagem|afbeelding|figuur|sch[eé]ma|graphique"
    r"|चित्र|आकृति|આકૃતિ|ચિત્ર|图表?|图|圖|図)\s*[.:]?\s*(?:[\dA-Z][\d.\-–]*)?\s*[.:|–-]?\s*\S",
    re.I,
)
CAPTION_GAP = 46
MAX_CAPTION = 300

Box = tuple[float, float, float, float]  # left, top, right, bottom, in points from the top left


@dataclass
class _Shape:
    box: Box
    image: bool = False
    telling: int = 0  # curves and slanted lines, up to MIN_TELLING
    filled: bool = False
    raw: tuple = ()  # what makes two pictures the same


@dataclass
class _Line:
    box: Box
    text: str


@dataclass
class Region:
    page: int
    box: Box
    key: tuple
    caption: str | None = None
    around: str = ""


@dataclass
class _Group:
    shapes: list[_Shape] = field(default_factory=list)

    @property
    def box(self) -> Box:
        return _join([shape.box for shape in self.shapes])


def find_regions(pdf: pdfium.PdfDocument, limit: int) -> list[Region]:
    ends = time.monotonic() + SECONDS
    found: list[Region] = []
    for index in range(len(pdf)):
        if time.monotonic() > ends:
            break
        page = pdf[index]
        found += _regions(page, index + 1)
        page.close()
    often = Counter(region.key for region in found)
    found = [region for region in found if often[region.key] < REPEATED]
    if len(found) > limit:  # the largest ones say most
        largest = sorted(found, key=lambda region: -_area(region.box))[:limit]
        found = [region for region in found if any(region is one for one in largest)]
    return found


def cut_out(pdf: pdfium.PdfDocument, region: Region) -> images.Picture | None:
    page = pdf[region.page - 1]
    try:
        width, height = page.get_size()
        left, top, right, bottom = region.box
        scale = min(3.0, images.SIDE / max(right - left, bottom - top))
        crop = (left, height - bottom, width - right, top)
        image = page.render(scale=scale, crop=crop).to_pil()
        shades = image.convert("L").getextrema()
        if shades[1] - shades[0] < 12:  # white on white
            return None
        return images.shrink(image)
    finally:
        page.close()


# --- one page ------------------------------------------------------------------------------


def _regions(page: pdfium.PdfPage, number: int) -> list[Region]:
    width, height = page.get_size()
    if c.FPDFPage_CountObjects(page) == 0 or width < 1 or height < 1:
        return []
    shapes = [s for s in _shapes(page) if _area(s.box) < WHOLE_PAGE * width * height]
    if not any(shape.image or shape.telling or shape.filled for shape in shapes):
        return []
    groups = [group for group in _groups(shapes, width, height) if _worth_it(group)]
    if not groups:
        return []
    lines = _lines(page)
    regions = []
    for group in groups:
        box = group.box
        inside = sum(len(line.text) for line in lines if _share(line.box, box) > 0.5)
        photo = any(shape.image for shape in group.shapes)
        dense = inside > 250 and inside / _area(box) > MAX_DENSITY
        if inside > MAX_CHARS or (dense and not photo) or _is_table(group, inside):
            continue
        # A scan, also one in pieces or with a border, or words that were turned into shapes.
        if not inside and _area(box) > (WHOLE_PAGE if lines else 0.4) * width * height:
            continue
        key = (
            tuple(round(side / 4) for side in box),
            len(group.shapes),
            tuple(shape.raw for shape in group.shapes if shape.image)[:4],
        )
        box = _with_labels(box, lines, width, height)
        caption, around = _words_near(box, lines)
        regions.append(Region(number, box, key, caption, around))
    return regions


def _shapes(page: pdfium.PdfPage) -> list[_Shape]:
    """Everything drawn that is not text, also inside the forms that charts often come in."""
    found: list[_Shape] = []
    width, height = page.get_size()
    left_, low_, right_, high_ = (ctypes.c_float() for _ in range(4))
    x_, y_ = ctypes.c_int(), ctypes.c_int()
    seen = 0

    def on_paper(points: list[tuple[float, float]]) -> Box:
        """As it lies on the drawn page, which can be turned or begin somewhere else."""
        places = []
        for x, y in points:
            c.FPDF_PageToDevice(page, 0, 0, int(width * 10), int(height * 10), 0, x, y, x_, y_)
            places.append((x_.value / 10, y_.value / 10))
        xs, ys = zip(*places, strict=True)
        return max(min(xs), 0), max(min(ys), 0), min(max(xs), width), min(max(ys), height)

    def walk(objects, matrix: tuple, depth: int) -> None:
        nonlocal seen
        for item in objects:
            seen += 1
            if seen > MAX_OBJECTS:
                return
            kind = c.FPDFPageObj_GetType(item)
            if kind == c.FPDF_PAGEOBJ_FORM and depth < MAX_DEPTH:
                own = c.FS_MATRIX()
                c.FPDFPageObj_GetMatrix(item, own)
                inner = _multiply((own.a, own.b, own.c, own.d, own.e, own.f), matrix)
                count = c.FPDFFormObj_CountObjects(item)
                walk((c.FPDFFormObj_GetObject(item, i) for i in range(count)), inner, depth + 1)
                continue
            if kind not in (c.FPDF_PAGEOBJ_IMAGE, c.FPDF_PAGEOBJ_PATH, c.FPDF_PAGEOBJ_SHADING):
                continue
            if not c.FPDFPageObj_GetBounds(item, left_, low_, right_, high_):
                continue
            corners = [(x.value, y.value) for x in (left_, right_) for y in (low_, high_)]
            box = on_paper([_apply(matrix, point) for point in corners])
            if box[0] >= box[2] + 1 or box[1] >= box[3] + 1:
                continue  # outside of the page
            if kind == c.FPDF_PAGEOBJ_IMAGE:
                size = c.FPDFImageObj_GetImageDataRaw(item, None, 0)
                found.append(_Shape(box, image=True, raw=(size,)))
            elif kind == c.FPDF_PAGEOBJ_SHADING:
                found.append(_Shape(box, filled=True))
            elif (shape := _path(item, box)) is not None:
                found.append(shape)

    objects = (c.FPDFPage_GetObject(page, i) for i in range(c.FPDFPage_CountObjects(page)))
    walk(objects, (1, 0, 0, 1, 0, 0), 0)
    return found


def _path(item, box: Box) -> _Shape | None:
    fill, stroke = ctypes.c_int(), ctypes.c_int()
    c.FPDFPath_GetDrawMode(item, fill, stroke)
    if not fill.value and not stroke.value:
        return None  # only cuts something else off
    if fill.value and not stroke.value:
        red, green, blue, alpha = (ctypes.c_uint() for _ in range(4))
        c.FPDFPageObj_GetFillColor(item, red, green, blue, alpha)
        if min(red.value, green.value, blue.value) > 250 or alpha.value == 0:
            return None
    curves = slanted = 0
    x_, y_ = ctypes.c_float(), ctypes.c_float()
    last = None
    for i in range(min(c.FPDFPath_CountSegments(item), 60)):
        segment = c.FPDFPath_GetPathSegment(item, i)
        kind = c.FPDFPathSegment_GetType(segment)
        c.FPDFPathSegment_GetPoint(segment, x_, y_)
        point = (x_.value, y_.value)
        if kind == c.FPDF_SEGMENT_BEZIERTO:
            curves += 1
        elif kind == c.FPDF_SEGMENT_LINETO and last:
            across, up = abs(point[0] - last[0]), abs(point[1] - last[1])
            slanted += across > 1.5 and up > 1.5
        last = point
    # A box with round corners is one shape with a few curves, and still only a box.
    telling = slanted + (MIN_TELLING if curves > 8 else min(curves, 1))
    return _Shape(box, telling=min(telling, MIN_TELLING), filled=bool(fill.value))


def _multiply(m: tuple, n: tuple) -> tuple:
    a, b, cc, d, e, f = m
    p, q, r, s, t, u = n
    return (
        a * p + b * r,
        a * q + b * s,
        cc * p + d * r,
        cc * q + d * s,
        e * p + f * r + t,
        e * q + f * s + u,
    )


def _apply(m: tuple, point: tuple[float, float]) -> tuple[float, float]:
    x, y = point
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


# --- groups --------------------------------------------------------------------------------


def _groups(shapes: list[_Shape], width: float, height: float) -> list[_Group]:
    """Shapes that touch or nearly touch, found on squared paper."""
    columns, rows = int(width // CELL) + 2, int(height // CELL) + 2

    def cells(box: Box):
        for y in range(int(box[1] // CELL), int(box[3] // CELL) + 1):
            for x in range(int(box[0] // CELL), int(box[2] // CELL) + 1):
                yield y * columns + x

    used = {cell for shape in shapes for cell in cells(shape.box)}
    owner: dict[int, int] = {}
    count = 0
    for start in used:
        if start in owner:
            continue
        owner[start] = count
        waiting = deque([start])
        while waiting:
            y, x = divmod(waiting.popleft(), columns)
            for dy in (-2, -1, 0, 1, 2):
                for dx in (-2, -1, 0, 1, 2):
                    near = (y + dy) * columns + x + dx
                    inside = 0 <= x + dx < columns and 0 <= y + dy < rows
                    if inside and near in used and near not in owner:
                        owner[near] = count
                        waiting.append(near)
        count += 1
    groups = [_Group() for _ in range(count)]
    for shape in shapes:
        groups[owner[next(cells(shape.box))]].shapes.append(shape)
    return [group for group in groups if group.shapes]


def _worth_it(group: _Group) -> bool:
    left, top, right, bottom = group.box
    if right - left < MIN_WIDTH or bottom - top < MIN_HEIGHT:
        return False
    pictures = [shape.box for shape in group.shapes if shape.image]
    if pictures and sum(map(_area, pictures)) > 0.3 * _area(group.box):
        return True
    return sum(shape.telling for shape in group.shapes) >= MIN_TELLING or _has_bars(group)


def _has_bars(group: _Group) -> bool:
    """Filled boxes that are equally wide, begin on one line and end at different heights. The cells
    of a table are never like that. Bars can lie on their side too."""
    boxes = [shape.box for shape in group.shapes if shape.filled and not shape.image]
    for near, far, one, other in ((3, 1, 0, 2), (0, 2, 1, 3)):
        lengths: dict[tuple, set[int]] = {}
        for box in boxes:
            if box[other] - box[one] > 3 and abs(box[far] - box[near]) > 3:
                key = (round(box[near]), round(box[other] - box[one]))
                lengths.setdefault(key, set()).add(round(abs(box[far] - box[near]) / 2))
        if any(len(different) >= 3 for different in lengths.values()):
            return True
    return False


def _is_table(group: _Group, chars: int) -> bool:
    straight = sum(not shape.telling and not shape.image for shape in group.shapes)
    return straight >= 12 and chars > 300 and straight > 0.9 * len(group.shapes)


# --- the words around ----------------------------------------------------------------------


def _lines(page: pdfium.PdfPage) -> list[_Line]:
    width, height = page.get_size()
    textpage = page.get_textpage()
    x_, y_ = ctypes.c_int(), ctypes.c_int()
    lines: list[list] = []  # where a line is on the drawn page, and in the file
    for index in range(min(textpage.count_rects(), 2000)):
        rect = textpage.get_rect(index)
        points = []
        for x, y in ((rect[0], rect[1]), (rect[2], rect[3])):
            c.FPDF_PageToDevice(page, 0, 0, int(width * 10), int(height * 10), 0, x, y, x_, y_)
            points.append((x_.value / 10, y_.value / 10))
        (x0, y0), (x1, y1) = points
        box = (min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))
        last = lines[-1][0] if lines else None
        # A line has a piece for each font in it.
        if last and abs(last[3] - box[3]) < 3 and -12 < box[0] - last[2] < 14:
            lines[-1] = [_join([last, box]), _join([lines[-1][1], rect])]
        else:
            lines.append([box, rect])
    found = [_Line(box, " ".join(textpage.get_text_bounded(*rect).split())) for box, rect in lines]
    textpage.close()
    return [line for line in found if line.text]


def _with_labels(box: Box, lines: list[_Line], width: float, height: float) -> Box:
    """Names of axes and parts stand a little outside of what is drawn."""
    wide = _grow(box, 14)
    parts = [box]
    for line in lines:
        short = line.box[2] - line.box[0] < max(120, 0.5 * (box[2] - box[0]))
        if short and not CAPTION.match(line.text) and _share(line.box, wide) > 0.5:
            parts.append(line.box)
    left, top, right, bottom = _grow(_join(parts), 4)
    return max(left, 0), max(top, 0), min(right, width), min(bottom, height)


def _words_near(box: Box, lines: list[_Line]) -> tuple[str | None, str]:
    """The caption, and a few words from above and below for a figure without one."""

    def gap(line: _Line) -> float:
        below, above = line.box[1] - box[3], box[1] - line.box[3]
        return below if below > -4 else above + 8 if above > -4 else 999

    beside = [i for i in lines if i.box[2] > box[0] - 20 and i.box[0] < box[2] + 20]
    close = [line for line in beside if gap(line) < CAPTION_GAP and CAPTION.match(line.text)]
    # The names inside a diagram say most, then what stands above and below.
    around = [line for line in lines if _share(line.box, box) > 0.5][:20]
    around += [line for line in beside if gap(line) < 90 and line not in around]
    words = " ".join(line.text for line in around)[:MAX_CAPTION]
    if not close:
        return None, words
    first = min(close, key=gap)
    caption, last = first.text, first
    for line in sorted(beside, key=lambda item: item.box[1]):
        size = first.box[3] - first.box[1]
        if last.box[3] - 2 < line.box[1] < last.box[3] + size * 0.6 and len(caption) < MAX_CAPTION:
            if abs(line.box[0] - first.box[0]) > 60:
                continue
            caption, last = f"{caption} {line.text}", line
    return caption[:MAX_CAPTION], words


def _join(boxes: list[Box]) -> Box:
    left, top, right, bottom = zip(*boxes, strict=True)
    return min(left), min(top), max(right), max(bottom)


def _grow(box: Box, by: float) -> Box:
    return box[0] - by, box[1] - by, box[2] + by, box[3] + by


def _area(box: Box) -> float:
    return max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1])


def _share(one: Box, other: Box) -> float:
    """How much of the first box lies in the second."""
    both = (
        max(one[0], other[0]),
        max(one[1], other[1]),
        min(one[2], other[2]),
        min(one[3], other[3]),
    )
    return _area(both) / _area(one) if _area(one) and both[0] < both[2] and both[1] < both[3] else 0
