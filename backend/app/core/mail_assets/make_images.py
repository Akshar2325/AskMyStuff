"""Draws the pictures of the emails: sheets of paper, a highlighter, a stamp and a lock.

Run: uv run python app/core/mail_assets/make_images.py

Every loop starts and ends with the finished picture, because Outlook shows only the first frame.
Shapes are lists of points in the size the email shows. They are drawn six times larger and scaled
down to twice that size, which keeps the edges smooth on sharp screens.
"""

import math
from collections.abc import Callable, Iterable
from itertools import pairwise
from pathlib import Path

from PIL import Image, ImageDraw

FOLDER = Path(__file__).parents[4] / "frontend" / "public" / "email"  # the emails link to them
SIZE = WIDTH, HEIGHT = 560, 216
SHARP = 2  # pixels in the file for each pixel in the email
SMOOTH = 3  # drawn this much larger again
FRAME_MS = 40

INK = "#181d26"
PAPER = "#ffffff"
FOLD = "#dfe3e9"
LINE = "#c3c9d2"
YELLOW = "#f4d35e"
CORAL = "#aa2d00"

Point = tuple[float, float]
Shape = list[Point]


# --- shapes ---


def rounded(x: float, y: float, width: float, height: float, radius: float) -> Shape:
    corners = (
        (x + width - radius, y + radius, -90),
        (x + width - radius, y + height - radius, 0),
        (x + radius, y + height - radius, 90),
        (x + radius, y + radius, 180),
    )
    return [
        (cx + radius * math.cos(math.radians(a)), cy + radius * math.sin(math.radians(a)))
        for cx, cy, start in corners
        for a in range(start, start + 91, 6)
    ]


def circle(x: float, y: float, radius: float) -> Shape:
    return [
        (x + radius * math.cos(math.radians(a)), y + radius * math.sin(math.radians(a)))
        for a in range(0, 360, 4)
    ]


def stroke(points: Shape, width: float) -> list[Shape]:
    """A thick line with round ends and joins."""
    half, parts = width / 2, [circle(x, y, width / 2) for x, y in points]
    for (x1, y1), (x2, y2) in pairwise(points):
        length = math.hypot(x2 - x1, y2 - y1) or 1
        dx, dy = (y2 - y1) / length * half, (x1 - x2) / length * half
        parts.append(
            [(x1 + dx, y1 + dy), (x2 + dx, y2 + dy), (x2 - dx, y2 - dy), (x1 - dx, y1 - dy)]
        )
    return parts


def moved(
    shape: Shape,
    x: float = 0,
    y: float = 0,
    turn: float = 0,
    size: float = 1,
    around: Point = (0, 0),
) -> Shape:
    cos, sin = math.cos(math.radians(turn)) * size, math.sin(math.radians(turn)) * size
    ax, ay = around
    return [
        (ax + x + (px - ax) * cos - (py - ay) * sin, ay + y + (px - ax) * sin + (py - ay) * cos)
        for px, py in shape
    ]


def ease(t: float) -> float:
    return 1 - (1 - min(1, max(0, t))) ** 3


def land(t: float, height: float = 0.7) -> float:
    """The size of something that is pressed onto paper: large, a bit too small, then right."""
    if t < 0.6:
        return 1 + height * (1 - ease(t / 0.6)) - 0.06 * (t / 0.6)
    return 0.94 + 0.06 * ease((t - 0.6) / 0.4)


class Canvas:
    def __init__(self, background: str):
        scale = SHARP * SMOOTH
        self.image = Image.new("RGB", (WIDTH * scale, HEIGHT * scale), background)
        self.draw = ImageDraw.Draw(self.image)

    def fill(self, shape: Shape, color: str) -> None:
        scale = SHARP * SMOOTH
        self.draw.polygon([(x * scale, y * scale) for x, y in shape], fill=color)

    def done(self) -> Image.Image:
        return self.image.resize((WIDTH * SHARP, HEIGHT * SHARP), Image.Resampling.BOX)


# --- the sheet every picture is built on ---

