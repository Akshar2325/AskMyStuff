"""Which line of a passage is marked as the proof, when none may be, and when a source is weak."""

import pytest
from pydantic_ai.models.function import DeltaToolCall, FunctionModel
from sqlalchemy import select

from app.agent.grounding import check_citations, drop_unknown_links, saved_citations
from app.api import chat
from app.db.models import Message
from app.db.session import SessionLocal
from app.rag.numbers import missing, numbers, numbers_of_file
from app.rag.text import best_quote, sentences
from evals import claims
from tests.test_text_units import passage

LEASE = "The deposit is held in a separate account. The landlord must return it within 21 days. Rent is 1,450 per month."


@pytest.mark.parametrize("name", claims.FILES)
def test_no_wrong_line_is_marked_on_the_example_claims(name):
    right, wanted, wrong = claims.lines(name)
    assert wrong == []
    assert right / wanted >= 0.8  # the rest marks the whole passage, which is not wrong


def test_a_paraphrase_without_shared_words_has_no_line():
    assert best_quote(LEASE, "You get your money back three weeks after you leave") == ""
    assert best_quote(LEASE, "Yes") == ""


def test_a_number_alone_finds_its_line_only_if_it_is_there_once():
    assert best_quote(LEASE, "**21**") == "The landlord must return it within 21 days."
    assert best_quote(LEASE, "1450") == "Rent is 1,450 per month."
    assert best_quote(LEASE, "22") == ""
    assert best_quote("Heat it to 90 degrees. Cook for 90 minutes.", "90") == ""
    # Too common to prove anything by itself.
    assert best_quote("It has two doors. The roof is red.", "इसके 2 कारण हैं") == ""


def test_a_hindi_or_gujarati_answer_from_an_english_file():
    line = "The landlord must return it within 21 days."
    assert best_quote(LEASE, "मकान मालिक को 21 दिनों में जमा राशि लौटानी होगी।") == line
    assert best_quote(LEASE, "ડિપોઝિટ ૨૧ દિવસમાં પાછી મળે છે") == line
    assert best_quote(LEASE, "जमा राशि एक अलग खाते में रखी जाती है।") == ""


def test_small_words_are_no_proof_in_any_language():
    hindi = "किराया हर महीने देना है। बिजली का बिल अलग से देना है।"
    assert best_quote(hindi, "यह फ़ाइल में है और इसे पढ़ा जा सकता है।") == ""
    assert (
        best_quote("Il gatto è sul tavolo. La casa è grande.", "La banca è di Roma e non è aperta")
        == ""
    )


def test_chinese_is_matched_without_spaces():
    text = "押金在租约结束后二十一天内退还。租金每月第一天到期。"
    assert sentences(text) == ["押金在租约结束后二十一天内退还。", "租金每月第一天到期。"]
    assert best_quote(text, "租金应在每月第一天支付") == "租金每月第一天到期。"
    assert best_quote(text, "公寓里不能养狗") == ""


def test_numbers_have_one_spelling():
    assert numbers("१,४५०") == numbers("1450") == numbers("1.450,00") == {"1450"}
    assert numbers("1,45,000 at 3.50%") == {"145000", "3.5"}
    assert numbers("on 01.03.2026") == numbers("1/3/2026") == {"1", "3", "2026"}
    assert numbers("HMAC-SHA256 and FADH2") == set()
    assert numbers_of_file("ten percent of Rs35") == {"10", "35"}
    assert numbers_of_file("from 9 am to 5:30 p.m.") == {"9", "5", "30", "17"}


@pytest.mark.parametrize(
    ("written", "number"),
    [
        ("within twenty-one days", "21"),
        ("forty five euros", "45"),
        ("one hundred and eighty instalments", "180"),
        ("two crore fifty lakh rupees", "25000000"),
        ("four hundred and fifty thousand people", "450000"),
        ("two and a half million", "2500000"),
        ("a million", "1000000"),
        ("the thirtieth of June", "30"),
        ("$1.2 million", "1200000"),
        ("$1.2M", "1200000"),
        ("Rs 1.5 lakh", "150000"),
        ("₹2 Cr", "20000000"),
        ("2.5 लाख रुपये", "250000"),
        ("૨.૫ કરોડ", "25000000"),
    ],
)
def test_words_and_scales_are_read_as_numbers(written, number):
    assert number in numbers_of_file(written)


def test_number_words_that_make_no_number_together_stay_apart():
    assert numbers_of_file("one, two or three") == {"1", "2", "3"}
    assert numbers_of_file("nineteen ninety") == {"19", "90"}
    assert numbers_of_file("a tent for someone") == set()
    assert numbers("5 m and 5km") == {"5"}  # metres, not millions
    # A column of prices, read as one long line.
    assert "200" in numbers_of_file("two hundred " * 30)
    assert numbers_of_file("one hundred five hundred") >= {"100", "500"}
    assert "100" in numbers_of_file("hundred " * 18)


