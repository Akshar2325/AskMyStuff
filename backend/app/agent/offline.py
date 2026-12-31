"""A stand-in chat model for when there is no API key, and for tests.

It runs through the same agent, tools, streaming and citation check as a real model. It picks a
tool with simple rules and answers with sentences quoted from the passages it gets back. If the
passages do not cover the question, it refuses.
"""

import asyncio
import json
import math
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass

from pydantic_ai.messages import ModelMessage, ModelRequest, ToolReturnPart, UserPromptPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel

from app.agent.grounding import OFF_TOPIC, REFUSAL
from app.core.config import get_settings
from app.memory.service import WORK
from app.rag.text import sentences, terms

# Share of the question's weighted words that a sentence and its passage must cover.
# These three numbers were chosen with evals/questions.json.
MIN_COVERAGE = 0.5
CONTEXT_WEIGHT = 0.6
# How much more a word counts when it appears in none of the passages.
UNSEEN_WEIGHT = 1.5
# How much more a word counts when it is in a heading, because headings name the topic.
HEADING_WEIGHT = 2.0

GREETING = re.compile(
    r"^\s*(hi|hello|hey|good (morning|afternoon|evening)|thanks?|thank you)\b", re.I
)
ABOUT = re.compile(
    r"\b(who are you|what (can|do) you do|how do(es)? (you|this) work|help me use)\b", re.I
)
MAKE = re.compile(
    r"^\s*(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:write|generate|create|compose|give me)\b"
    r".*\b(?:python|javascript|game|script|poem|song|story|essay|joke)\b",
    re.I,
)
REMEMBER = re.compile(r"^\s*(?:please\s+)?remember(?:\s+that)?[:,]?\s+(.+)", re.I | re.S)
FORGET = re.compile(r"^\s*(?:please\s+)?forget(?:\s+that)?[:,]?\s+(.+)", re.I | re.S)
# "Update memory: I like tea to I like coffee"
CHANGE = re.compile(
    r"^\s*(?:please\s+)?(?:update|change)\s+(?:your\s+)?memory[:,]?\s+(.+?)\s+to\s+(.+)",
    re.I | re.S,
)
MY = re.compile(r"\b(?:what(?:'s|\s+is)\s+my\s+(name|email)|who\s+am\s+i)\b", re.I)
RECALL = re.compile(
    r"\bwhat\s+(?:did|have|do)\s+(?:we\s+(?:work|talk|do)|you\s+(?:know|remember)\s+about\s+me)",
    re.I,
)
LIST_FILES = re.compile(
    r"\b(what|which|list|show)\b.{0,20}\b(files|documents|docs)\b(?!.*\b(say|mention|about|cover)\b)",
    re.I,
)
SUMMARIZE = re.compile(r"\b(summar(y|i[sz]e)|overview|tl;?dr)\b", re.I)
ADD_UP = re.compile(r"\b(add up|in total|total of|sum of|altogether)\b", re.I)
DRAW = re.compile(r"\b(draw|diagram|flow ?chart|mind ?map)\b", re.I)
MAKE_FILE = re.compile(
    r"\b(?:make|create|generate|give me|write)\b.*\b(pdf|word|docx|markdown|text|csv|excel|zip)\b",
    re.I | re.S,
)
FORMATS = {"word": "docx", "markdown": "md", "text": "txt", "excel": "xlsx", "zip": "pdf"}
# "Invoice March: 1,200.50"
AMOUNT = re.compile(r"^\W*([^:\n]{2,60}):\s*(\d[\d,]*(?:\.\d+)?)\s*$", re.M)
LENGTH = re.compile(r"^Answer length: (short|detailed)\b", re.M)
COMPARE = re.compile(r"^\s*(?:please\s+)?compare\b", re.I)
# "Compare a.pdf and b.pdf on the deposit": the topic comes after "on".
TOPIC = re.compile(r"\bon\s+(.+?)[?.]?\s*$", re.I | re.S)
OUTLINE = re.compile(r"\b(outline|table of contents|sections|chapters)\b", re.I)
PAGE = re.compile(r"\bpages?\s+(\d+)(?:\s*(?:-|to|and)\s*(\d+))?", re.I)
CALCULATE = {
    "average": re.compile(r"\b(average|mean)\b", re.I),
    "max": re.compile(r"\b(highest|largest|biggest|most expensive|maximum|latest)\b", re.I),
    "min": re.compile(r"\b(lowest|smallest|cheapest|minimum|earliest)\b", re.I),
    "count": re.compile(r"\bhow many (rows|entries|lines)\b", re.I),
    "sum": re.compile(r"\b(total|sum|add up|altogether)\b", re.I),
}
# "total rent per building where status is paid"
GROUP = re.compile(r"\b(?:per|by|for each)\s+(.+?)(?=\s+where\b|[?.]?\s*$)", re.I)
WHERE = re.compile(r"\bwhere\s+(?:the\s+)?(.+?)\s+is\s+(.+?)[?.]?\s*$", re.I)
FOLLOW_UP = re.compile(r"^\s*(and|what about|how about|why|also)\b", re.I)


