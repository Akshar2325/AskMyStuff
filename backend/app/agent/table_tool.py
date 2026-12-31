"""The work behind `calculate_table`: exact totals over every row of a sheet.

Search returns a few groups of rows. An AI that adds those up gives a wrong total that looks right.
"""

import asyncio
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import replace

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.deps import ChatDeps
from app.core import heavy
from app.core.errors import AppError
from app.db.models import Chunk, DocTree, Document, TablePart
from app.rag.search import Passage, passages_query, to_passage
from app.rag.table_math import OPERATIONS, Answer, calculate, show

MAX_PASSAGES = 3
LISTED_ROWS = 5  # quoted word for word with the answer. More would bury it.
MAX_NAMES = 40
# A table of 50,000 rows takes some memory, and the server has little.
_one_table = asyncio.Semaphore(1)

NAMES = {
    "sum": "Sum",
    "average": "Average",
    "min": "Lowest",
    "max": "Highest",
    "count": "Count",
}


async def sheets_of(db: AsyncSession, document_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, list]:
    """The sheets and columns of tables, so that the AI can name them."""
    trees = await db.scalars(select(DocTree).where(DocTree.document_id.in_(list(document_ids))))
    return {
        tree.document_id: [
            {
                "sheet": node["title"],
                "rows": node["rows"],
                "columns": node["columns"][:MAX_NAMES],
            }
            for node in tree.tree
            if "columns" in node
        ]
        for tree in trees
    }


async def work_out(
    db: AsyncSession,
    deps: ChatDeps,
    document: Document,
    sheet: str | None,
    column: str,
    operation: str,
    where: tuple[str, str] | None,
    group_by: str | None,
) -> tuple[dict, list[Passage], str]:
    """The result for the AI, the passages to cite, and a line for the person who asked."""
    if operation not in OPERATIONS:
        names = ", ".join(OPERATIONS)
        raise AppError(422, "no_operation", f"Use one of these: {names}.", {"names": names})
    sheets = (await sheets_of(db, [document.id])).get(document.id, [])
    if not sheets:
        name = document.name
        raise AppError(422, "no_table", f"{name} is not a table.", values={"name": name})
    # A file with one sheet leaves no doubt, whatever the AI calls it.
    names = [one["sheet"] for one in sheets]
    title = names[0] if len(names) == 1 else names[_pick(names, sheet or "", "sheet")]

    parts = select(TablePart).where(TablePart.document_id == document.id, TablePart.sheet == title)
    first = await db.scalar(parts.where(TablePart.header.is_not(None)).limit(1))
    if first is None:
        raise AppError(422, "no_table", f"{document.name} is not a table.", {"name": document.name})
    header: Sequence[str] = first.header
    at = _pick(header, column, "column")
    condition = (_pick(header, where[0], "column"), where[1]) if where else None
    group = _pick(header, group_by, "column") if group_by else None

    async with _one_table:
        rows = [
            (number, cells)
            for some in await db.scalars(
                parts.with_only_columns(TablePart.rows)
                .where(TablePart.header.is_not(None))
                .order_by(TablePart.seq)
            )
            for number, cells in some
        ]
        answer = await heavy.alone(calculate, rows, at, operation, condition, group)
    passages = await _passages(db, deps.workspace_id, document, title, rows, answer)
    complete = not (document.error or "").startswith("Only the first")
    result = _tell(answer, header[at], operation, complete) | {
        "file": document.name,
        "sheet": title or None,
        "column": header[at],
    }
    return result, passages, _preview(answer, header[at], operation)


