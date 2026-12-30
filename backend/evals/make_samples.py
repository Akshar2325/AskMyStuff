"""Writes the three sample documents. All people, places and companies in them are made up.

Run: uv run python -m evals.make_samples
"""

from pathlib import Path

import docx
from fpdf import FPDF

OUT = Path(__file__).parent / "samples"

LEASE = [
    (
        "1. Parties and property",
        [
            "This rental agreement is between Marlowe Court Lettings (the landlord) and Priya Raman (the tenant). It covers Flat 4B, 27 Alder Street, a furnished two-bedroom flat on the second floor.",
            "The flat may be occupied by no more than three people. The tenant must live in the flat as their main home and may not run a business there that brings customers to the building.",
        ],
    ),
    (
        "2. Length of the tenancy",
        [
            "The tenancy starts on 1 March 2026 and runs for twelve months, ending on 28 February 2027.",
            "If neither side gives notice, the tenancy continues month to month on the same terms after the end date.",
        ],
    ),
    (
        "3. Rent",
        [
            "The rent is 1,450 per month, due on the first day of each month by bank transfer.",
            "A payment that arrives more than five days late carries a late fee of 35. The landlord must send a written reminder before charging the late fee.",
            "The landlord may raise the rent once in any twelve-month period, by no more than 4 percent, with sixty days of written notice.",
        ],
    ),
    (
        "4. Deposit",
        [
            "The tenant pays a deposit of 2,175, which is one and a half months of rent. The deposit is held in a separate protected account.",
            "The landlord must return the deposit within 21 days of the end of the tenancy, with a written list of any deductions.",
            "The landlord may keep part of the deposit only for unpaid rent, damage beyond normal wear, or cleaning needed to return the flat to its original condition. Faded paint and worn carpet count as normal wear.",
        ],
    ),
    (
        "5. Utilities",
        [
            "The rent includes water and building maintenance. The tenant pays for electricity, gas and internet.",
            "The tenant must keep the heating at 12 degrees or higher from November to March so that the pipes do not freeze.",
        ],
    ),
    (
        "6. Pets",
        [
            "The tenant may keep one cat or one small dog with written permission. A pet deposit of 300 applies.",
            "Reptiles and birds are not allowed in the building.",
        ],
    ),
    (
        "7. Repairs",
        [
            "The tenant must report any leak, electrical fault or broken lock within 24 hours of noticing it.",
            "The landlord must fix urgent faults, such as no heating or no hot water, within 48 hours of a report. Other repairs must be completed within 14 days.",
            "The tenant may repaint walls only in a colour approved in writing.",
        ],
    ),
    (
        "8. Entry by the landlord",
        [
            "The landlord must give at least 24 hours of written notice before entering the flat, except in an emergency such as fire or flooding.",
            "Visits take place between 9 am and 6 pm on weekdays unless both sides agree on another time.",
        ],
    ),
    (
        "9. Ending the tenancy early",
        [
            "The tenant may end the tenancy early by giving 60 days of written notice and paying a break fee equal to one month of rent.",
            "The break fee is waived if the tenant finds a replacement tenant whom the landlord accepts.",
        ],
    ),
    (
        "10. Subletting and guests",
        [
            "Subletting the whole flat is not allowed. The tenant may rent out one bedroom with written permission from the landlord.",
            "Guests may stay for up to 14 nights in a row.",
        ],
    ),
]