NOT_REMEMBERED = "Nothing I remember matches that. The Memory page lists everything I have saved."
NOTHING_YET = "I do not remember anything about you yet."


@dataclass
class Call:
    tool: str
    args: dict


def build_offline_model() -> FunctionModel:
    return FunctionModel(stream_function=_stream, model_name="offline")


async def _stream(
    messages: list[ModelMessage], info: AgentInfo
) -> AsyncIterator[str | dict[int, DeltaToolCall]]:
    questions, results = _read(messages)
    step = decide(questions, results, info.instructions or "")
    if isinstance(step, Call):
        yield {
            0: DeltaToolCall(step.tool, json.dumps(step.args), tool_call_id=f"call-{len(results)}")
        }
        return
    delay = get_settings().offline_word_delay
    for piece in re.findall(r"\S+\s*", step):
        yield piece
        if delay:
            await asyncio.sleep(delay)


def _read(messages: list[ModelMessage]) -> tuple[list[str], list[ToolReturnPart]]:
    """The user's questions so far, and the tool results since the latest one."""
    questions: list[str] = []
    results: list[ToolReturnPart] = []
    for message in messages:
        if not isinstance(message, ModelRequest):
            continue
        for part in message.parts:
            if isinstance(part, UserPromptPart):
                questions.append(part.content if isinstance(part.content, str) else "")
                results = []
            elif isinstance(part, ToolReturnPart):
                results.append(part)
    return questions, results


def decide(questions: list[str], results: list[ToolReturnPart], instructions: str) -> Call | str:
    question = questions[-1]
    memories = re.findall(r"^- \[(M\d+)\] (.+)$", instructions, re.M)
    if results:
        # Only what is about the person changes how an answer looks.
        memories = re.findall(r"^- \[(M\d+)\] (.+)$", instructions.split(WORK)[0], re.M)
        length = LENGTH.search(instructions)
        return _after_tool(question, results, memories, questions, length[1] if length else "")
    if match := REMEMBER.match(question):
        return Call("save_memory", {"text": match[1].strip()})
    if match := FORGET.match(question):
        if found := _find(memories, match[1]):
            return Call("forget_memory", {"memory_id": found})
        return NOT_REMEMBERED
    if match := CHANGE.match(question):
        if found := _find(memories, match[1]):
            return Call("update_memory", {"memory_id": found, "text": match[2].strip()})
        return NOT_REMEMBERED
    if match := MY.search(question):
        wanted = (match[1] or "name").lower()
        if found := re.search(rf'^- {wanted}: "(.*)"$', instructions, re.M):
            return f"Your {wanted} is {found[1]}."
        return "Memory is turned off, so I do not know that. You can turn it on in Memory."
    if RECALL.search(question):
        return Call("read_memory", {})
    if GREETING.match(question) and len(terms(question)) <= 3:
        return "Hello. Ask about any file you have uploaded and I will show you the lines I used."
    if ABOUT.search(question):
        return (
            "I answer questions from the files you upload, and only from those files. Each answer "
            "links to the passage it came from. If your files do not cover something, I say so."
        )
    if MAKE.match(question):
        return OFF_TOPIC
    if LIST_FILES.search(question) or any(
        p.search(question) for p in (SUMMARIZE, OUTLINE, PAGE, COMPARE, *CALCULATE.values())
    ):
        return Call("list_documents", {})
    return Call("search_documents", {"query": _search_query(questions)})


