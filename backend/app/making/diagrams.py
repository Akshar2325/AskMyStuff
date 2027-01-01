"""Mermaid diagrams: checked before anyone sees them, and drawn for files.

The website draws them itself. Checking them here tells the AI what is wrong, so it can repair it.
"""

import json
import re

import merman

from app.agent.grounding import MARKER
from app.core.errors import AppError

MAX_CHARS = 4000
KINDS = [
    *["flowchart", "graph", "sequenceDiagram", "classDiagram", "stateDiagram", "stateDiagram-v2"],
    *["erDiagram", "mindmap", "timeline", "pie", "gantt", "quadrantChart", "journey"],
    *["xychart", "xychart-beta"],
]

# Settings, links and scripts have no place in a drawing of what a file says.
_UNWANTED = re.compile(
    r"%%\{|^\s*---|^\s*(?:click|callback|link|links|href)\b|javascript:", re.I | re.M
)
_FENCE = re.compile(r"^```(?:mermaid)?\s*\n(.*?)\n?```$", re.S)
_OPTIONS = json.dumps(
    {"version": 4, "svg": {"pipeline": "readable"}, "resources": {"profile": "constrained"}}
)


def wrong(hint: str) -> AppError:
    message = "This diagram could not be drawn."
    return AppError(422, "bad_diagram", message, values={"hint": hint})


def check(source: str) -> str:
    """The diagram, ready to be put into an answer. Fails with a hint for the AI."""
    source = source.strip()
    if fenced := _FENCE.match(source):
        source = fenced[1].strip()
    if not source or len(source) > MAX_CHARS:
        raise wrong(f"Write a diagram of at most {MAX_CHARS} characters.")
    if _UNWANTED.search(source):
        raise wrong("Leave out settings, front matter, links and click actions.")
    if source.split()[0] not in KINDS:
        raise wrong(f"Start with one of: {', '.join(KINDS)}.")
    if "```" in source or MARKER.search(source):
        raise wrong("Leave out ``` and source ids such as [S1]. Give the ids in source_ids.")
    result = merman.Merman().validate(source, _OPTIONS)
    if not result.valid:
        raise wrong(f"Mermaid cannot read this: {result.error}. Put labels in double quotes.")
    return source


def as_svg(source: str) -> str | None:
    """For a PDF or a Word file. None when it cannot be drawn, and then its text is shown."""
    try:
        return merman.Merman().render_svg(source, _OPTIONS)
    except merman.MermanError:
        return None
