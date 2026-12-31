"""A deploy changes tables while the old version of the API still answers people."""

import asyncio
import io
import time

import pytest
from alembic import command
from alembic.config import Config
from alembic.util import CommandError
from sqlalchemy import text

from app.core.config import BACKEND_DIR
from app.db.session import engine

BEFORE = "0004"  # what comes next adds columns to users


@pytest.fixture
async def alembic_config():
    config = Config(str(BACKEND_DIR / "alembic.ini"), stdout=io.StringIO())
    config.attributes |= {"lock_seconds": 0.3, "pause_seconds": 0.2}
    await asyncio.to_thread(command.downgrade, config, BEFORE)
    await engine.dispose()  # the connections of the app still know the tables as they were
    yield config
    await asyncio.to_thread(command.upgrade, config, "head")
    await engine.dispose()


async def version() -> str:
    async with engine.connect() as db:
        return await db.scalar(text("SELECT version_num FROM alembic_version"))


async def test_a_migration_waits_for_a_slow_query_and_tries_again(alembic_config):
    async with engine.connect() as slow:
        await slow.execute(text("SELECT count(*) FROM users"))  # holds the table until it ends
        upgrade = asyncio.create_task(asyncio.to_thread(command.upgrade, alembic_config, "head"))
        await asyncio.sleep(0.7)  # longer than one try
        assert not upgrade.done()
    await upgrade
    assert await version() > BEFORE


async def test_a_migration_that_cannot_start_gives_up_and_changes_nothing(alembic_config):
    async with engine.connect() as slow:
        await slow.execute(text("SELECT count(*) FROM users"))
        upgrade = asyncio.create_task(asyncio.to_thread(command.upgrade, alembic_config, "head"))
        await asyncio.sleep(0.1)
        # Everyone else gets through between two tries, instead of waiting for the slow one.
        started = time.monotonic()
        async with engine.connect() as other:
            await other.execute(text("SELECT count(*) FROM users"))
        assert time.monotonic() - started < 1
        with pytest.raises(CommandError, match="Nothing was changed"):
            async with asyncio.timeout(10):
                await upgrade
    assert await version() == BEFORE
    assert "trying again" in alembic_config.stdout.getvalue()
