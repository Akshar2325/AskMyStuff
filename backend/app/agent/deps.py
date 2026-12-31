import uuid
from dataclasses import dataclass, field
from typing import Any

from app.memory.service import Line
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
    memories: dict[str, Line] = field(default_factory=dict)  # "M1" -> line
    in_prompt: list[str] = field(default_factory=list)  # the keys of those in the instructions
    memory_enabled: bool = True
    length: str = "normal"  # one of the keys of LENGTHS in agent.py, or "normal"
    memory_auto: bool = True
    account: str = ""  # name, email and so on, for the instructions. Empty with memory off
    changes: list[dict] = field(default_factory=list)  # what was done to memory in this turn
    thread_id: uuid.UUID | None = None
    message_id: uuid.UUID | None = None
    question: str = ""  # numbers of a calculation may come from it
    # Passages retrieved in this turn. Only these can be cited.
    sources: dict[str, Passage] = field(default_factory=dict)
    runs: list[ToolRun] = field(default_factory=list)
    cache: dict[str, Any] = field(default_factory=dict)
    # What the AI made in this turn. It stands under the answer.
    diagrams: list[str] = field(default_factory=list)  # Markdown, with a title and its sources
    files: list[dict] = field(default_factory=list)

    def add_source(self, passage: Passage) -> str:
        for source_id, known in self.sources.items():
            same = (known.chunk_id, known.proof, known.rows)
            if same == (passage.chunk_id, passage.proof, passage.rows):
                return source_id
        source_id = f"S{len(self.sources) + 1}"
        self.sources[source_id] = passage
        return source_id

    def add_memory(self, line: Line) -> str:
        for key, known in self.memories.items():
            if known.id == line.id:
                self.memories[key] = line
                return key
        key = f"M{max((int(key[1:]) for key in self.memories), default=0) + 1}"
        self.memories[key] = line
        return key