def _find(memories: list[tuple[str, str]], words: str) -> str | None:
    wanted = set(terms(words))
    best = max(memories, key=lambda m: len(wanted & set(terms(m[1]))), default=None)
    return best[0] if best and wanted & set(terms(best[1])) else None


def _search_query(questions: list[str]) -> str:
    question = questions[-1]
    if len(questions) > 1 and (FOLLOW_UP.match(question) or len(terms(question)) <= 1):
        return f"{questions[-2]} {question}"
    return question


def _after_tool(
    question: str,
    results: list[ToolReturnPart],
    memories: list,
    questions: list[str],
    length: str,
) -> Call | str:
    last = results[-1]
    data = last.content if isinstance(last.content, dict) else {}
    if "error" in data:
        return str(data["error"])
    if data.get("passages") and DRAW.search(question):
        return _draw(data)
    if data.get("passages") and (wanted := MAKE_FILE.search(question)):
        return _make_file(data, wanted[1].lower())
    match last.tool_name:
        case "draw_diagram":
            return "I drew this from your files."
        case "create_files":
            return f"Your file {data['made']} is ready. [S1]"
        case "save_memory":
            return f"Saved. I will remember: {data['saved']}"
        case "update_memory":
            return f"Done. I will remember this instead: {data['saved']}"
        case "read_memory":
            lines = [f"- {line['text']}" for line in data["lines"]]
            return "\n".join(["This is what I remember:\n", *lines]) if lines else NOTHING_YET
        case "forget_memory":
            return "Done. I have forgotten that."
        case "list_documents" if not LIST_FILES.search(question) and _operation(question):
            step = _table_step(question, data["documents"])
            return step or Call("search_documents", {"query": _search_query(questions)})
        case "calculate_table":
            return _say_results(data)
        case "list_documents":
            return _pick_document_step(question, data["documents"])
        case "get_outline":
            return _format_outline(data)
        case "compare_documents":
            return _quote_both(data["files"])
        case "summarize_document" | "read_pages":
            return _quote_leads(data)
        case "calculate":
            return _add_up(results)
    if ADD_UP.search(question) and (values := _amounts(data.get("passages", []))):
        return Call("calculate", {"formula": "sum()", "values": values})
    reply = compose_answer(_search_query(questions), data.get("passages", []), memories, length)
    if reply:
        return reply
    return f"{REFUSAL} {data['note']}" if data.get("note") else REFUSAL


def _draw(data: dict) -> Call:
    """The sections of the passages, one after the other."""
    passages = {p["section"] or p["file"]: p["id"] for p in data["passages"]}
    names = [name.split(" > ")[-1].replace('"', "")[:60] for name in passages][:8]
    boxes = [f'  b{i}["{name}"]' for i, name in enumerate(names)]
    arrows = [f"  b{i} --> b{i + 1}" for i in range(len(names) - 1)]
    return Call(
        "draw_diagram",
        {
            "title": data["passages"][0]["file"],
            "mermaid": "\n".join(["flowchart TD", *boxes, *arrows]),
            "source_ids": list(passages.values())[:8],
        },
    )


def _make_file(data: dict, kind: str) -> Call:
    ending = FORMATS.get(kind, kind)
    lines = _quote_leads(data)
    if ending in ("csv", "xlsx"):
        rows = re.findall(r"^- (.+) (\[S\d+\])$", lines, re.M)
        cells = [f"| {text.replace('|', ' ')} | {source} |" for text, source in rows]
        lines = "\n".join(["| Text | Source |", "|---|---|", *cells])
    name = re.sub(r"\.\w+$", "", data["passages"][0]["file"])
    file = {"title": f"Notes on {name}", "format": ending, "language": "en", "content": lines}
    return Call("create_files", {"files": [file]} | ({"as_zip": name} if kind == "zip" else {}))