SHEET = SHEET_WIDTH, SHEET_HEIGHT = 372, 148
TURN = -3.0
CENTER = (SHEET_WIDTH / 2, SHEET_HEIGHT / 2)
CUT = 30  # the folded corner of the logo


def on_sheet(shape: Shape, x: float = 0, y: float = 0, turn: float = TURN) -> Shape:
    """From places on the sheet to places in the picture."""
    left, top = (WIDTH - SHEET_WIDTH) / 2, (HEIGHT - SHEET_HEIGHT) / 2 + 2
    return moved(shape, left + x, top + y, turn, around=CENTER)


def sheet(canvas: Canvas, shade: str, x: float = 0, y: float = 0, turn: float = TURN) -> None:
    page = [(0, 0), (SHEET_WIDTH - CUT, 0), (SHEET_WIDTH, CUT), (SHEET_WIDTH, SHEET_HEIGHT)]
    page.append((0, SHEET_HEIGHT))
    canvas.fill(on_sheet(page, x + 5, y + 7, turn), shade)
    canvas.fill(on_sheet(page, x, y, turn), PAPER)
    fold = [(SHEET_WIDTH - CUT, 0), (SHEET_WIDTH, CUT), (SHEET_WIDTH - CUT, CUT)]
    canvas.fill(on_sheet(fold, x, y, turn), FOLD)


def bar(canvas: Canvas, x: float, y: float, width: float, color: str = LINE, dx: float = 0) -> None:
    if width > 1:
        canvas.fill(on_sheet(rounded(x, y, width, 6, min(3, width / 2)), dx), color)


def heading(canvas: Canvas, dx: float = 0) -> None:
    bar(canvas, 30, 28, 116, INK, dx)
    bar(canvas, 30, 44, 190, LINE, dx)


# --- a code, stamped figure by figure, and the tick that says it is right ---

CELL, GAP = 42, 9
SHEET_AWAY = 480


def cells(canvas: Canvas, pressed: list[float], dx: float = 0) -> None:
    for i, size in enumerate(pressed):
        x, y = 30 + i * (CELL + GAP), 70
        middle = (x + CELL / 2, y + CELL / 2)
        outer = rounded(x, y, CELL, CELL, 7)
        canvas.fill(on_sheet(outer, dx), LINE)
        canvas.fill(on_sheet(rounded(x + 1.5, y + 1.5, CELL - 3, CELL - 3, 5.5), dx), PAPER)
        if size:
            canvas.fill(on_sheet(moved(outer, size=size, around=middle), dx), YELLOW)
            canvas.fill(on_sheet(moved(circle(*middle, 6), size=size, around=middle), dx), INK)


def tick(canvas: Canvas, size: float, dx: float = 0) -> None:
    if not size:
        return
    x, y = 352, 122
    place = {"around": (x, y), "size": size, "turn": -9}
    for radius, color in ((38, CORAL), (34, PAPER), (30.5, CORAL)):
        canvas.fill(on_sheet(moved(circle(x, y, radius), **place), dx), color)
    for part in stroke([(x - 13, y + 1), (x - 4, y + 10), (x + 14, y - 10)], 6.5):
        canvas.fill(on_sheet(moved(part, **place), dx), PAPER)


def code_picture() -> Iterable[tuple[Image.Image, int]]:
    back, shade = "#a8d8c4", "#86bda6"

    def picture(pressed: list[float], stamped: float, coming: float | None = None) -> Image.Image:
        canvas = Canvas(back)
        sheet(canvas, shade, -7, 3, 1.5)
        if coming is not None:  # the finished sheet lies below the new one
            sheet(canvas, shade)
            heading(canvas)
            cells(canvas, [1] * 6)
            tick(canvas, 1)
        dx = coming or 0
        sheet(canvas, shade, dx)
        heading(canvas, dx)
        cells(canvas, pressed, dx)
        tick(canvas, stamped, dx)
        return canvas.done()

    yield picture([1] * 6, 1), 3000
    for i in range(1, 15):
        yield picture([0] * 6, 0, SHEET_AWAY * (1 - ease(i / 14))), FRAME_MS
    yield picture([0] * 6, 0), 320
    steps, apart = 5, 4
    for i in range(1, apart * 5 + steps + 1):
        pressed = [land((i - n * apart) / steps) if i > n * apart else 0 for n in range(6)]
        yield picture(pressed, 0), FRAME_MS
    yield picture([1] * 6, 0), 280
    for i in range(1, 8):
        yield picture([1] * 6, land(i / 8, 0.9)), FRAME_MS