def _pick(names: Sequence[str], wanted: str, what: str) -> int:
    """The place of a name, spelled the way an AI may spell it."""

    def simple(text: str) -> str:
        return " ".join(text.casefold().replace("_", " ").split())

    known, name = [simple(one) for one in names], simple(wanted)
    if name in known:
        return known.index(name)
    close = [i for i, one in enumerate(known) if name and (name in one or one in name)]
    if len(close) == 1:
        return close[0]
    options = ", ".join(names[:MAX_NAMES])
    if what == "sheet":
        message = f"There is no sheet called {wanted}. These are there: {options}."
        raise AppError(422, "no_sheet", message, values={"name": wanted, "names": options})
    message = f"There is no column called {wanted}. These are there: {options}."
    raise AppError(422, "no_column", message, values={"name": wanted, "names": options})


def _tell(answer: Answer, column: str, operation: str, complete: bool) -> dict:
    results = [
        ({"group": group.name} if group.name is not None else {})
        | {"result": show(group.value, group.unit), "rows": group.rows}
        | ({"in_row": group.at} if group.at else {})
        for group in answer.groups
    ]
    result: dict = {
        "operation": operation,
        "results": results,
        "rows_used": len(answer.used),
        "rows_skipped": len(answer.skipped) + answer.empty,
    }
    notes = []
    if answer.skipped:
        some = ", ".join(map(str, answer.skipped[:10]))
        notes.append(f"No number in {len(answer.skipped)} rows, such as row {some}.")
    if answer.empty:
        notes.append(f"{answer.empty} rows have nothing in {column}.")
    if answer.totals:
        some = ", ".join(map(str, answer.totals[:10]))
        notes.append(f"Left out because it is a total itself: row {some}.")
    if answer.loose:
        notes.append("No cell is exactly the wanted value. These rows only contain it.")
    if answer.more_groups:
        notes.append(f"{answer.more_groups} more groups are not listed.")
    if len({group.unit for group in answer.groups} - {"", "date"}) > 1:
        notes.append("The column has several units, so there is one result for each.")
    if not complete:
        notes.append("The file has more rows than were read. Say that the result covers a part.")
    if not answer.groups:
        notes.append("No row fits.")
    return result | {"notes": notes}


def _preview(answer: Answer, column: str, operation: str) -> str:
    if not answer.groups:
        return "No row fits"
    if len(answer.groups) > 1:
        return f"{column}: {len(answer.groups)} results from {len(answer.used)} rows"
    [group] = answer.groups
    value = show(group.value, group.unit)
    return f"{NAMES[operation]} of {column}: {value} from {len(answer.used)} rows"


async def _passages(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    document: Document,
    sheet: str,
    rows: list[tuple[int, list]],
    answer: Answer,
) -> list[Passage]:
    """The groups of rows that hold what was used. For the lowest and the highest only its row."""
    used = [group.at for group in answer.groups if group.at] or answer.used
    numbers = [number for number, _ in rows]
    groups = passages_query(workspace_id).where(Chunk.document_id == document.id)
    if sheet:
        groups = groups.where(Chunk.section.startswith(f"{sheet}, row", autoescape=True))
    passages: list[Passage] = []
    left = sorted(used)
    while left and len(passages) < MAX_PASSAGES:
        found = (
            await db.execute(
                groups.where(Chunk.page_end >= left[0]).order_by(Chunk.page_end).limit(1)
            )
        ).first()
        if not found:
            break
        chunk, owner = found
        inside = [n for n in numbers if chunk.page_start <= n <= chunk.page_end]
        lines, wanted = chunk.content.split("\n"), set(left)
        here = [n for n in inside if n in wanted]
        part = here if len(here) < len(inside) else None
        proof = [line for n, line in zip(inside, lines, strict=False) if n in wanted]
        listed = proof if part and len(proof) <= LISTED_ROWS else []
        passages.append(replace(to_passage(chunk, owner), proof=listed, rows=part))
        left = [number for number in left if number > chunk.page_end]
    if passages or not used:
        return passages
    # Only the first rows of a very long table are passages. So the beginning has to do.
    first = await db.execute(groups.order_by(Chunk.seq).limit(1))
    return [replace(to_passage(*row), proof=[]) for row in first]
