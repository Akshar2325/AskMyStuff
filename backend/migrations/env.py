import asyncio

from alembic import context
from alembic.util import CommandError
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.db.models import Base

# A change to a table waits until every query on it has ended, and all later queries wait behind it.
# So it waits only for a moment, lets everyone else through and tries again. Tests wait less.
LOCK_SECONDS = context.config.attributes.get("lock_seconds", 5)
PAUSE_SECONDS = context.config.attributes.get("pause_seconds", 5)
TRIES = 5
LOCK_NOT_AVAILABLE = "55P03"


def run(connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        # Only for this transaction, so a connection from a pooler goes back as it was.
        connection.execute(text(f"SET LOCAL lock_timeout = {round(LOCK_SECONDS * 1000)}"))
        context.run_migrations()


async def main() -> None:
    engine = create_async_engine(get_settings().database_url)
    try:
        for number in range(1, TRIES + 1):
            try:
                async with engine.connect() as connection:
                    await connection.run_sync(run)
                    await connection.commit()
                return
            except DBAPIError as error:
                if getattr(error.orig, "sqlstate", None) != LOCK_NOT_AVAILABLE:
                    raise
                if number == TRIES:
                    raise CommandError(
                        f"A table was in use each of the {TRIES} times. Nothing was changed. Look "
                        "in pg_stat_activity for a query that does not end, then run this again."
                    ) from error
            context.config.print_stdout("A table is in use, trying again in %s s", PAUSE_SECONDS)
            await asyncio.sleep(PAUSE_SECONDS)
    finally:
        await engine.dispose()


asyncio.run(main())
