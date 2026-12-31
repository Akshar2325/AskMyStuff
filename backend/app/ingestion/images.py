"""Pictures made small and clean: upright, on white, without the place and time a camera adds."""

import io
import warnings
from dataclasses import dataclass

from PIL import Image, ImageOps

from app.ingestion.errors import UnreadableFile

SIDE = 1600
PHOTO_SIDE = 2000  # small print on a receipt has to stay readable
# What a picture may take in memory. A JPEG of any camera fits, because it is read at a lower size.
# Making it smaller takes about three times as much, and the server has 512 MB for everything.
MAX_DECODED = 50_000_000
QUALITY = 88
FORMATS = ("PNG", "JPEG", "WEBP", "GIF", "BMP", "TIFF")


@dataclass
class Picture:
    data: bytes  # WebP
    width: int
    height: int


def clean(data: bytes, side: int = SIDE) -> Picture:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # a large picture is refused below
            image = Image.open(io.BytesIO(data), formats=FORMATS)
            if image.format == "JPEG":
                image.draft("RGB", (side, side))
            width, height = image.size
            if width * height * max(len(image.getbands()), 1 + 2 * (image.mode == "P")) > (
                MAX_DECODED
            ):
                raise UnreadableFile(
                    "This picture has too many pixels. Save a smaller copy and upload that."
                )
            image.load()
            return shrink(ImageOps.exif_transpose(image), side)
    except UnreadableFile:
        raise
    except Exception as exc:  # Pillow raises many kinds of error for damaged files
        raise UnreadableFile("This picture is damaged and cannot be opened.") from exc


def shrink(image: Image.Image, side: int = SIDE) -> Picture:
    if image.mode in ("I;16", "I;16L", "I;16B", "I", "F"):
        image = image.convert("I").point(lambda value: value / 256).convert("L")
    elif image.mode not in ("RGB", "RGBA", "L"):
        image = image.convert(
            "RGBA" if "transparency" in image.info or "A" in image.mode else "RGB"
        )
    image.thumbnail((side, side), Image.Resampling.LANCZOS)
    if image.mode == "RGBA":
        # Lines are drawn in black for white paper, and the page behind can be dark.
        paper = Image.new("RGB", image.size, "white")
        paper.paste(image, mask=image.getchannel("A"))
        image = paper
    out = io.BytesIO()
    image.convert("RGB").save(out, format="WEBP", quality=QUALITY, method=4)
    return Picture(out.getvalue(), *image.size)
