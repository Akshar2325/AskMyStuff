"""Uploaded files: in Supabase Storage when its keys are set, otherwise on the local disk."""

import asyncio
from pathlib import Path

import httpx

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


async def _cloud(method: str, key: str, data: bytes | None = None) -> httpx.Response:
    settings = get_settings()
    secret = settings.supabase_secret_key
    headers = {"apikey": secret, "Authorization": f"Bearer {secret}"}
    if data is not None:
        headers |= {"Content-Type": "application/octet-stream", "x-upsert": "true"}
    url = f"{settings.supabase_url}/storage/v1/object/{settings.supabase_bucket}/{key}"
    async with httpx.AsyncClient(timeout=60) as client:
        return await client.request(method, url, content=data, headers=headers)


async def save(key: str, data: bytes) -> None:
    if get_settings().cloud_storage:
        (await _cloud("POST", key, data)).raise_for_status()
    else:
        await asyncio.to_thread(_write, key, data)


async def load(key: str) -> bytes:
    if get_settings().cloud_storage:
        return (await _cloud("GET", key)).raise_for_status().content
    return await asyncio.to_thread(_path(key).read_bytes)


async def delete(key: str) -> None:
    if get_settings().cloud_storage:
        response = await _cloud("DELETE", key)
        # Supabase answers 400 or 404 for a file that is already gone.
        if response.status_code not in (400, 404):
            response.raise_for_status()
    else:
        await asyncio.to_thread(_path(key).unlink, missing_ok=True)
