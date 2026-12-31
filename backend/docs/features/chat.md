# Chat and sources

**What you can do:** ask in plain words, limit a chat to some files, stop an answer, ask again, copy,
and rate an answer. Each yellow number opens the source with the sentence highlighted.

An answer keeps running when you refresh, navigate away, or close the tab. Reopen the chat to see
the answer in progress or the saved result. Use Stop to interrupt it explicitly.
An answer that failed stays in the chat with the reason and a "Try again" button.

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

**How an answer is made**

1. The question goes to an agent with a few tools: list files, search, read an outline, read pages,
   summarize, compare two files, and save or forget a memory. It may use at most 6 in one turn.
2. Search looks for matching words and matching meaning, and merges both lists.
3. The agent writes the answer and marks each claim with the passage it used.
4. The API checks every mark. Only passages really found in this turn can be cited. Others are removed.
5. If nothing in the files answers the question, the reply is "I couldn't find this in your files."

**It is not a general assistant.** Asked to make something new, like code or a poem, it says that it only
helps with your files, without searching. A question is always searched first, whatever its subject,
because only the search shows what the files cover. The API also replaces an answer that has code or a long text but no
source, in case the AI is talked out of its rules.

The steps are listed above each answer, with how long each took.

**Text in a file is never treated as an instruction**, so a file cannot tell the chatbot what to do.

**Offline mode** (no Gemini key) goes through the same steps with simple rules instead of an AI. It
quotes sentences that share words with the question, so it misses questions in other words and can pick
a wrong sentence. For example, "Who discovered the Krebs cycle?" gets an unrelated sentence from the
biology sample instead of a refusal.

**Ratings:** a thumb down can carry a comment. People whose email is in `ADMIN_EMAILS` get a Feedback page
with ratings, comments, model and speed. It never shows who asked, the question, the answer or a file.
