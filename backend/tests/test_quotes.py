"""Which line of a passage is marked as the proof, and when none may be."""

import pytest
from sqlalchemy import select

from app.agent.grounding import check_citations, saved_citations
from app.db.models import Message
from app.db.session import SessionLocal
from app.rag.text import best_quote, numbers, numbers_of_file, sentences
from evals import claims
from tests.test_text_units import passage

LEASE = "The deposit is held in a separate account. The landlord must return it within 21 days. Rent is 1,450 per month."


@pytest.mark.parametrize("name", claims.FILES)
def test_no_wrong_line_is_marked_on_the_example_claims(name):
    right, wanted, wrong = claims.lines(name)
    assert wrong == []
    assert right / wanted >= 0.85  # the rest marks the whole passage, which is not wrong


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


def test_a_claim_that_no_line_proves_is_cited_without_a_quote():
    sources = {"S1": passage(LEASE)}
    text, cited = check_citations("आपका पैसा सुरक्षित रहता है। [S1]", sources)
    assert text.endswith("[S1]") and cited[0]["quotes"] == []
    # A second claim that has its line still gets it.
    _, cited = check_citations("Your money is safe [S1]. The rent is 1,450 [S1].", sources)
    assert cited[0]["quotes"] == ["Rent is 1,450 per month."]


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
