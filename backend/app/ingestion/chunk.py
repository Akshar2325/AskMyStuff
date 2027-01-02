"""Split blocks into passages by heading, and build the section tree (the page index)."""

from collections.abc import Iterator
from dataclasses import dataclass

from app.ingestion.parse import Block
from app.rag.text import sentences, token_estimate

TARGET_TOKENS = 600
OVERLAP_TOKENS = 80


@dataclass
class ChunkDraft:
    content: str
    section: str | None
    page_start: int
    page_end: int


def make_chunks(blocks: list[Block]) -> list[ChunkDraft]:
    chunks: list[ChunkDraft] = []
    path: list[tuple[int, str]] = []
    current: list[tuple[str, int]] = []  # (text, page)
    fresh = False  # True once `current` holds more than carried-over overlap

    def section() -> str | None:
        return " > ".join(title for _, title in path) or None

    def flush(carry: bool) -> None:
        nonlocal current, fresh
        if fresh:
            chunks.append(
                ChunkDraft(
                    content="\n\n".join(text for text, _ in current),
                    section=section(),
                    page_start=current[0][1],
                    page_end=current[-1][1],
                )
            )
        current = _overlap(current) if carry and fresh else []
        fresh = False

    for block in blocks:
        if block.level is not None:
            flush(carry=False)
            path = [(level, title) for level, title in path if level < block.level]
            path.append((block.level, block.text))
            continue
        for piece in _split_long(block.text):
            size = sum(token_estimate(text) for text, _ in current)
            if fresh and size + token_estimate(piece) > TARGET_TOKENS:
                flush(carry=True)
            current.append((piece, block.page))
            fresh = True
    flush(carry=False)

    if not chunks and path:  # a file made only of headings
        text = "\n".join(b.text for b in blocks)
        chunks.append(ChunkDraft(text, None, blocks[0].page, blocks[-1].page))
    return chunks


def _split_long(text: str) -> list[str]:
    if token_estimate(text) <= TARGET_TOKENS:
        return [text]
    pieces, current = [], ""
    for sentence in sentences(text):
        # One "sentence" with no punctuation can still be too long.
        while token_estimate(sentence) > TARGET_TOKENS:
            pieces.append(sentence[: TARGET_TOKENS * 4])
            sentence = sentence[TARGET_TOKENS * 4 :]
        if current and token_estimate(current) + token_estimate(sentence) > TARGET_TOKENS:
            pieces.append(current)
            current = ""
        current = f"{current} {sentence}".strip()
    if current:
        pieces.append(current)
    return pieces


def _overlap(current: list[tuple[str, int]]) -> list[tuple[str, int]]:
    text, page = current[-1]
    kept = ""
    for sentence in reversed(sentences(text)):
        if token_estimate(f"{sentence} {kept}") > OVERLAP_TOKENS:
            break
        kept = f"{sentence} {kept}".strip()
    return [(kept, page)] if kept else []


def shorten(tree: list[dict], most: int) -> list[dict]:
    """The outline without its smallest headings, or with some of them, so that an AI can read that
    of a whole book. What is left still covers the file from its first page to its last."""

    def levels(nodes: list[dict]) -> Iterator[int]:
        while nodes:
            yield len(nodes)
            nodes = [child for node in nodes for child in node["children"]]

    def cut(nodes: list[dict], depth: int) -> list[dict]:
        return [n | {"children": cut(n["children"], depth - 1) if depth else []} for n in nodes]

    total, depth = 0, -1
    for count in levels(tree):
        if total + count > most:
            break
        total, depth = total + count, depth + 1
    if depth < 0:
        if most < 1:
            return []
        if most == 1:
            return cut([tree[0] | {"page_end": tree[-1]["page_end"]}], 0)
        last = len(tree) - 1
        return cut([tree[i * last // (most - 1)] for i in range(most)], 0)
    return cut(tree, depth)


def make_tree(blocks: list[Block], page_count: int) -> list[dict]:
    """Nested sections, each with its page range."""
    headings = [b for b in blocks if b.level is not None]
    nodes = []
    for i, heading in enumerate(headings):
        after = next((h for h in headings[i + 1 :] if h.level <= heading.level), None)
        nodes.append(
            {
                "title": heading.text,
                "page_start": heading.page,
                "page_end": max(heading.page, after.page if after else page_count),
                "children": [],
            }
        )
    roots: list[dict] = []
    stack: list[tuple[int, dict]] = []
    for heading, node in zip(headings, nodes, strict=True):
        while stack and stack[-1][0] >= heading.level:
            stack.pop()
        (stack[-1][1]["children"] if stack else roots).append(node)
        stack.append((heading.level, node))
    return roots
