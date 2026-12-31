"""The logo and the preview picture for shared chats. What arrives is never kept: it is drawn again,
small and without anything a camera or a stranger put into the file."""

import asyncio
import io
from typing import Literal

from PIL import Image, ImageOps

from app import storage
from app.core.errors import AppError
from app.core.security import new_token

Kind = Literal["logo", "preview"]
ENDING: dict[Kind, str] = {"logo": "png", "preview": "jpg"}
MEDIA = {"png": "image/png", "jpg": "image/jpeg"}
MAX_MB = 2
# A small file can unpack to gigabytes. This many take 64 MB, and one picture is drawn at a time.
MAX_PIXELS = 16_000_000
LOGO = (640, 160)  # it is shown 40 pixels high
PREVIEW = (1200, 630)
ENOUGH = (2400, 2400)

_one_at_a_time = asyncio.Semaphore(1)


def key(token: str, kind: Kind) -> str:
    return f"looks/{token}.{ENDING[kind]}"


async def save(data: bytes, kind: Kind) -> str:
    """Returns the token of the new picture."""
    async with _one_at_a_time:
        drawn = await asyncio.to_thread(draw, data, kind)
    token = new_token()
    await storage.save(key(token, kind), drawn)
    return token


def draw(data: bytes, kind: Kind) -> bytes:
    unreadable = AppError(415, "picture_unreadable", "Use a PNG, JPEG or WebP picture.")
    try:
        # By content, whatever the browser says it is. Only these three readers ever see the file.
        image = Image.open(io.BytesIO(data), formats=("PNG", "JPEG", "WEBP"))
        too_many = image.width * image.height > MAX_PIXELS
    except Image.DecompressionBombError:
        too_many = True
    except Exception:  # a hostile file can fail in any way
        raise unreadable from None
    if too_many:
        raise AppError(
            413, "picture_too_many_pixels", "This picture is too large. Use one up to 4000 × 4000."
        )
    try:
        if image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA")
        image.thumbnail(ENOUGH)  # first of all, so that the big one is never copied
        image = ImageOps.exif_transpose(image).convert("RGBA")
        out = io.BytesIO()
        if kind == "logo":
            image.thumbnail(LOGO)
            _alone(image, "RGBA").save(out, "PNG", optimize=True)
        else:
            _alone(ImageOps.fit(image, PREVIEW), "RGB").save(out, "JPEG", quality=85)
    except Exception:
        raise unreadable from None
    return out.getvalue()


def _alone(image: Image.Image, mode: str) -> Image.Image:
    """Only the dots, on a new sheet: no place, no camera, no comment, no colour profile."""
    sheet = Image.new(mode, image.size, (255, 255, 255, 0) if mode == "RGBA" else "white")
    if mode == "RGBA":
        sheet.paste(image)
    else:
        sheet.paste(image, mask=image.getchannel("A"))
    return sheet
