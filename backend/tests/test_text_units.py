"""Chunking, parsing, rank fusion and the citation check. No database needed."""

import io
import uuid
import zipfile
from pathlib import Path

import docx
import pytest
from fpdf import FPDF

from app.agent.grounding import check_citations, is_ungrounded, strip_markers
from app.core import ratelimit
from app.ingestion.chunk import TARGET_TOKENS, make_chunks, make_tree
from app.ingestion.parse import DOCX, MD, PDF, Block, UnreadableFile, parse, sniff_mime
from app.rag.search import Passage, fuse
from app.rag.text import best_quote, sentences, stem, token_estimate, words
from tests.conftest import SAMPLES


def passage(content: str, name: str = "a.pdf") -> Passage:
    return Passage(uuid.uuid4(), uuid.uuid4(), name, True, 3, 3, "Deposit", content)


# --- chunking ---


def test_each_section_becomes_its_own_chunk_with_its_page():
    blocks = [
        Block("Guide", 1, 1),
        Block("Rent", 1, 2),
        Block("Rent is due monthly.", 1),
        Block("Pets", 2, 2),
        Block("Cats are fine.", 2),
    ]
    chunks = make_chunks(blocks)
    assert [(c.section, c.content, c.page_start) for c in chunks] == [
        ("Guide > Rent", "Rent is due monthly.", 1),
        ("Guide > Pets", "Cats are fine.", 2),
    ]


def test_long_sections_split_with_overlap_and_a_size_limit():
    text = " ".join(f"Sentence number {i} talks about topic {i}." for i in range(400))
    chunks = make_chunks([Block(text, 1)])
    assert len(chunks) > 3
    assert all(token_estimate(c.content) <= TARGET_TOKENS * 1.3 for c in chunks)
    last_sentence = sentences(chunks[0].content)[-1]
    assert last_sentence in chunks[1].content
    assert "Sentence number 399 talks" in chunks[-1].content


def test_text_without_punctuation_still_splits():
    chunks = make_chunks([Block("word " * 6000, 1)])
    assert all(token_estimate(c.content) <= TARGET_TOKENS * 1.3 for c in chunks)


def test_a_file_of_only_headings_is_kept():
    assert "Beta" in make_chunks([Block("Alpha", 1, 1), Block("Beta", 1, 2)])[0].content


def test_tree_nests_sections_with_page_ranges():
    blocks = [Block("One", 1, 1), Block("One A", 2, 2), Block("Two", 5, 1)]
    tree = make_tree(blocks, page_count=9)
    assert [(n["title"], n["page_start"], n["page_end"]) for n in tree] == [
        ("One", 1, 5),
        ("Two", 5, 9),
    ]
    assert tree[0]["children"][0]["title"] == "One A"


# --- parsing ---


def test_pdf_headings_and_pages_are_found():
    parsed = parse((SAMPLES / "rental-agreement.pdf").read_bytes(), PDF, 200)
    headings = [b.text for b in parsed.blocks if b.level]
    assert parsed.paged and parsed.page_count == 2
    assert "4. Deposit" in headings and "8. Entry by the landlord" in headings


def test_pdf_paragraphs_keep_a_short_last_line():
    parsed = parse((SAMPLES / "rental-agreement.pdf").read_bytes(), PDF, 200)
    texts = [b.text for b in parsed.blocks]
    assert (
        "The rent includes water and building maintenance. The tenant pays for electricity, gas and internet."
        in texts
    )


def test_docx_reads_headings_and_tables():
    document = docx.Document()
    document.add_heading("Prices", 1)
    table = document.add_table(rows=1, cols=2)
    table.rows[0].cells[0].text, table.rows[0].cells[1].text = "Tea", "3.50"
    out = io.BytesIO()
    document.save(out)
    blocks = parse(out.getvalue(), DOCX, 200).blocks
    assert blocks[0].level == 1
    assert blocks[1].text == "Tea | 3.50"


def test_markdown_ignores_hashes_inside_code():
    blocks = parse(b"# Title\n\n```\n# not a heading\n```\n\nText", MD, 200).blocks
    assert [b.text for b in blocks if b.level] == ["Title"]


def test_page_limit_and_damaged_and_scanned_pdfs():
    pdf = FPDF()
    for _ in range(3):
        pdf.add_page()
    data = bytes(pdf.output())
    with pytest.raises(UnreadableFile, match="limit is 2"):
        parse(data, PDF, 2)
    with pytest.raises(UnreadableFile, match="damaged"):
        parse(b"%PDF-1.7 nonsense", PDF, 200)
    assert parse(data, PDF, 200).empty_pages == [1, 2, 3]


def test_password_protected_pdf_says_so():
    pdf = FPDF()
    pdf.add_page()
    pdf.set_encryption(owner_password="a", user_password="b")
    with pytest.raises(UnreadableFile, match="password protected"):
        parse(bytes(pdf.output()), PDF, 200)


def test_content_must_match_the_extension():
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("evil.txt", "hi")
    for data, extension in [
        (b"just text", ".pdf"),
        (archive.getvalue(), ".docx"),
        (b"\x00\x01binary", ".txt"),
        (b"\xff\xfe\xfa", ".md"),
        (b"%PDF-1.4", ".txt"),
    ]:
        with pytest.raises(UnreadableFile):
            sniff_mime(data, extension)


# --- text helpers and fusion ---


def test_stem_matches_word_forms():
    for group in (
        ["deposits", "deposit"],
        ["charges", "charged", "charge"],
        ["policies", "policy"],
    ):
        assert len({stem(w) for w in group}) == 1, group


def test_sentences_keep_numbers_and_abbreviations_together():
    assert sentences("Rent is 1.5 times, e.g. 300. Pay it. Dr. Lee agrees.") == [
        "Rent is 1.5 times, e.g. 300.",
        "Pay it.",
        "Dr. Lee agrees.",
    ]


