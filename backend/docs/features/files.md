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
text, so nothing inside them runs. A Word file is downloaded. Only the owner can open a file.

**Deleting** a file removes its bytes, passages, vectors and outline. Quotes in old chats stay until
the chat is deleted.
