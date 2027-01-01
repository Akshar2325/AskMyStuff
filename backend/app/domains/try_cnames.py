"""Tries the real CNAMEs.dev once, before people can use it. Nothing is stored here.

    uv run python -m app.domains.try_cnames test.example.com

Use a name that you own and that leads nowhere yet. The domain is added to your account, read,
looked for in the list, and removed again. Each answer is printed, so a difference to what
`app/domains/cnames.py` expects can be seen and mended.
"""

import asyncio
import contextlib
import json
import sys
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.errors import AppError
from app.domains import cnames
from app.domains.names import clean_domain


def _check(right: bool, otherwise: str) -> None:
    if not right:
        raise LookupError(otherwise)


async def run(name: str) -> bool:
    settings = get_settings()
    if not settings.cnames_api_key or not settings.cnames_origin_id:
        print("Set CNAMES_API_KEY and CNAMES_ORIGIN_ID first.")
        return False
    seen: list[httpx.Response] = []
    call = cnames._call

    async def shown(*args: Any, **kwargs: Any) -> httpx.Response:
        response = await call(*args, **kwargs)
        seen.append(response)
        text = response.text[:3000]
        with contextlib.suppress(ValueError):
            text = json.dumps(response.json(), indent=2)[:3000]
        print(f"\n{args[0]} {args[1]} -> {response.status_code}\n{text}")
        return response

    cnames._call = shown
    provider_id = None
    try:
        attached = await cnames.add(name)
        provider_id = attached.id
        print("\nOK: it was added. People would be asked for these records:")
        for record in attached.records:
            print(f"  {record['type']:6}{record['name']}  {record['value']}")
        _check(await cnames.get(provider_id, name) is not None, "it cannot be read")
        print("\nOK: it can be read.")
        found = await cnames.find(name)
        _check(found is not None and found.id == provider_id, "it is not in the list")
        print("\nOK: it is in the list.")
        await cnames.remove(provider_id)
        _check(await cnames.get(provider_id, name) is None, "it is still there")
        provider_id = None
        print("\nOK: it was removed.")
    except cnames.ProviderRefused:
        print("\nNO: CNAMEs.dev refused this name. Try another one that you own.")
        return False
    except (cnames.ProviderDown, LookupError) as exc:
        reason = str(exc) or "there was no useful answer, see the lines above"
        print(f"\nNO: {reason}. Keep CNAMES_ENABLED=false.")
        if provider_id:
            print(f"{name} may still be in your account. Remove it in the dashboard.")
        return False
    finally:
        cnames._call = call
    print("\nThe API works as expected. Next: step 6 in docs/guide/connect-keys.md.")
    return True


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Use: uv run python -m app.domains.try_cnames test.example.com")
    try:
        wanted = clean_domain(sys.argv[1])
    except AppError as error:
        sys.exit(error.message)
    sys.exit(0 if asyncio.run(run(wanted)) else 1)
