"""The last step of every answer, in the chat and over MCP: what may be shown, and its sources."""

from app.agent import calculator
from app.agent.deps import ChatDeps
from app.agent.grounding import REFUSAL, check_citations, drop_unknown_links, is_ungrounded


def settle(text: str, deps: ChatDeps) -> tuple[str, list[dict], bool]:
    """The checked answer, its citations, and if it had to be replaced."""
    written = "\n".join([deps.question, *(p.content for p in deps.sources.values())])
    said = drop_unknown_links(text, written)
    # Only what the answer itself cites counts here. A sum or a diagram next to it proves nothing
    # about its words.
    alone, cited = check_citations(said, deps.sources)
    known = "\n".join([deps.account, *(line.text for line in deps.memories.values())])
    if is_ungrounded(alone, cited, {run.name for run in deps.runs}, known):
        return REFUSAL, [], True
    # An answer that broke off keeps its diagrams too. They were checked when they were drawn.
    text, citations = check_citations(
        "\n\n".join(part for part in (said, *deps.diagrams) if part),
        deps.sources,
        used=calculator.sources_used(deps.runs),
        worked_out=calculator.results(deps.runs),
    )
    return text, citations, False
