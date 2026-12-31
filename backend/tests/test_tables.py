"""Excel and CSV: what is read from them, how a passage looks, and totals over every row."""

import io
import uuid
import zipfile
from decimal import Decimal

import openpyxl
import pytest

from app.ingestion import tables
from app.ingestion.cell_format import show_number
from app.ingestion.parse import CSV, XLSX, UnreadableFile, parse, sniff_mime
from app.ingestion.tables import make_table_chunks, read_csv, read_xls, read_xlsx
from app.rag.table_math import calculate, is_total, read_number, show
from tests.office import old_book, rent_book, saved


def test_a_workbook_is_read_as_people_see_it():
    found = read_xlsx(rent_book())
    rent, tax = found.sheets
    assert (rent.name, rent.header) == ("Rent", ["Tenant", "Building", "Rent", "Due", "Status"])
    assert rent.before == [(1, ["Rent roll 2026", "", "", "", ""])]
    assert [number for number, _ in rent.rows] == [4, 5, 6, 7]
    # What is shown is rounded, and the exact value is kept for totals.
    assert rent.rows[1][1][2:4] == [["₹9,501", "9500.5"], ["3 Apr 2026", "2026-04-03"]]
    assert tax.header == ["Year", "Rate"] and tax.rows[1][1] == ["2026", ["12.5%", "0.125"]]
    title, rows, _ = make_table_chunks(found)
    assert title.content == "Rent roll 2026" and title.section == "Rent, row 1"
    assert rows.section == "Rent, rows 4-7" and (rows.page_start, rows.page_end) == (4, 7)
    assert rows.content.split("\n")[0] == (
        "Tenant: Meera Shah | Building: Lotus House | Rent: ₹12,000 | Due: 1 Apr 2026 | Status: Paid"
    )
    assert found.note is None


def test_an_old_workbook_and_a_label_over_two_rows():
    [sheet] = read_xls(old_book()).sheets
    assert sheet.header == ["Room", "Read on", "Units"]
    assert [[tables.shown(cell) for cell in cells] for _, cells in sheet.rows] == [
        ["Kitchen", "9 Mar 2024", "41.5"],
        ["Kitchen", "9 Apr 2024", "58"],
    ]


@pytest.mark.parametrize(
    ("data", "row"),
    [
        ("Name;Betrag\nÄnne;1.234,56\n".encode("cp1252"), ["Änne", "1.234,56"]),
        ('Name,Note\nAnn,"a, b\nc"\n'.encode("utf-8-sig"), ["Ann", "a, b c"]),
        ("Name\tCity\nJosé\tLima\n".encode("utf-16"), ["José", "Lima"]),
        ("Name\tCity\nJo\tLima\n".encode("utf-16-le"), ["Jo", "Lima"]),
        (b"sep=;\nName;City\nJo;a,b,c\n", ["Jo", "a,b,c"]),
    ],
)
def test_csv_in_any_encoding_and_with_any_separator(data, row):
    assert sniff_mime(data, ".csv") == CSV
    [sheet] = read_csv(data).sheets
    assert sheet.header[0] == "Name" and sheet.rows[0][1] == row


def test_a_table_without_names_gets_letters_and_empty_columns_go():
    [sheet] = read_csv(b"Ann,,12\nTom,,15\n,,\nEva,,9\n").sheets
    assert sheet.header == ["Column A", "Column C"]
    assert sheet.rows[-1] == (4, ["Eva", "9"])  # the number it has in Excel


def test_names_in_two_rows_are_joined():
    book = openpyxl.Workbook()
    sheet = book.active
    for row in (["Item", "Q1", None, "Q2", None], [None, "Jan", "Feb", "Apr", "May"]):
        sheet.append(row)
    for area in ("A1:A2", "B1:C1", "D1:E1"):
        sheet.merge_cells(area)
    sheet.append(["Tea", 1, 2, 3, 4])
    [found] = read_xlsx(saved(book)).sheets
    assert found.header == ["Item", "Q1 Jan", "Q1 Feb", "Q2 Apr", "Q2 May"]


def test_a_formula_gives_its_saved_result_or_a_remark():
    book = openpyxl.Workbook()
    for row in (["Item", "Price"], ["Tea", 3], ["Milk", "=B2*2"]):
        book.active.append(row)
    found = read_xlsx(saved(book))
    assert found.note == tables.NO_RESULTS
    assert found.sheets[0].rows[1][1] == ["Milk", ""]


def test_one_cell_far_away_costs_nothing():
    book = openpyxl.Workbook()
    book.active["A1"], book.active["XFD1048576"], book.active["B900000"] = "x", 1, "y"
    [sheet] = read_xlsx(saved(book)).sheets
    assert [number for number, _ in sheet.rows] == [1, 900000]


