"""Small files of every kind, made here so that the tests can say what is in them."""

import datetime as dt
import io

import openpyxl
import pptx
import xlwt
from fpdf import FPDF
from PIL import Image, ImageDraw
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches

TENANTS = [
    ("Meera Shah", "Lotus House", 12000, dt.date(2026, 4, 1), "Paid"),
    ("Tom Berg", "Lotus House", 9500.5, dt.date(2026, 4, 3), "Late"),
    ("Aiko Mori", "Palm Court", 15250.25, dt.date(2026, 4, 9), "Paid"),
]


def rent_book(rows: int = 3) -> bytes:
    """Two sheets: a title over the table, a merged label, amounts in rupees and a line with the
    total, as people make them."""
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = "Rent"
    sheet.append(["Rent roll 2026"])
    sheet.merge_cells("A1:E1")
    sheet.append([])
    sheet.append(["Tenant", "Building", "Rent", "Due", "Status"])
    for number in range(rows):
        sheet.append(TENANTS[number % 3])
        sheet.cell(4 + number, 3).number_format = "[$₹-4009]#,##0"
        sheet.cell(4 + number, 4).number_format = "d mmm yyyy"
    total = sum(TENANTS[number % 3][2] for number in range(rows))
    sheet.append(["Total", None, total])
    tax = book.create_sheet("Tax")
    tax.append(["Year", "Rate"])
    tax.append([2025, 0.18])
    tax.append([2026, 0.125])
    for row in (2, 3):
        tax.cell(row, 2).number_format = "0.0%"
    return saved(book)


def saved(book) -> bytes:
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def old_book() -> bytes:
    book = xlwt.Workbook()
    sheet = book.add_sheet("Meters")
    for column, name in enumerate(["Room", "Read on", "Units"]):
        sheet.write(0, column, name)
    sheet.write_merge(1, 2, 0, 0, "Kitchen")
    for row, (day, units) in enumerate([(dt.date(2024, 3, 9), 41.5), (dt.date(2024, 4, 9), 58)], 1):
        sheet.write(row, 1, day, xlwt.easyxf(num_format_str="D-MMM-YY"))
        sheet.write(row, 2, units)
    return saved(book)


def picture(size=(640, 420), color="crimson") -> Image.Image:
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((40, 40, size[0] - 40, size[1] - 40), outline="black", width=6)
    draw.ellipse((90, 90, size[0] // 2, size[1] - 90), fill=color)
    return image


def as_bytes(image: Image.Image, kind: str = "PNG", **options) -> bytes:
    out = io.BytesIO()
    image.save(out, format=kind, **options)
    return out.getvalue()


def deck() -> bytes:
    slides = pptx.Presentation()
    first = slides.slides.add_slide(slides.slide_layouts[1])
    first.shapes.title.text = "Roof repair"
    first.placeholders[1].text = "The roof is repaired in May.\nThe scaffold stays for nine days."
    first.notes_slide.notes_text_frame.text = "Tell the tenants two weeks before."
    second = slides.slides.add_slide(slides.slide_layouts[5])
    second.shapes.title.text = "Costs"
    table = second.shapes.add_table(2, 2, Inches(1), Inches(2), Inches(4), Inches(1)).table
    for cell, text in zip(table.iter_cells(), ["Item", "Price", "Tiles", "4,200"], strict=True):
        cell.text = text
    data = CategoryChartData()
    data.categories = ["2025", "2026"]
    data.add_series("Repairs", (1200, 4200))
    where = (Inches(1), Inches(4), Inches(4), Inches(2))
    second.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, *where, data)
    third = slides.slides.add_slide(slides.slide_layouts[6])
    third.shapes.add_picture(io.BytesIO(as_bytes(picture())), Inches(1), Inches(1), Inches(5))
    box = third.shapes.add_textbox(Inches(1), Inches(5), Inches(5), Inches(1))
    box.text_frame.text = "Figure 1: The broken tile"
    return saved(slides)


def handbook() -> bytes:
    """Three pages with the same logo, a photo with a caption, a drawn diagram, and a table."""
    pdf = FPDF()
    logo = as_bytes(Image.new("RGB", (200, 90), "navy"))
    for page in range(3):
        pdf.add_page()
        pdf.image(io.BytesIO(logo), x=165, y=8, w=32)
        pdf.set_font("Helvetica", "B", 16)
        pdf.set_xy(10, 30)
        pdf.cell(0, 8, ["Boiler", "Starting it", "Parts"][page], new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", size=11)
        pdf.multi_cell(0, 6, "Read this page before you touch the boiler of the house. " * 3)
        if page == 0:
            pdf.image(io.BytesIO(as_bytes(picture())), x=30, y=80, w=110)
            pdf.set_xy(30, 155)
            pdf.cell(0, 6, "Figure 1: The red valve under the boiler")
        elif page == 1:
            for left, name in ((20, "Open valve"), (80, "Press start"), (140, "Wait")):
                pdf.rect(left, 90, 40, 16)
                pdf.set_xy(left, 94)
                pdf.cell(40, 8, name, align="C")
            for left in (60, 120):
                pdf.line(left, 98, left + 20, 98)
                pdf.polygon([(left + 20, 98), (left + 16, 96), (left + 16, 100)], style="F")
        else:
            with pdf.table() as table:
                for number in range(12):
                    table.row([f"Part {number}", "A longer name of this part", str(number * 7)])
    return bytes(pdf.output())