def _amounts(passages: list[dict]) -> list[dict]:
    found = [
        (label, amount, p["id"]) for p in passages for label, amount in AMOUNT.findall(p["text"])
    ]
    if len(found) < 2:
        return []
    return [
        {"name": f"v{i}", "label": label, "amount": amount.replace(",", ""), "source": source}
        for i, (label, amount, source) in enumerate(found[:20])
    ]


def _add_up(results: list[ToolReturnPart]) -> str:
    result, passages = results[-1].content["result"], results[-2].content["passages"]
    used = [p["id"] for p in passages if AMOUNT.search(p["text"])]
    return f"Together that is {result}. [{', '.join(used)}]"


def _operation(question: str) -> str | None:
    if any(p.search(question) for p in (SUMMARIZE, OUTLINE, PAGE, COMPARE)):
        return None
    return next((name for name, words in CALCULATE.items() if words.search(question)), None)


def _table_step(question: str, documents: list[dict]) -> Call | None:
    """The sheet and the column that the question names, or None if no table has them."""

    def best(names: list[str], text: str) -> str | None:
        wanted = set(terms(text))
        name = max(names, key=lambda n: len(wanted & set(terms(n))), default=None)
        return name if name and wanted & set(terms(name)) else None

    where, group = WHERE.search(question), GROUP.search(question)
    asked = WHERE.sub("", GROUP.sub("", question))
    for document in documents:
        for sheet in document.get("sheets", []) if document["status"] == "ready" else []:
            if not (column := best(sheet["columns"], asked)):
                continue
            args = {
                "document_id": document["id"],
                "sheet": sheet["sheet"],
                "column": column,
                "operation": _operation(question),
            }
            if group and (name := best(sheet["columns"], group[1])):
                args["group_by"] = name
            if where and (name := best(sheet["columns"], where[1])):
                args |= {"where_column": name, "where_value": where[2].strip("\"' ")}
            return Call("calculate_table", args)
    return None


def _say_results(data: dict) -> str:
    marks = f" [{', '.join(p['id'] for p in data['passages'])}]" if data["passages"] else ""
    if not data["results"]:
        return REFUSAL
    what = {"sum": "total", "min": "lowest", "max": "highest"}.get(
        data["operation"], data["operation"]
    )
    rows = f"{data['rows_used']} row{'s' * (data['rows_used'] != 1)}"
    if len(data["results"]) == 1 and "group" not in data["results"][0]:
        text = f"The {what} of {data['column']} is {data['results'][0]['result']}, from {rows}."
        text += marks
    else:
        lines = [f"- {r.get('group') or data['column']}: {r['result']}" for r in data["results"]]
        text = f"The {what} of {data['column']}, from {rows}:{marks}\n\n" + "\n".join(lines)
    return "\n\n".join([text, *data["notes"]])


def _pick_document_step(question: str, documents: list[dict]) -> Call | str:
    if not documents:
        return "You have no files yet. Upload one and I can answer questions about it."
    ready = [d for d in documents if d["status"] == "ready"]
    if COMPARE.search(question):
        return _pick_two(question, ready)
    wants_one = any(p.search(question) for p in (SUMMARIZE, OUTLINE, PAGE))
    if not wants_one:
        lines = [f"- {d['name']} ({d['status']})" for d in documents]
        return f"You have {len(documents)} file{'s' * (len(documents) != 1)}:\n\n" + "\n".join(
            lines
        )
    if not ready:
        return "Your files are still being processed. Try again in a moment."
    wanted = set(terms(question))
    chosen = max(ready, key=lambda d: len(wanted & set(terms(re.sub(r"[-_.]", " ", d["name"])))))
    matches = wanted & set(terms(re.sub(r"[-_.]", " ", chosen["name"])))
    if len(ready) > 1 and not matches:
        names = ", ".join(d["name"] for d in ready)
        return f"Which file do you mean? You have {names}."
    if OUTLINE.search(question):
        return Call("get_outline", {"document_id": chosen["id"]})
    if page := PAGE.search(question):
        first = int(page[1])
        return Call(
            "read_pages",
            {"document_id": chosen["id"], "start": first, "end": int(page[2] or first)},
        )
    return Call("summarize_document", {"document_id": chosen["id"]})