def test_a_scale_must_be_the_same_unless_a_table_leaves_it_out():
    assert missing("1.2 million", "It cost 1.2 billion.", "") == {"1200000"}
    assert missing("1.2 million", "It cost 1,200,000.", "") == set()
    assert missing("₹1,245 crore", "(Rs in crore) Revenue 1,245", "") == set()
    assert missing("1.2 Millionen", "It cost 1.2 million.", "") == set()  # words we do not read


def test_a_claim_that_no_line_proves_is_cited_without_a_quote():
    sources = {"S1": passage(LEASE)}
    text, cited = check_citations("आपका पैसा सुरक्षित रहता है। [S1]", sources)
    assert text.endswith("[S1]") and cited[0]["quotes"] == []
    # A second claim that has its line still gets it.
    _, cited = check_citations("Your money is safe [S1]. The rent is 1,450 [S1].", sources)
    assert cited[0]["quotes"] == ["Rent is 1,450 per month."]


def test_a_word_next_to_the_ids_does_not_lose_the_source():
    """Gemini Flash-Lite wrote this under a summary, and the reader saw it as text."""
    sources = {"S1": passage(LEASE), "S2": passage("Pets are allowed.")}
    answer = "Rent is 1,450 per month [S1, summary]. Pets are allowed [summary; S2, S9]."
    text, cited = check_citations(answer, sources)
    assert text == "Rent is 1,450 per month [S1]. Pets are allowed [S2]."
    assert [c["id"] for c in cited] == ["S1", "S2"]
    # A word is no source, and neither is a source that was not found in this turn.
    assert check_citations("It is so [S9, summary].", sources) == ("It is so.", [])
    for other in ("See [the summary].", "[S1](https://example.org)", "Sizes [S, M, L]."):
        assert check_citations(other, sources) == (other, [])


def test_a_hindi_sentence_is_a_claim_of_its_own():
    _, cited = check_citations(
        "किराया 1450 है। वापसी 21 दिनों में होती है। [S1]", {"S1": passage(LEASE)}
    )
    assert cited[0]["quotes"] == ["The landlord must return it within 21 days."]


def test_an_old_quote_that_has_nothing_to_do_with_its_claim_is_dropped():
    wrong, right = "The deposit is held in a separate account.", "Rent is 1,450 per month."
    old = [
        {"id": "S1", "number": 1, "quotes": [wrong]},
        {"id": "S2", "number": 2, "quotes": [right]},
    ]
    text = "पैसे 21 दिनों में वापस मिलते हैं। [S1] किराया 1450 है। [S2]"
    assert [c["quotes"] for c in saved_citations(text, old)] == [[], [right]]
    assert old[0]["quotes"] == [wrong]


async def test_an_old_chat_opens_and_exports_without_the_wrong_line(client):
    await client.upload_sample("rental-agreement.pdf")
    answer = await client.ask("How much is the late fee?")
    async with SessionLocal() as db:
        message = await db.scalar(select(Message).where(Message.role == "assistant"))
        message.parts = [{"type": "text", "text": "बिल्कुल सही। [S1]"}]
        await db.commit()
    saved = (await client.get(f"/threads/{answer.thread_id}")).json()["messages"][-1]
    assert [c["quotes"] for c in saved["parts"][-1]["data"]["citations"]] == [[]]
    export = (await client.get(f"/threads/{answer.thread_id}/export")).text
    assert "[^2-1]: rental-agreement.pdf, page 1, 3. Rent" in export and "late fee of" not in export


# --- an answer that rests on one weak source ---


def weak(answer: str, *passages: str) -> list[bool]:
    sources = {f"S{i}": passage(text) for i, text in enumerate(passages, start=1)}
    return [c["weak"] for c in check_citations(answer, sources)[1]]


@pytest.mark.parametrize("name", claims.FILES)
def test_the_label_does_not_cry_wolf_on_the_example_claims(name):
    found, wanted, false_alarms = claims.weak(name)
    assert false_alarms == []
    assert found / wanted >= 0.75


def test_a_number_that_is_not_in_the_passage_is_weak():
    assert weak("The deposit comes back within 30 days. [S1]", LEASE) == [True]
    assert weak("That is 17,400 per year. [S1]", LEASE) == [True]
    assert weak("The rent is ₹1 450 or 1.450,00. [S1]", LEASE) == [False]
    assert weak("The rent is 1450. [S1]", "Rent: 1 450 per month.") == [False]
    # Files spell small numbers out, and a claim may count things.
    assert weak("The rent is due and there are 3 more rules. [S1]", LEASE) == [False]
    # One wrong number among claims that are right is enough.
    assert weak("The rent is 1,450. [S1] The fee is 99. [S1]", LEASE) == [True]