def test_fusion_prefers_items_ranked_well_by_both():
    a, b, c, d = (uuid.uuid4() for _ in range(4))
    assert fuse([[a, b, c], [b, d]])[0] == b
    assert len(fuse([[a, b, c], [b, d]], keep=2)) == 2
    assert fuse([[], []]) == []


def _weights(monkeypatch, bold):
    """The fonts of fpdf have no weight, so this says which letters of the page are bold."""
    monkeypatch.setattr(
        "app.ingestion.parse.pdfium_c.FPDFText_GetFontWeight",
        lambda _, index: 700 if bold(index) else 400,
    )


def _pdf(*paragraphs: str) -> bytes:
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Times", size=11)
    for text in paragraphs:
        pdf.multi_cell(90, 5, text, new_x="LMARGIN", new_y="NEXT")
        pdf.ln(6)
    return bytes(pdf.output())


def test_a_pdf_that_is_bold_from_start_to_end_keeps_its_lines(monkeypatch):
    """Bold marks a heading only where the rest is not bold. Some fonts call every weight bold."""
    text = "The tenant pays the rent on the first day of each month and gives sixty days of written notice before the tenancy ends."
    _weights(monkeypatch, lambda index: True)
    assert [(b.level, b.text) for b in parse(_pdf(text), PDF, 10).blocks] == [(None, text)]


def test_a_bold_line_is_still_a_heading_in_a_normal_pdf(monkeypatch):
    _weights(monkeypatch, lambda index: index < len("Deposit"))
    blocks = parse(_pdf("Deposit", "The deposit is returned within 21 days."), PDF, 10).blocks
    assert [b.level is not None for b in blocks] == [True, False]


def test_hindi_and_gujarati_words_of_a_pdf_are_whole():
    """pdfium puts a space where one syllable is drawn with several signs: "कि रा या"."""
    data = (Path(__file__).parent / "files" / "hindi-gujarati.pdf").read_bytes()
    text = " ".join(" ".join(b.text for b in parse(data, PDF, 10).blocks).split())
    assert "किराया हर महीने की पहली तारीख को देना है। देर होने पर 35 रुपये का जुर्माना" in text
    assert "मकान मालिक को 21 दिनों के भीतर जमा राशि लौटानी होगी।" in text
    assert "ભાડું દર મહિનાની પહેલી તારીખે ભરવાનું છે. મોડું થાય તો ૩૫ રૂપિયા દંડ લાગે છે." in text


# --- citations ---


def test_unknown_citations_are_dropped_and_known_ones_described():
    sources = {"S1": passage("Cats are fine. The deposit is returned within 21 days.")}
    text, cited = check_citations("Deposits come back within 21 days [S1]. Really [S9].", sources)
    assert text == "Deposits come back within 21 days [S1]. Really."
    assert [c["id"] for c in cited] == ["S1"]
    assert cited[0]["quotes"] == ["The deposit is returned within 21 days."]
    assert cited[0]["page_start"] == 3


def test_grouped_citations_keep_only_the_real_ids():
    sources = {"S1": passage("One."), "S2": passage("Two.")}
    text, cited = check_citations("Both agree [S2, S7, S1].", sources)
    assert text == "Both agree [S2, S1]."
    assert [(c["id"], c["number"]) for c in cited] == [("S2", 1), ("S1", 2)]


def test_adjacent_citations_share_the_same_claim():
    sources = {
        "S1": passage("Pay rent. The fee is 35."),
        "S2": passage("Fees. A fee of 35 applies."),
    }
    _, cited = check_citations("The late fee is 35. [S1] [S2]", sources)
    assert [c["quotes"] for c in cited] == [["The fee is 35."], ["A fee of 35 applies."]]


def test_strip_markers_and_best_quote():
    assert strip_markers("A [S1]. B [S2, S3].") == "A. B."
    assert best_quote("", "anything") == ""


def test_only_long_or_code_answers_need_a_source():
    long, code = "word " * 200, "```\nprint(1)\n```"
    assert is_ungrounded(long, [], set()) and is_ungrounded(code, [], {"search_documents"})
    assert not is_ungrounded(long, [{"id": "S1"}], set())
    assert not is_ungrounded(code, [{"id": "S1"}], set())
    assert not is_ungrounded(long, [], {"list_documents"})  # file names have no passage
    assert not is_ungrounded("Hello. Which file do you mean?", [], set())


def test_hindi_and_gujarati_words_and_sentences_are_kept_whole():
    assert words("किराया ₹१४५० है।") == ["किराया", "१४५०", "है"]
    assert words("ભાડું દર મહિને") == ["ભાડું", "દર", "મહિને"]
    text = "किराया हर महीने की पहली तारीख को देना है। देर होने पर 35 रुपये लगते हैं।"
    assert len(sentences(text)) == 2
    assert best_quote(text, "देर होने पर कितने रुपये?").startswith("देर होने पर 35")


def test_limits_forget_who_came_long_ago(monkeypatch):
    now = 1_000_000.0
    monkeypatch.setattr(ratelimit.time, "monotonic", lambda: now)
    monkeypatch.setattr(ratelimit, "MANY_KEYS", 3)
    ratelimit.reset()
    for visitor in ("a", "b", "c"):
        ratelimit.check_rate(visitor, 1)
    now += ratelimit.LONGEST - 1
    ratelimit.check_rate("d", 1)
    assert set(ratelimit._hits) == {"a", "b", "c", "d"}  # an hourly limit may still need them
    now += 2
    ratelimit.check_rate("e", 1)
    assert set(ratelimit._hits) == {"d", "e"}
    ratelimit.reset()
