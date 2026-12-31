"""Markdown as plain data. Each kind of file is written from this, so none has to read Markdown.

Nothing in it is code: a text stays a text, whatever characters it has.
"""

from markdown_it import MarkdownIt
from markdown_it.tree import SyntaxTreeNode

_reader = MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"])

# Kinds of words: text, bold, italic, struck, code, break. Kinds of blocks: see `_block`.
Node = dict


def read(markdown: str) -> list[Node]:
    tree = SyntaxTreeNode(_reader.parse(markdown))
    return [block for node in tree.children for block in _block(node)]


def _block(node: SyntaxTreeNode) -> list[Node]:
    match node.type:
        case "heading":
            return [{"kind": "heading", "level": int(node.tag[1]), "words": _words(node)}]
        case "paragraph":
            return [{"kind": "paragraph", "words": _words(node)}]
        case "bullet_list" | "ordered_list":
            items = [
                [b for child in item.children for b in _block(child)] for item in node.children
            ]
            start = int(node.attrs.get("start", 1))
            return [
                {
                    "kind": "list",
                    "ordered": node.type == "ordered_list",
                    "start": start,
                    "items": items,
                }
            ]
        case "blockquote":
            return [{"kind": "quote", "blocks": [b for c in node.children for b in _block(c)]}]
        case "fence" | "code_block":
            language = node.info.strip().split(" ")[0] if node.type == "fence" else ""
            return [{"kind": "code", "language": language, "text": node.content.rstrip("\n")}]
        case "hr":
            return [{"kind": "line"}]
        case "table":
            rows = [
                [_words(cell) for cell in row.children]
                for part in node.children
                for row in part.children
            ]
            return [{"kind": "table", "rows": rows}]
    return [{"kind": "paragraph", "words": [{"kind": "text", "text": node.content}]}]


def _words(node: SyntaxTreeNode) -> list[Node]:
    found: list[Node] = []
    for child in node.children:
        match child.type:
            case "inline":
                found += _words(child)
            case "strong" | "em" | "s":
                kind = {"strong": "bold", "em": "italic", "s": "struck"}[child.type]
                found.append({"kind": kind, "words": _words(child)})
            case "code_inline":
                found.append({"kind": "code", "text": child.content})
            case "softbreak":
                found.append({"kind": "text", "text": " "})
            case "hardbreak":
                found.append({"kind": "break"})
            case "link":  # its address stays readable, and nothing in a made file can be clicked
                found += _words(child)
                address = str(child.attrs.get("href", ""))
                if address and address != plain(_words(child)):
                    found.append({"kind": "text", "text": f" ({address})"})
            case "image":  # never loaded
                found.append({"kind": "text", "text": child.content})
            case _:
                found.append({"kind": "text", "text": child.content})
    return found


def plain(words: list[Node]) -> str:
    def one(word: Node) -> str:
        if "words" in word:
            return plain(word["words"])
        return f"[{word['text']}]" if word["kind"] == "source" else word.get("text", "\n")

    return "".join(one(word) for word in words)


def as_text(blocks: list[Node], indent: str = "") -> str:
    """For a .txt file: the same content without any signs of Markdown."""
    lines: list[str] = []
    for block in blocks:
        match block["kind"]:
            case "heading":
                title = plain(block["words"])
                lines += [title, ("=" if block["level"] == 1 else "-") * min(len(title), 72)]
            case "paragraph":
                lines.append(plain(block["words"]))
            case "list":
                for number, item in enumerate(block["items"], start=block["start"]):
                    sign = f"{number}. " if block["ordered"] else "- "
                    body = as_text(item, " " * len(sign)).strip()
                    lines.append(sign + body.replace("\n\n", "\n"))
            case "quote":
                lines += [f"> {line}" for line in as_text(block["blocks"]).splitlines()]
            case "code":
                lines.append(block["text"])
            case "line":
                lines.append("-" * 24)
            case "table":
                lines += [" | ".join(plain(cell) for cell in row) for row in block["rows"]]
        lines.append("")
    return "\n".join(indent + line if line else "" for line in "\n".join(lines).splitlines())
