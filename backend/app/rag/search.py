"""Hybrid search: vector and full-text results merged with Reciprocal Rank Fusion."""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import Select, Text, cast, desc, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Chunk, Document
from app.rag.embed import Embedder

CANDIDATES = 20
KEEP = 8
RRF_K = 60


@dataclass
class Passage:
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    document_name: str
    paged: bool
    page_start: int
    page_end: int
    section: str | None
    content: str


def fuse(rankings: Sequence[Sequence[uuid.UUID]], keep: int = KEEP) -> list[uuid.UUID]:
    scores: dict[uuid.UUID, float] = {}
    for ranking in rankings:
        for rank, item in enumerate(ranking, start=1):
            scores[item] = scores.get(item, 0) + 1 / (RRF_K + rank)
    return sorted(scores, key=lambda item: scores[item], reverse=True)[:keep]


def passages_query(workspace_id: uuid.UUID) -> Select:
    """Every read of file content starts here, so the workspace filter cannot be forgotten."""
    return (
        select(Chunk, Document)
        .join(Document, Document.id == Chunk.document_id)
        .where(Chunk.workspace_id == workspace_id, Document.workspace_id == workspace_id)
    )


def to_passage(chunk: Chunk, document: Document) -> Passage:
    return Passage(
        chunk_id=chunk.id,
        document_id=document.id,
        document_name=document.name,
        paged=document.paged,
        page_start=chunk.page_start,
        page_end=chunk.page_end,
        section=chunk.section,
        content=chunk.content,
    )


async def hybrid_search(
    db: AsyncSession,
    embedder: Embedder,
    workspace_id: uuid.UUID,
    query: str,
    document_ids: Sequence[uuid.UUID] | None = None,
) -> list[Passage]:
    ids = (
        select(Chunk.id)
        .join(Document, Document.id == Chunk.document_id)
        .where(Chunk.workspace_id == workspace_id, Document.status == "ready")
    )
    if document_ids is not None:
        ids = ids.where(Chunk.document_id.in_(document_ids))

    vector = await embedder.embed_query(query)
    # Keeps filtered HNSW searches from returning too few rows.
    await db.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))
    by_vector = await db.scalars(
        ids.where(Chunk.embed_model == embedder.model)
        .order_by(Chunk.embedding.cosine_distance(vector))
        .limit(CANDIDATES)
    )
    # A question rarely shares every word with its answer, so match any word, not all of them.
    any_word = func.replace(cast(func.plainto_tsquery("english", query), Text), "&", "|")
    tsquery = func.to_tsquery("english", any_word)
    by_words = await db.scalars(
        ids.where(Chunk.tsv.op("@@")(tsquery))
        .order_by(desc(func.ts_rank_cd(Chunk.tsv, tsquery)))
        .limit(CANDIDATES)
    )
    best = fuse([list(by_vector), list(by_words)])
    rows = await db.execute(passages_query(workspace_id).where(Chunk.id.in_(best)))
    found = {chunk.id: to_passage(chunk, document) for chunk, document in rows}
    return [found[i] for i in best if i in found]
