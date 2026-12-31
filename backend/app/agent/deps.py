import uuid
from dataclasses import dataclass, field
from typing import Any

from app.rag.embed import Embedder
from app.rag.search import Passage


@dataclass
class ToolRun:
    name: str
    args: dict[str, Any]
    status: str  # "done" or "failed"
    preview: str
    duration_ms: int


@dataclass
class ChatDeps:
    """Everything one turn may touch. The ids come from the session, never from the model."""

    user_id: uuid.UUID
    workspace_id: uuid.UUID
    embedder: Embedder
    # None means every file. An empty list means no file at all, as in a new project.
    scope: list[uuid.UUID] | None = None
    memories: dict[str, tuple[uuid.UUID, str]] = field(default_factory=dict)  # "M1" -> row
    memory_enabled: bool = True
    length: str = "normal"  # one of the keys of LENGTHS in agent.py, or "normal"
    message_id: uuid.UUID | None = None
    question: str = ""  # numbers of a calculation may come from it
    # Passages retrieved in this turn. Only these can be cited.
    sources: dict[str, Passage] = field(default_factory=dict)
    runs: list[ToolRun] = field(default_factory=list)
    cache: dict[str, Any] = field(default_factory=dict)
    thread_id: uuid.UUID | None = None
    # What the AI made in this turn. It stands under the answer.
    diagrams: list[str] = field(default_factory=list)  # Markdown, with a title and its sources
    files: list[dict] = field(default_factory=list)

    def add_source(self, passage: Passage) -> str:
        for source_id, known in self.sources.items():
            if known.chunk_id == passage.chunk_id:
                return source_id
        source_id = f"S{len(self.sources) + 1}"
        self.sources[source_id] = passage
        return source_id
