"""File storage on local disk. The deployed version needs Supabase Storage instead."""

import asyncio
from pathlib import Path

from app.core.config import get_settings


def _path(key: str) -> Path:
    root = get_settings().storage_dir.resolve()
    path = (root / key).resolve()
    if not path.is_relative_to(root):
        raise ValueError("storage key escapes the storage folder")
    return path


def _write(key: str, data: bytes) -> None:
    path = _path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


async def save(key: str, data: bytes) -> None:
    await asyncio.to_thread(_write, key, data)


async def load(key: str) -> bytes:
    return await asyncio.to_thread(_path(key).read_bytes)


async def delete(key: str) -> None:
    await asyncio.to_thread(_path(key).unlink, missing_ok=True)
