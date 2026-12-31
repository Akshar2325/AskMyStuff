"""Sums are exact, and every number in them comes from a passage or from the question."""

import pytest

from app.agent.calculator import MAX_VALUES, Value, calculate
from app.core.errors import AppError

BILLS = "Invoice March: 1,200.50\n\nInvoice April: 1,350.25\n\nInvoice May: 999.99"
TEXTS = {
    "S1": "The rent is 1,450.00 a month. The deposit is Rs 1,50,000. The rate is 5% or 0.125.",
    "S2": "Miete: 1.234 Euro. Turnover was 1.2 million. The fee is 3.",
    "question": "What do I pay for 7 months?",
}


def value(amount: str, source: str = "S1", name: str = "a") -> Value:
    return Value(name=name, label="Rent", amount=amount, source=source)


def refused(formula: str, *values: Value) -> str:
    with pytest.raises(AppError) as error:
        calculate(formula, list(values), TEXTS)
    return error.value.values["hint"]


@pytest.mark.parametrize(
    ("formula", "values", "expected"),
    [
        ("a * 12", [value("1450")], ("17400", False)),
        ("a * 12", [value("1450.00")], ("17400.00", False)),
        ("a * n", [value("1450"), value("7", "question", "n")], ("10150", False)),
        ("sum()", [value("1450"), value("150000", name="b")], ("151450", False)),
        ("average(a, b)", [value("1450"), value("150000", name="b")], ("75725", False)),
        ("a / b", [value("1450"), value("3", "S2", "b")], ("483.333333", True)),
        ("-a + max(a, b)", [value("1450"), value("150000", name="b")], ("148550", False)),
        ("a * p / 100", [value("1450"), value("5", name="p")], ("72.5", False)),
        ("a * 0.1 + a * 0.2", [value("1450")], ("435.0", False)),
        ("a", [value("0.125")], ("0.125", False)),
        ("a", [value("1234", "S2")], ("1234", False)),
        ("a", [value("1200000", "S2")], ("1200000", False)),
    ],
)
def test_results_are_exact(formula, values, expected):
    assert calculate(formula, values, TEXTS) == expected


def test_a_number_must_be_where_it_is_said_to_be():
    assert "is not in S1" in refused("a", value("1460"))
    assert "is not in S2" in refused("a", value("1450", "S2"))
    assert "no source" in refused("a", value("1450", "S9"))
    assert "digits" in refused("a", value("1,450"))
    # A thousand or a bit more than one: the model has to say which.
    assert "1234 if it is a whole number" in refused("a", value("1.234", "S2"))


@pytest.mark.parametrize(
    "formula",
    [
        "__import__('os')",
        "a.real",
        "a ** 9",
        "[a]",
        "b",
        "a if a else a",
        "sum(a, key=1)",
        "'x'",
        "a +",
        "True",
        "",
    ],
)
def test_a_formula_can_do_nothing_but_sums(formula):
    assert refused(formula, value("1450"))


def test_limits_and_names():
    assert "divides by zero" in refused("a / 0", value("1450"))
    assert "at most" in refused(
        "sum()", *[value("1450", name=f"v{i}") for i in range(MAX_VALUES + 1)]
    )
    assert "at most" in refused("a+" * 200 + "a", value("1450"))
    assert "is no name" in refused("a", value("1450"), value("1450"))
    assert "is no name" in refused("a", value("1450", name="sum"))
    assert "Give the numbers" in refused("1 + 1")


async def test_an_answer_adds_up_and_shows_its_numbers(client):
    await client.upload("bills.txt", BILLS.encode())
    answer = await client.ask("How much are the invoices in total?")
    # The list comes first, because a sum could also be about a whole table.
    assert answer.tools == ["list_documents", "search_documents", "calculate"]
    assert "3550.74" in answer.text
    # The total stands in no passage. That is no reason to call the source weak.
    assert answer.citations and not answer.citations[0]["weak"]
    assert len(answer.citations[0]["quotes"]) >= 3

    saved = (await client.get(f"/threads/{answer.thread_id}")).json()["messages"][1]["parts"]
    step = next(p for p in saved if p["type"] == "tool-calculate")
    assert [v["amount"] for v in step["input"]["values"]] == ["1200.50", "1350.25", "999.99"]
    detail = [p["data"] for p in saved if p["type"] == "data-tool"][-1]
    assert detail["preview"] == "3550.74"


def test_sources_of_a_calculation_are_listed_even_if_the_answer_forgets_them():
    import uuid

    from app.agent.grounding import check_citations
    from app.rag.search import Passage

    passage = Passage(
        chunk_id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        document_name="bills.txt",
        paged=False,
        page_start=1,
        page_end=1,
        section=None,
        content=BILLS,
    )
    text, cited = check_citations(
        "It is 3550.74.", {"S1": passage}, [("S1", "Invoice March 1200.50")]
    )
    assert text == "It is 3550.74." and cited[0]["quotes"] == ["Invoice March: 1,200.50"]
