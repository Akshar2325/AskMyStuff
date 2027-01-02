# Files

**What you can do:** add files on the Files page, in a project, or in the middle of a chat by dropping
them on it. Rename, move to a project, process again, ask about one file, or delete.

**What happens to a file**

1. The browser asks for an upload, sends the bytes, and says it is done.
2. The API checks the real content, not only the name, and refuses a file you already have.
3. A worker inside the API reads the text, splits it at its headings into passages of about 600
   tokens, and builds an outline of the sections.
4. Each passage gets a vector (for meaning) and a word index (for exact terms).
5. The file shows "Ready". If the API restarts in between, the work starts again by itself.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:2bd027f595fc58b15084df6dab4fdda08f832b2386f52f9bdc47940577b8eea4 -->

**Big books.** A PDF can have 700 pages. At most 200 scanned pages per PDF are transcribed.
Passages are saved 50 at a time, and the text of scanned pages 10 at a time. So when the AI's quota or a restart stops a book, it goes on from there, and it may be stopped as often as
it gets further. Nobody finds its passages before it is ready. A summary is made from parts of the whole book, and
an outline with more than 300 headings loses its smallest ones first, so both cover it to the last page.

<!-- /coderabbit-ai-generated:v1 -->

**What works:** PDF, Word (`.docx`), Excel (`.xlsx`, `.xls`), `.csv` and `.tsv`, PowerPoint (`.pptx`), `.txt`,
`.md`, `.html`, and photos (`.png`, `.jpg`, `.webp`).

**Tables.** Rows are read as people see them: `0.05` as "5%", a date as a date, an amount with its currency
(`app/ingestion/cell_format.py`). A date without the month in words becomes `2026-04-01`, because 01/04 is read
differently from country to country. The row with the names of the columns is found (also below a title, and
over two rows), empty rows and columns go, and a label that is merged over several rows counts for each of
them. A passage is a group of whole rows in which each value has the name of its column, so one row makes sense
alone. Its place is "Rent, rows 12-20", with the numbers Excel shows. Formulas give the result that was saved
with them, and nothing in a file is ever run. A file that a program made without results says so.

**Totals.** Search finds a few groups of rows, so an AI that adds those up would be wrong. `calculate_table`
reads every row again from `table_parts` and works out a sum, an average, a count, the lowest or the highest, also
for some rows only or for each group (`app/rag/table_math.py`). It uses exact values, reads 1,234.56 and
1.234,56 and (500) and 5%, leaves out a line that is a total itself, keeps currencies apart, and says how many
rows it used and skipped. The answer cites up to three groups of the rows. The source panel shows them as a table.

**Slides.** One slide is one page: its title, text, tables, the numbers behind its charts, and the speaker notes.

**Photos.** With a Gemini key the AI reads the text on a photo and says what it shows. The page and the answers show a
copy that is upright, at most 2000 pixels, and without the place and time a camera adds. `/file` sends such a copy
too. Only the download of all data has the photo as it was uploaded. Without a key, a photo fails and says why.

**Pictures and diagrams in files.** After a PDF, Word, PowerPoint or Markdown file is ready, a second job takes
out up to 30 of them: images, drawings on PDF pages, and Mermaid diagrams in Markdown. Logos that come back on
several pages, icons, borders and tables are left out. A drawing counts when it has curves, slanted lines or bars
(`app/ingestion/pdf_figures.py`). Nothing is loaded from an address in a file. With a Gemini key a third job asks
for a short description, four pictures at a time, and any new file goes first. Each picture becomes a passage with its caption,
so an answer can cite and show it. Only words from the file are quoted, never the description. Without a key, or
when the AI does not answer three times, the caption or the words around it have to do. A shared chat shows no
pictures. Processing a file again keeps the address of a picture that is still in it, so older answers keep theirs.

Not taken out: charts and shapes that Word and PowerPoint draw themselves (the numbers of a PowerPoint chart are read), and
old Windows drawings (EMF, WMF).

**Web pages:** paste an address to add a public page. Menus and scripts are left out, and the address is
kept at the top of the file. The page is read once and does not update itself. The API connects to public
addresses only and checks every redirect, so nobody can reach its private network this way. Pages that need
a sign-in, or that are drawn by scripts, do not work.

**Scanned PDFs** have no text. With a Gemini key those pages are read by the AI. Without one, the file
fails and says why.

**Hindi, Gujarati and other Indian scripts in a PDF.** The PDF reader puts a space after a syllable that is
drawn with several signs ("कि रा या"). The API takes such a space out when nobody could see one on the page
(`_spaces_in_words` in `app/ingestion/parse.py`). In 40 test files from Chrome this brought the words that are
read right from 49% to 84%, nearly all in Hindi and Gujarati, and never joined two words. In very tight text
it can. Files from Word and other programs were not tested. A file from before has to be processed again.

**A PDF that is bold from start to end:** bold marks a heading only when less than half of the text is bold.

**An upload that breaks off** counts toward the limit for an hour, then it is cleared at the next upload.

**Opening the original:** a source shows the page of a PDF with the line marked. The PDF also opens in a new tab, from a source at the cited page. TXT and MD open as plain
text, so nothing inside them runs. Photos open in the browser too. All other files are downloaded, and a web page
under a type that no browser runs. Only the owner can open a file or a picture in it.

**Deleting** a file removes its bytes, passages, vectors, outline, rows and pictures. Quotes in old chats stay until
the chat is deleted.
