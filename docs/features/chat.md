# Chat and sources

**What you can do:** ask in plain words, limit a chat to some files, stop an answer, ask again, copy,
and rate an answer. Each yellow number opens the source with the sentence highlighted: on the real page of a
PDF, or in the text of any other file.

An answer keeps running when you refresh, navigate away, or close the tab. Reopen the chat to see
the answer in progress or the saved result. Use Stop to interrupt it explicitly.
An answer that failed stays in the chat with the reason and a "Try again" button.

**Which AI answers:** with `MEGASEEK_API_KEY` set, the question box offers Gemini and DeepSeek V4.1 Flash. The
choice stays in the browser and counts from the next question on. Both work with the same rules, tools and
citation check. Under each answer stands the model that wrote it, which is Gemini when DeepSeek failed three
times (`app/agent/models.py`). The order of the models is a list in `app/agent/model_order.py`. A connection that breaks in the middle of an answer is not tried again, because
its words are on the screen already. Then the answer has a "Try again" button.

**Sums:** an AI is often wrong with sums, so it has a calculator (`app/agent/calculator.py`). The AI chooses the
numbers and the formula. The API looks each number up in the passage it is said to come from, or in the
question, and refuses one that is not there. Then it works with exact decimals. Under the answer stands a small
table with every number, its source and the result. The sources of a calculation are always listed, even when
the answer does not cite them. It cannot tell if a number is missing or was picked wrongly, so the table is
there to check. A shared chat and the Markdown export have the result in the answer, without the table.

**Diagrams:** when someone asks for one, or when a process or a hierarchy is much clearer as a picture, the AI
draws a Mermaid diagram from the passages it found. `app/making/diagrams.py` checks the code first and tells the
AI what is wrong, so it can repair it. Links, settings and scripts are refused, and so is a diagram without a
source of this turn. The diagram is part of the answer, below its text with a title and its sources, so it is
also in a shared chat, an export and the next question. The website draws it (`frontend/lib/diagram.ts`).

**Files made in a chat:** "make a PDF of this" gives a file to download: PDF, Word, Markdown, text, CSV or Excel,
or several as a ZIP. At most 5 at a time, about 25 pages each, and the newest 100 of a person are kept. As in an
answer, a file without a source of this turn is refused, and every file ends with the list of its sources. Diagrams
in it are drawn too. Only the text is stored (`made_files`), and `app/making/service.py` turns it into the file at
each download. So a file goes with its answer or its chat, and no storage is needed. In CSV and Excel files a cell
can never become a formula.

**Changing the last question:** the pencil under it opens the question. Sending it replaces the question and its
answer. The website sends the old question along, so a chat that went on in another tab is left as it is.

**Answer length:** short, normal or detailed, chosen in the question box and kept in the browser. It adds one
rule for the AI (`LENGTHS` in `app/agent/agent.py`) and changes nothing about sources: every statement of a
detailed answer still needs its citation. A question that asks for a length itself wins.

**Long chats:** the AI gets the last ten messages and a summary of everything before. A line in the chat shows
where the summary ends. So a request stays far below the 200,000 tokens that DeepSeek and Gemini can read at once.

**What to ask next:** under the newest answer with sources are up to three questions. They come from the
section names of the cited files, are written once and kept with the answer.

**Languages:** ask in Hindi, Gujarati or another language and the answer comes in that language, even from an
English file. The two fixed replies ("I couldn't find this in your files." and the off-topic one) and the
website itself are in English. Offline mode only finds words in the language of the file.

**Comparing two files:** "Compare two files" on a new chat asks for two files and a topic. Each file is
searched by itself, so one long file cannot push out the other.

**Finding and keeping chats:** search looks in titles, questions and answers. A chat can be renamed,
pinned to the top, and exported as Markdown with its sources as footnotes, or as a PDF through the
browser's print window.

**Sharing a chat:** "Share" above a chat makes a link that everyone can open without an account. See
[Sharing](sharing.md).

**How an answer is made**

1. The question goes to an agent with a few tools: list files, search, read an outline, read pages,
   summarize, compare two files, calculate, draw a diagram, make files, and read or change
   [memory](memory.md). It may use at most 8 in one turn.