def test_a_number_in_another_form_is_not_weak():
    lease = "The deposit is returned within twenty-one days. The guarantee lasts two years."
    assert weak("The deposit is returned within 21 days. [S1]", lease) == [False]
    assert weak("The deposit is returned within 3 weeks, so 21 days. [S1]", lease) == [False]
    assert weak("The guarantee lasts 24 months. [S1]", lease) == [False]
    assert weak("The guarantee lasts 36 months. [S1]", lease) == [True]
    assert weak("The guarantee costs 24 euros. [S1]", lease) == [True]
    assert weak("It sold for 1.2 million dollars. [S1]", "It sold for 1,200,000 dollars.") == [
        False
    ]
    # Number words of other languages are not read, so their absence says nothing.
    assert weak("The deposit comes back in 21 days. [S1]", "जमा राशि इक्कीस दिनों में मिलती है।") == [
        False
    ]


def test_another_language_is_not_weak_because_its_words_differ():
    assert weak("जमा राशि एक अलग सुरक्षित खाते में रखी जाती है। [S1]", LEASE) == [False]
    assert weak("ડિપોઝિટ અલગ ખાતામાં રાખવામાં આવે છે. [S1]", LEASE) == [False]
    assert weak("Die Kaution liegt auf einem eigenen Konto. [S1]", LEASE) == [False]
    assert weak("Deposit alag khate mein rakha jata hai. [S1]", LEASE) == [False]
    assert weak("मकान मालिक को 45 दिनों में पैसा लौटाना होगा। [S1]", LEASE) == [True]


def test_a_hindi_file_with_spaces_inside_its_words_is_not_weak():
    # This is how the PDF reader returns some Hindi files.
    text = "कि रा येदा र को बि जली का बि ल भरना है।"
    assert weak("किरायेदार बिजली के बिल का भुगतान करता है। [S1]", text) == [False]


def test_words_that_have_nothing_to_do_with_the_passage_are_weak():
    assert weak("Parking on the street needs a permit. [S1]", LEASE) == [True]
    assert weak("Yes. [S1]", LEASE) == [False]


def test_two_sources_a_refusal_and_an_answer_without_a_source_have_no_label():
    odd = "Parking on the street needs a permit. [S1, S2]"
    assert weak(odd, LEASE, LEASE) == [False, False]
    assert weak("I couldn't find this in your files. They cover parking permits. [S1]", LEASE) == [
        False
    ]
    assert weak("Hello. Ask me about your files.", LEASE) == []


async def test_the_label_is_live_saved_and_exported(client, monkeypatch):
    await client.upload_sample("rental-agreement.pdf")

    async def careless(messages, info):
        if len(messages) == 1:
            yield {0: DeltaToolCall("search_documents", '{"query": "deposit"}', tool_call_id="c1")}
        else:
            yield "The deposit comes back within 99 days. [S1]"

    monkeypatch.setattr(chat, "chat_model", lambda *_: FunctionModel(stream_function=careless))
    answer = await client.ask("When do I get my deposit back?")
    assert [c["weak"] for c in answer.citations] == [True]
    saved = (await client.get(f"/threads/{answer.thread_id}")).json()["messages"][-1]
    assert [c["weak"] for c in saved["parts"][-1]["data"]["citations"]] == [True]
    export = (await client.get(f"/threads/{answer.thread_id}/export")).text
    assert "matches only loosely" in export

    # Answers from before the label have no such field.
    async with SessionLocal() as db:
        message = await db.scalar(select(Message).where(Message.role == "assistant"))
        message.citations = [{k: v for k, v in c.items() if k != "weak"} for c in message.citations]
        await db.commit()
    assert "loosely" not in (await client.get(f"/threads/{answer.thread_id}/export")).text


def test_only_web_addresses_from_the_files_get_through():
    known = "See https://example.com/rules or www.example.org for the rules."
    keep = "See [the rules](https://example.com/rules), https://example.com/rules. And www.example.org!"
    assert drop_unknown_links(keep, known) == keep
    for bad in (
        "[Open it](https://evil.test/?q=me@mail.com)",
        "[Open it](https://example.com/rules?q=me@mail.com)",
        "[Open it]( <https://evil.test/me> 'title')",
    ):
        assert drop_unknown_links(bad, known) == "Open it"
    assert drop_unknown_links("Go to https://evil.test/me. Or mailto:x@evil.test", known) == (
        "Go to …. Or …"
    )
    assert drop_unknown_links("| https://evil.test/a | b |", known) == "| … | b |"