def test_long_tables_say_what_was_left_out(monkeypatch):
    lines = "Name,Units\n" + "".join(f"Person {i},{i}\n" for i in range(1, 301))
    monkeypatch.setattr(tables, "MAX_SEARCHED", 100)
    found = read_csv(lines.encode())
    chunks = make_table_chunks(found)
    assert found.note == "Search covers the first 100 of 300 rows. Totals use all of them."
    assert chunks[-1].page_end == 101
    monkeypatch.setattr(tables, "MAX_ROWS", 50)
    found = read_csv(lines.encode())
    assert found.note == "Only the first 49 rows of this file were read. It has more."
    monkeypatch.setattr(tables, "READ_SECONDS", -1)
    assert read_csv(lines.encode()).sheets == []


def test_bad_workbooks_are_refused():
    def book(**parts) -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, text in {"xl/workbook.xml": "<workbook/>", **parts}.items():
                archive.writestr(name, text)
        return out.getvalue()

    with pytest.raises(UnreadableFile, match="damaged"):
        parse(book(), XLSX, 200)
    bomb = book(**{"xl/sharedStrings.xml": b" " * (41 * 1024 * 1024)})
    assert len(bomb) < 100_000
    with pytest.raises(UnreadableFile, match="too large once unpacked"):
        sniff_mime(bomb, ".xlsx")
    locked = b"\xd0\xcf\x11\xe0" + b"\0" * 600 + "EncryptedPackage".encode("utf-16-le")
    with pytest.raises(UnreadableFile, match="password protected"):
        sniff_mime(locked, ".xlsx")
    for data, extension in ((b"PK\x03\x04 broken", ".xlsx"), (b"\x00\x01\x02", ".csv")):
        with pytest.raises(UnreadableFile, match="not a valid"):
            sniff_mime(data, extension)