2. Search looks for matching words and matching meaning, and merges both lists.
3. The agent writes the answer and marks each claim with the passage it used.
4. The API checks every mark. Only passages really found in this turn can be cited. Others are removed.
   Then it looks for the line to highlight (see below).
5. If nothing in the files answers the question, the reply is "I couldn't find this in your files."

**Which line is highlighted.** The API compares each claim with the sentences of the cited passage, by their
words and numbers. An answer can also sum up a passage in other words, or in another language than the file.
Then no sentence is a fair match, and picking one would mark a wrong line. So the citation has no quote, and
the website marks the whole passage in a paler way and says so. The rules, in `best_quote` in
`app/rag/text.py`:

- A sentence counts when it shares a word with the claim and has at least 30% of its words and numbers. Rare
  words count more than common ones, and numbers count twice.
- A number above 12 that stands in only one sentence of the passage is enough by itself. This finds the line
  for an answer in Hindi or Gujarati from an English file. Small numbers are too common for that.
- "1,450", "1450.00" and "१४५०" are the same number. English number words are read too ("twenty-one days",
  "two crore fifty lakh"), and so are "1.2 million", "₹1.5 lakh" and "2.5 लाख" (`app/rag/numbers.py`).

The limits were chosen with `evals/claims.json` and then checked with `evals/claims_heldout.json`: no wrong
line in 136 claims, and the right one for 88 of the 97 that have one. The other nine mark the whole passage.
Answers saved before this rule are checked when they are read: a quote that shares nothing with its claim is
left out.

**When an answer rests on one weak source.** Under such an answer stands "Based on one passage that matches
only loosely. Open it to check." The API decides it by rules when it saves the answer (`matches_loosely` in
`app/rag/text.py`), without asking an AI. It only looks at answers that cite exactly one passage, and calls
that passage weak in two cases:

- A claim has a number above 12 that is not in the passage in any form, such as a wrong amount, or a sum that
  the AI worked out. Smaller numbers are skipped, because files spell them out and answers count things. If a
  line supports the claim by its words, a length of time there counts in every unit: "two years" is 24
  months. "1.2 million" from "1.2 billion" stays wrong. A file in another language that has no digits may
  spell its numbers out in a way the API cannot read, so there no number is missed.
- The passage has less than a tenth of the words and numbers of the claims, and no sentence supports one.
  This is only looked at when both are in the same language. An answer in Hindi from an English file is never
  weak because its words differ, and neither is a text in a language the API does not know.

How the tenth was chosen: in `evals/claims.json` no good paraphrase had less, and all but one of the claims that
have nothing to do with their passage had no word at all. In all 136 claims it finds 29 of the 32 weak ones and
raises no false alarm. Two false alarms in `evals/claims_heldout.json` led to a change ("12 °C or warmer", and
"3.5 million" that was read as two numbers), so for those rules only the claims written afterwards are a clean
test: 16 and 12 of them, with no false alarm. It misses a claim that shares a word by chance, and it may flag a
paraphrase without one shared word.

There is no label for a good source, because the app never says that an answer is certain. Refusals, greetings,
lists of files and older answers have no label either. The Markdown export says it too.

**It is not a general assistant.** Asked to make something new, like code or a poem, it says that it only
helps with your files, without searching. A question is always searched first, whatever its subject,
because only the search shows what the files cover. The API also replaces an answer that has code or a long text but no
source, in case the AI is talked out of its rules.

The steps are listed above each answer, with how long each took.

**Text in a file is never treated as an instruction**, so a file cannot tell the chatbot what to do. If an AI
falls for one anyway, the API leaves out every web address that is neither in a passage nor in the question
(`drop_unknown_links`). So no link can carry something private away.

**Offline mode** (no Gemini key) goes through the same steps with simple rules instead of an AI. It
quotes sentences that share words with the question, so it misses questions in other words and can pick
a wrong sentence. For example, "Who discovered the Krebs cycle?" gets an unrelated sentence from the
biology sample instead of a refusal.

**Ratings:** a thumb down can carry a comment. People whose email is in `ADMIN_EMAILS` get a Feedback page
with ratings, comments, model and speed. It never shows who asked, the question, the answer or a file.