# --- a password that is replaced while the lock is open ---


def lock(canvas: Canvas, opened: float) -> None:
    """Its body is the page of the logo, with the highlighted line as the plate of the keyhole."""
    x, y, width, height = 290, 78, 88, 78
    legs, top = 26, y - 26 - 20 * opened
    middle = x + width / 2
    arch = [
        (middle + legs * math.cos(math.radians(a)), top + legs * math.sin(math.radians(a)))
        for a in range(180, 361, 6)
    ]
    # The right leg leaves the body when the lock opens.
    bow = [(middle - legs, y + 8), *arch, (middle + legs, y + 8 - 22 * opened)]
    for part in stroke(bow, 12):
        canvas.fill(on_sheet(part, turn=TURN + 7), INK)
    page = [
        (x, y),
        (x + width - 18, y),
        (x + width, y + 18),
        (x + width, y + height),
        (x, y + height),
    ]
    canvas.fill(on_sheet(page, turn=TURN + 7), INK)
    canvas.fill(on_sheet(rounded(x + 12, y + 30, width - 24, 24, 2), turn=TURN + 7), YELLOW)
    canvas.fill(on_sheet(circle(middle, y + 39, 5.5), turn=TURN + 7), INK)
    canvas.fill(on_sheet(rounded(middle - 2.5, y + 39, 5, 11, 1), turn=TURN + 7), INK)


def dots(canvas: Canvas, count: float, marked: float) -> None:
    width = 236 * marked
    if width > 4:
        canvas.fill(on_sheet(rounded(26, 74, width, 34, 2)), YELLOW)
    for i in range(8):
        size = min(1, max(0, count - i))
        if size:
            canvas.fill(on_sheet(circle(46 + i * 28, 91, 7 * size)), INK)


def password_picture() -> Iterable[tuple[Image.Image, int]]:
    back, shade = "#fcab79", "#e58f5b"

    def picture(count: float, marked: float, opened: float) -> Image.Image:
        canvas = Canvas(back)
        sheet(canvas, shade, -7, 3, 1.5)
        sheet(canvas, shade)
        heading(canvas)
        dots(canvas, count, marked)
        lock(canvas, opened)
        return canvas.done()

    yield picture(8, 1, 0), 3000
    for i in range(1, 9):
        yield picture(8, 1, ease(i / 8)), FRAME_MS
    yield picture(8, 1, 1), 240
    for i in range(1, 13):
        left = 1 - ease(i / 12)
        yield picture(8 * left, left, 1), FRAME_MS
    yield picture(0, 0, 1), 320
    for i in range(1, 17):
        yield picture(i / 2, 0, 1), FRAME_MS
    for i in range(1, 13):
        yield picture(8, ease(i / 12), 1), FRAME_MS
    yield picture(8, 1, 1), 200
    for opened in (0.8, 0.45, 0.1, -0.1, -0.06):
        yield picture(8, 1, opened), FRAME_MS


# --- a new line in the list of what happened to the account ---

ROW = 30


def pen(canvas: Canvas, x: float, y: float) -> None:
    """A highlighter, with its tip at this place on the sheet."""
    place = {"x": x, "y": y, "turn": 38}
    for shape, color in (
        ([(-7, -2), (7, -8), (7, -20), (-7, -20)], YELLOW),
        ([(-11, -18), (11, -18), (14, -36), (14, -50), (-14, -50), (-14, -36)], INK),
        (rounded(-14, -118, 28, 84, 6), INK),
        ([(-14, -58), (14, -58), (14, -70), (-14, -70)], YELLOW),
    ):
        canvas.fill(on_sheet(moved(shape, **place)), color)