def _pick_two(question: str, ready: list[dict]) -> Call | str:
    named = [d for d in ready if d["name"].lower() in question.lower()]
    two = named if len(named) == 2 else ready
    if len(two) != 2:
        return "Which two files should I compare? Name both, or pick them under the question box."
    topic = TOPIC.search(question)
    return Call(
        "compare_documents",
        {
            "first_id": two[0]["id"],
            "second_id": two[1]["id"],
            "topic": topic[1] if topic else "purpose, main points and terms",
        },
    )


def _quote_both(files: list[dict]) -> str:
    parts = [f"**{file['name']}**\n\n{_quote_leads(file)}" for file in files]
    return "\n\n".join(parts)


def _format_outline(data: dict) -> str:
    def lines(nodes: list[dict], depth: int) -> list[str]:
        out = []
        for node in nodes:
            page = f" (page {node['page_start']})" if data["paged"] else ""
            out.append(f"{'  ' * depth}- {node['title']}{page}")
            out += lines(node["children"], depth + 1)
        return out

    if not data["outline"]:
        return f"{data['name']} has no headings I could use to build an outline."
    return f"Sections in {data['name']}:\n\n" + "\n".join(lines(data["outline"], 0))


def _quote_leads(data: dict) -> str:
    """The opening line of each section, cited."""
    seen, lines = set(), []
    for passage in data.get("passages", []):
        lead = next((s for s in sentences(passage["text"]) if len(s) > 30), None)
        if lead and lead not in seen:
            seen.add(lead)
            lines.append(f"- {lead} [{passage['id']}]")
    return "\n".join(lines) or REFUSAL


def compose_answer(
    question: str, passages: list[dict], memories: list = (), length: str = ""
) -> str | None:
    """The best matching sentences with their citations, or None when the match is weak."""
    wanted = set(terms(question))
    if not wanted:
        return None
    options = []
    # A caption stands in the text and with its picture. The one with the picture is worth more.
    pictured = {s for p in passages if p.get("picture") for s in sentences(p["text"])}
    for rank, passage in enumerate(passages):
        name = re.sub(r"[-_.]", " ", passage["file"])
        context = set(terms(f"{name} {passage['section'] or ''} {passage['text']}"))
        for position, sentence in enumerate(sentences(passage["text"])):
            if sentence in pictured and not passage.get("picture"):
                continue
            options.append((rank, position, passage["id"], sentence, set(terms(sentence)), context))
    if not options:
        return None

    headings = set(terms(" ".join(p["section"] or "" for p in passages)))

    # Rare words matter most. A word that appears nowhere is the strongest sign of no answer.
    def weight(term: str) -> float:
        seen_in = sum(term in words for *_, words, _ in options)
        base = math.log(1 + len(options) / (1 + seen_in))
        if term in headings:
            return base * HEADING_WEIGHT
        return base if seen_in else base * UNSEEN_WEIGHT

    weights = {term: weight(term) for term in wanted}
    total = sum(weights.values())

    def coverage(option: tuple) -> float:
        *_, words, context = option
        direct = wanted & words
        nearby = (wanted & context) - words
        if not direct:
            return 0.0
        return (
            sum(weights[t] for t in direct) + CONTEXT_WEIGHT * sum(weights[t] for t in nearby)
        ) / total

    scored = sorted(((coverage(o), o) for o in options), key=lambda x: (-x[0], x[1][0], x[1][1]))
    best = scored[0][0]
    if best < MIN_COVERAGE:
        return None
    style = " ".join(text.lower() for _, text in memories)
    short = length == "short" or (not length and re.search(r"\b(short|brief|concise)\b", style))
    limit, close = (1, 0.8) if short else (8, 0.5) if length == "detailed" else (3, 0.8)
    picked = [o for score, o in scored if score >= best * close][:limit]
    picked.sort(key=lambda o: (o[0], o[1]))
    lines = [f"{sentence} [{source_id}]" for _, _, source_id, sentence, *_ in picked]
    if re.search(r"\bbullet", style) or len({o[2] for o in picked}) > 1:
        return "\n".join(f"- {line}" for line in lines)
    return " ".join(lines)
