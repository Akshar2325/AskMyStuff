"""Exact sums for the agent, with numbers that really are in the files.

A language model is often wrong with sums, and may use a number that nobody wrote. Here every number
is looked up in the passage it is said to come from, and Python does the rest with decimals.
"""

import ast
import re
from collections.abc import Callable
from decimal import Decimal, DivisionByZero, InvalidOperation, Overflow, localcontext

from pydantic import BaseModel, Field

from app.core.errors import AppError
from app.rag.numbers import numbers_of_file

MAX_VALUES = 60
MAX_FORMULA = 300
MAX_DECIMALS = 6
QUESTION = "question"

_PLAIN = re.compile(r"-?\d{1,18}(?:\.\d{1,10})?")
_AS_WRITTEN = re.compile(r"\d+\.\d+")


class Value(BaseModel):
    """One number of the calculation."""

    name: str = Field(description="A short name for the formula, such as a or rent", max_length=30)
    label: str = Field(description="What the number is, in the language of the question")
    amount: str = Field(description="Digits with a point for decimals and nothing else: 1450.50")
    source: str = Field(description='The id of its passage, such as S1, or "question"')


def _wrong(hint: str) -> AppError:
    """The hint is for the model, so it can try again. People read the plain sentence."""
    message = "These numbers could not be confirmed."
    return AppError(422, "bad_calculation", message, values={"hint": hint})


def _amount(value: Value, texts: dict[str, str]) -> Decimal:
    written = value.amount.strip()
    if not _PLAIN.fullmatch(written):
        raise _wrong(f'Write "{written}" with digits and a point for decimals only, like 1450.50.')
    text = texts.get(value.source)
    if text is None:
        raise _wrong(f'There is no source "{value.source}" in this turn.')
    amount = abs(Decimal(written))
    # "1.234" is a thousand in one country and a bit more than one in another.
    if re.fullmatch(r"-?[1-9]\d{0,2}\.\d{3}", written):
        whole = written.replace(".", "")
        raise _wrong(f'Write "{written}" as {whole} if it is a whole number, or as {written}0.')
    there = {Decimal(n) for n in [*numbers_of_file(text), *_AS_WRITTEN.findall(text)] if n}
    if amount not in there:
        raise _wrong(f"{written} is not in {value.source}. Take each number from its passage.")
    return Decimal(written)


_OPERATIONS: dict[type, Callable[[Decimal, Decimal], Decimal]] = {
    ast.Add: lambda a, b: a + b,
    ast.Sub: lambda a, b: a - b,
    ast.Mult: lambda a, b: a * b,
    ast.Div: lambda a, b: a / b,
}
_FUNCTIONS: dict[str, Callable[[list[Decimal]], Decimal]] = {
    "sum": lambda values: sum(values, Decimal(0)),
    "average": lambda values: sum(values, Decimal(0)) / len(values),
    "min": min,
    "max": max,
    "count": lambda values: Decimal(len(values)),
}


def _solve(node: ast.expr, values: dict[str, Decimal], formula: str) -> Decimal:
    """Only the few things a formula needs. Anything else that Python knows is refused."""
    match node:
        case ast.BinOp() if type(node.op) in _OPERATIONS:
            left = _solve(node.left, values, formula)
            return _OPERATIONS[type(node.op)](left, _solve(node.right, values, formula))
        case ast.UnaryOp(op=ast.USub()):
            return -_solve(node.operand, values, formula)
        case ast.Name(id=name) if name in values:
            return values[name]
        case ast.Constant(value=int() | float()) if not isinstance(node.value, bool):
            return Decimal(ast.get_source_segment(formula, node) or "")
        case ast.Call(func=ast.Name(id=name), args=args, keywords=[]) if name in _FUNCTIONS:
            # Without anything in the brackets it means every number.
            chosen = [_solve(arg, values, formula) for arg in args] or list(values.values())
            return _FUNCTIONS[name](chosen)
    raise _wrong(
        "Use only the names of the values, numbers, + - * / ( ) and sum(), average(), min(), max() "
        "or count()."
    )


def calculate(formula: str, values: list[Value], texts: dict[str, str]) -> tuple[str, bool]:
    """The result, and if it had to be rounded. `texts` has what each source says."""
    if not values:
        raise _wrong("Give the numbers in values.")
    if len(values) > MAX_VALUES or len(formula) > MAX_FORMULA:
        raise _wrong(f"Use at most {MAX_VALUES} numbers and a formula of {MAX_FORMULA} characters.")
    known: dict[str, Decimal] = {}
    for value in values:
        if value.name in known or value.name in _FUNCTIONS or not value.name.isidentifier():
            raise _wrong(f'"{value.name}" is no name for a number. Use a different one for each.')
        known[value.name] = _amount(value, texts)
    formula = formula.strip()
    try:
        tree = ast.parse(formula, mode="eval")
        with localcontext(prec=40):
            exact = _solve(tree.body, known, formula)
            shown = exact.quantize(Decimal(1).scaleb(-MAX_DECIMALS))
    except (DivisionByZero, InvalidOperation, Overflow):
        raise _wrong("This has no result, for example because it divides by zero.") from None
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        raise _wrong("This formula cannot be read.") from None
    if shown != exact:
        return f"{shown.normalize():f}", True
    return f"{exact:f}", False


def results(runs: list) -> set[str]:
    """What was worked out in this turn. These numbers stand in no passage, and that is right."""
    return {run.preview for run in runs if run.name == "calculate" and run.status == "done"}


def sources_used(runs: list) -> list[tuple[str, str]]:
    """Each source of a calculation, with what was taken from it."""
    return [
        (value["source"], f"{value['label']} {value['amount']}")
        for run in runs
        if run.name == "calculate" and run.status == "done"
        for value in run.args["values"]
        if value["source"] != QUESTION
    ]