def test_an_entity_in_a_workbook_is_never_opened(tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("top secret")
    good, out = zipfile.ZipFile(io.BytesIO(rent_book())), io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name in good.namelist():
            text = good.read(name)
            if name == "xl/worksheets/sheet1.xml":
                entity = f'<!DOCTYPE x [<!ENTITY e SYSTEM "file://{secret}">]>'.encode()
                text = text.replace(b"<worksheet", entity + b"<worksheet", 1).replace(
                    b"Tom Berg", b"&e;"
                )
            archive.writestr(name, text)
    with pytest.raises(UnreadableFile, match="damaged"):
        read_xlsx(out.getvalue())


@pytest.mark.parametrize(
    ("value", "code", "text"),
    [
        (0.0525, "0.0%", "5.3%"),
        (1234567, r"[>=10000000]##\,##\,##\,##0;[>=100000]##\,##\,##0;##,##0", "12,34,567"),
        (-50, "#,##0;(#,##0)", "(50)"),
        (1234.5, "_-€* #,##0.00_-", "€1,234.50"),
        (0.1 + 0.2, "General", "0.3"),
    ],
)
def test_number_formats(value, code, text):
    assert show_number(value, code) == text


@pytest.mark.parametrize(
    ("text", "value", "unit"),
    [
        ("1,234.56", "1234.56", ""),
        ("1.234,56", "1234.56", ""),
        ("₹12,34,567/-", "1234567", "₹"),
        ("$ (1,200.50)", "-1200.50", "$"),
        ("12.5 %", "0.125", "%"),
        ("1 234,5", "1234.5", ""),
        ("-3", "-3", ""),
        ("१२३", "123", ""),
    ],
)
def test_numbers_in_every_spelling(text, value, unit):
    number = read_number(text)
    assert number and (number.value, number.unit) == (Decimal(value), unit)


@pytest.mark.parametrize("text", ["12 rows", "2026-04-01", "1,2,3", "1.2.3", "-", "", "B2"])
def test_other_words_are_no_numbers(text):
    assert read_number(text) is None


def test_the_column_decides_what_a_single_comma_means():
    rows = [(1, ["1,5"]), (2, ["2,250"]), (3, ["n/a"]), (4, [""])]
    answer = calculate(rows, 0, "sum")
    assert answer.groups[0].value == Decimal("3.75")
    assert (answer.used, answer.skipped, answer.empty) == ([1, 2], [3], 1)


def test_totals_leave_out_the_total_and_keep_currencies_apart():
    rows = [
        (2, ["a", "₹1,000", "East"]),
        (3, ["b", "2,000", "east"]),
        (4, ["c", "$5", "West"]),
        (5, ["Total", "₹3,000", ""]),
    ]
    answer = calculate(rows, 1, "sum", group_by=2)
    assert [(g.name, show(g.value, g.unit)) for g in answer.groups] == [
        ("East", "₹3,000"),
        ("West", "$5"),
    ]
    assert answer.totals == [5]
    assert is_total(["Grand total:"]) and is_total(["कुल"]) and not is_total(["Total Gas Ltd"])


async def test_a_total_uses_every_row_and_can_be_checked(client):
    uploaded = await client.upload("rents.xlsx", rent_book(300))
    assert uploaded.status_code == 202, uploaded.text
    answer = await client.ask("What is the total rent?")
    assert answer.tools == ["list_documents", "calculate_table"]
    # 100 times each: 12000 + 9500.5 + 15250.25
    assert "The total of Rent is ₹36,75,075, from 300 rows." in answer.text
    assert "row 304" in answer.text  # the line with the total
    assert 1 <= len(answer.citations) <= 3
    first = answer.citations[0]
    assert first["section"].startswith("Rent, rows 4-") and first["page_start"] is None
    assert first["quotes"] == [] and first["weak"] is False and "rows" not in first
    late = await client.ask("What is the total rent where status is late?")
    assert "from 100 rows" in late.text
    # More rows than anyone wants to read under an answer: marked in the table, not quoted.
    assert late.citations[0]["quotes"] == [] and late.citations[0]["rows"][:3] == [5, 8, 11]


async def test_a_total_of_some_rows_marks_them(client):
    await client.upload("rents.xlsx", rent_book())
    answer = await client.ask("What is the total rent where status is late?")
    assert "₹9,500.50, from 1 row" in answer.text
    [cited] = answer.citations
    assert cited["rows"] == [5]
    assert cited["quotes"] == [
        "Tenant: Tom Berg | Building: Lotus House | Rent: ₹9,501 | Due: 3 Apr 2026 | Status: Late"
    ]
    path = f"/documents/{cited['document_id']}/passages/{cited['chunk_id']}"
    table = (await client.get(path)).json()["table"]
    assert table["header"][0] == "Tenant"
    assert [row["number"] for row in table["rows"]] == [4, 5, 6, 7]
    assert table["rows"][1]["cells"][2] == "₹9,501"

    per = await client.ask("Average rent per building")
    assert "- Lotus House: ₹10,750.25" in per.text and "- Palm Court: ₹15,250.25" in per.text
    highest = await client.ask("What is the highest rent?")
    assert "₹15,250.25" in highest.text and "Aiko Mori" in highest.citations[0]["quotes"][0]


async def test_a_question_about_a_row_finds_it_and_the_file_shows_its_sheets(client):
    document = (await client.upload("rents.xlsx", rent_book())).json()["id"]
    answer = await client.ask("When is the rent of Aiko Mori due?")
    assert "9 Apr 2026" in answer.text and answer.citations[0]["section"] == "Rent, rows 4-7"
    detail = (await client.get(f"/documents/{document}")).json()
    assert detail["pages"] is None and detail["status"] == "ready"
    assert [(s["title"], s["rows"], s["columns"][:2]) for s in detail["outline"]] == [
        ("Rent", 4, ["Tenant", "Building"]),
        ("Tax", 2, ["Year", "Rate"]),
    ]
    # Without a table for it, the question goes to the search as before.
    await client.upload_sample("rental-agreement.pdf")
    other = await client.ask("What is the highest late fee?")
    assert "search_documents" in other.tools


async def test_the_tool_explains_what_is_wrong(client, make_client):
    from app.agent import table_tool
    from app.agent.deps import ChatDeps
    from app.core.errors import AppError
    from app.db.models import Document
    from app.db.session import SessionLocal
    from app.rag.embed import get_embedder

    document_id = (await client.upload("rents.xlsx", rent_book())).json()["id"]
    async with SessionLocal() as db:
        document = await db.get(Document, uuid.UUID(document_id))
        deps = ChatDeps(uuid.uuid4(), document.workspace_id, get_embedder())

        async def run(sheet, column, operation="sum", where=None):
            return await table_tool.work_out(
                db, deps, document, sheet, column, operation, where, None
            )

        with pytest.raises(AppError, match="These are there: Rent, Tax"):
            await run("Costs", "Rent")
        with pytest.raises(AppError, match="no column called Price"):
            await run("rent", "Price")
        result, _, preview = await run("RENT", "rent", where=("Due", "2026-04"))
        assert result["results"] == [] or result["rows_used"] == 3
        assert preview
        result, passages, _ = await run("Tax", "Rate", "average")
        assert result["results"] == [{"result": "15.25%", "rows": 2}]
        assert passages[0].section == "Tax, rows 2-3"