BIOLOGY = [
    (
        "Cell respiration",
        1,
        [
            "Cell respiration is the process that releases energy from glucose and stores it in ATP. It happens in every living cell, all the time.",
        ],
    ),
    (
        "Glycolysis",
        2,
        [
            "Glycolysis takes place in the cytoplasm and does not need oxygen. One molecule of glucose is split into two molecules of pyruvate.",
            "The net gain from glycolysis is two ATP and two NADH for each glucose molecule. Four ATP are made, but two are spent in the first steps.",
        ],
    ),
    (
        "The link reaction",
        2,
        [
            "Pyruvate moves into the mitochondrial matrix, where it loses a carbon as carbon dioxide and joins coenzyme A to form acetyl-CoA.",
        ],
    ),
    (
        "The Krebs cycle",
        2,
        [
            "The Krebs cycle runs in the mitochondrial matrix. Each turn releases two molecules of carbon dioxide and makes three NADH, one FADH2 and one ATP.",
            "Because each glucose gives two acetyl-CoA, the cycle turns twice per glucose molecule.",
        ],
    ),
    (
        "The electron transport chain",
        2,
        [
            "The electron transport chain sits in the inner mitochondrial membrane. NADH and FADH2 pass their electrons along the chain, and the energy pumps protons into the space between the membranes.",
            "Protons flow back through ATP synthase, which makes about 26 to 28 ATP per glucose. Oxygen is the final electron acceptor and combines with protons to form water.",
        ],
    ),
    (
        "Anaerobic respiration",
        1,
        [
            "Without oxygen, the electron transport chain stops and only glycolysis continues. Cells must turn NADH back into NAD+ to keep glycolysis going.",
            "In human muscle, pyruvate is turned into lactate. In yeast, pyruvate is turned into ethanol and carbon dioxide, which is why bread rises.",
        ],
    ),
    (
        "Photosynthesis",
        1,
        [
            "Photosynthesis takes place in chloroplasts. The light-dependent reactions happen in the thylakoid membranes, and the Calvin cycle happens in the stroma.",
            "Chlorophyll absorbs red and blue light most strongly and reflects green light.",
            "Rubisco is the enzyme that fixes carbon dioxide in the Calvin cycle. It is slow, and it sometimes binds oxygen instead, which wastes energy.",
        ],
    ),
    (
        "Exam reminders",
        1,
        [
            "The midterm covers cell respiration and photosynthesis only. Bring a calculator and a ruler.",
            "Lab reports are due by Friday at 5 pm. Late reports lose ten percent per day.",
        ],
    ),
]

HANDBOOK = """# Fernhill API handbook

This handbook is for developers who build on the Fernhill scheduling API.

## Authentication

Every request needs an API key in the `X-Fernhill-Key` header. Keys that start with `fh_test_` work only in the sandbox. Keys that start with `fh_live_` work in production.

A key can be rotated from the dashboard. After a rotation the old key keeps working for 72 hours, so you can deploy the new one without downtime.

## Rate limits

The API allows 600 requests per minute for each key. Bulk endpoints count as ten requests.

When you go over the limit, the API returns status 429 with a `Retry-After` header in seconds. Wait for that time before you try again.

## Pagination

List endpoints return 50 items by default and at most 200. Pass the `cursor` value from the last response to get the next page. A cursor expires after 15 minutes.

## Errors

Errors use standard HTTP status codes. Status 409 means that the booking overlaps with another booking. Status 422 means that a field is missing or has the wrong format.

Every error response has a `request_id`. Include it when you contact support.

## Webhooks

Fernhill sends a webhook when a booking is created, moved or cancelled. Each webhook is signed with HMAC-SHA256 in the `X-Fernhill-Signature` header.

Your endpoint must answer with status 200 within 10 seconds. If it does not, Fernhill tries again up to 8 times over 24 hours, with longer waits each time.

## Versioning

The API version is a date, such as `2026-04-01`. Each version is supported for 18 months after the next version is released.

## Support

Email support answers within one business day. For production outages, use the pager link in the dashboard, which reaches an engineer at any hour.
"""


class Lease(FPDF):
    def footer(self) -> None:
        self.set_y(-15)
        self.set_font("Helvetica", size=8)
        self.cell(0, 8, f"Page {self.page_no()}", align="C")


def main() -> None:
    OUT.mkdir(exist_ok=True)

    pdf = Lease(format="A4")
    pdf.set_margins(24, 24)
    pdf.set_auto_page_break(True, 24)
    pdf.add_page()
    pdf.set_font("Times", "B", 22)
    pdf.multi_cell(0, 10, "Rental agreement", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    for title, paragraphs in LEASE:
        pdf.set_font("Times", "B", 14)
        pdf.multi_cell(0, 8, title, new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Times", size=11.5)
        for paragraph in paragraphs:
            pdf.multi_cell(0, 6, paragraph, new_x="LMARGIN", new_y="NEXT")
            pdf.ln(3)
        pdf.ln(3)
    pdf.output(str(OUT / "rental-agreement.pdf"))

    word = docx.Document()
    word.add_heading("Biology 201 lecture notes", 0)
    for title, level, paragraphs in BIOLOGY:
        word.add_heading(title, level)
        for paragraph in paragraphs:
            word.add_paragraph(paragraph)
    word.save(str(OUT / "biology-lecture-notes.docx"))

    (OUT / "fernhill-api-handbook.md").write_text(HANDBOOK)


if __name__ == "__main__":
    main()