def notice_picture() -> Iterable[tuple[Image.Image, int]]:
    back, shade = "#f5e9d4", "#dfcdaa"
    widths = (150, 118, 172, 134)

    def picture(shift: float, written: float, marked: float, tip: Point) -> Image.Image:
        """The rows go down by one while `shift` goes from 0 to 1. Then the new one is written."""
        canvas = Canvas(back)
        sheet(canvas, shade, -7, 3, 1.5)
        sheet(canvas, shade)
        bar(canvas, 30, 28, 116, INK)
        if marked > 0.02:
            canvas.fill(on_sheet(rounded(24, 50, 250 * marked, 26, 2)), YELLOW)
        for i, width in enumerate(widths):
            y = 63 + (i - 1 + shift) * ROW
            grown = written if i == 0 else 1
            if grown and y < SHEET_HEIGHT - 14:
                color = INK if i == 0 or (i == 1 and shift == 0) else LINE
                canvas.fill(on_sheet(circle(36, y, 4.5 * min(1, grown * 4))), color)
                bar(canvas, 50, y - 3, width * grown, color)
        pen(canvas, *tip)
        return canvas.done()

    rest, start, end = (318.0, 124.0), (30.0, 74.0), (276.0, 74.0)

    def between(a: Point, b: Point, t: float) -> Point:
        return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t

    yield picture(1, 1, 1, rest), 3000
    for i in range(1, 9):
        yield picture(1, 1, 1 - ease(i / 8), rest), FRAME_MS
    for i in range(1, 11):
        yield picture(ease(i / 10), 0, 0, rest), FRAME_MS
    for i in range(1, 11):
        yield picture(1, i / 10, 0, between(rest, start, ease(i / 10))), FRAME_MS
    for i in range(1, 17):
        t = i / 16
        yield picture(1, 1, t, between(start, end, t)), FRAME_MS
    for i in range(1, 9):
        yield picture(1, 1, 1, between(end, rest, ease(i / 8))), FRAME_MS


# --- files ---


def save_loop(name: str, frames: Iterable[tuple[Image.Image, int]]) -> None:
    pictures, times = zip(*frames, strict=True)
    # One palette for all frames, from a strip of them. Dithering would make the flat colors noisy.
    strip = Image.new("RGB", (pictures[0].width, pictures[0].height * len(pictures)))
    for i, picture in enumerate(pictures):
        strip.paste(picture, (0, i * picture.height))
    palette = strip.quantize(48, Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    first, *rest = [p.quantize(palette=palette, dither=Image.Dither.NONE) for p in pictures]
    first.save(
        FOLDER / name, save_all=True, append_images=rest, duration=times, loop=0, optimize=True
    )
    print(name, f"{(FOLDER / name).stat().st_size / 1024:.0f} KB, {len(times)} frames")


def save_mark() -> None:
    """The logo. Its paper is filled, so the ink outline also shows on a dark background."""
    scale, large = 4, 4 * 6
    image = Image.new("RGBA", (20 * large, 24 * large))
    draw = ImageDraw.Draw(image)

    def fill(points: Shape, color: str) -> None:
        draw.polygon([(x * large, y * large) for x, y in points], fill=color)

    fill([(0.25, 0.25), (13.3, 0.25), (19.75, 6.7), (19.75, 23.75), (0.25, 23.75)], INK)
    fill([(1.75, 1.75), (12.7, 1.75), (18.25, 7.3), (18.25, 22.25), (1.75, 22.25)], PAPER)
    fill([(4, 11), (16, 11), (16, 15.5), (4, 15.5)], YELLOW)
    fill([(4.5, 6.75), (9.5, 6.75), (9.5, 8.25), (4.5, 8.25)], INK)
    fill([(4.5, 18.25), (12.5, 18.25), (12.5, 19.75), (4.5, 19.75)], INK)
    image.resize((20 * scale, 24 * scale), Image.Resampling.LANCZOS).save(
        FOLDER / "mark.png", optimize=True
    )


LOOPS: dict[str, Callable[[], Iterable[tuple[Image.Image, int]]]] = {
    "code.gif": code_picture,
    "password.gif": password_picture,
    "notice.gif": notice_picture,
}

if __name__ == "__main__":
    for name, picture in LOOPS.items():
        save_loop(name, picture())
    save_mark()
