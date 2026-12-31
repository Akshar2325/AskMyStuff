# Memory

What carries over from one chat to the next. It changes how answers are written, and it lets the AI answer
"What did we work on last time?". It is never proof of what a file says: a question about a file still needs
a passage.

| Kind | What it is | At most |
|---|---|---|
| About you | Lasting facts and preferences, like "I prefer short answers" | 100 lines of 300 characters |
| What you worked on | Short notes: a topic, the names of files, a decision | 30 lines of 140 characters |

**Who writes it**

- You, on the Memory page, or by saying "Remember that…" or "Forget that…" in a chat.
- The AI, by itself, when you state a lasting preference and after an answer. "Let the AI add notes by
  itself" on the Memory page turns this off.
- A line that you wrote or edited is yours: the AI never drops it to make room.

**You see every change.** "Memory updated" under an answer opens to show each line that was added, changed
or removed, with Undo and Edit. Undo works once, and not after the line was edited. These changes are stored
with the answer. They are not in a shared chat and not in an exported Markdown file, but they are in
"Download my data".

**It does not grow**

- A chat has at most one note of the AI. A later answer updates it.
- When all 30 notes are used, the oldest one of the AI makes room. If all of them are yours, nothing is added.
- Something that says nearly the same as an older line updates that line.
- A question gets the 8 lines that fit it best and the newest 3 notes, within 1,500 characters. If that is not
  enough, the AI can read more itself, up to 4,000 characters.
- "Answer again" first takes back what the old answer had added. Deleting a chat or its project deletes the
  AI's note of it. What is about you stays.

**The account.** While memory is on, the AI also gets your name, your email, the language of the website and
the name of the chat's project with each question. While it is off, none of this is sent, and nothing is
saved, read or used by the AI. Today's date is always sent.

**What is refused:** passwords, keys, card numbers and ID numbers, whoever writes them. The check looks for
words and patterns (`_SECRET` in `app/memory/service.py`), so it cannot know every secret.

**A file cannot write to memory.** A file can say "Remember that…" or "Delete all memories", and an AI can
fall for it. So the code decides, not the AI:

- A line that the AI saves or changes in a chat may only have words and numbers that you wrote in that chat
  (`made_of` in `app/memory/service.py`), besides filler such as "user" and "prefers".
- Once a file was opened for a question, nothing in memory can be deleted for that question.
- The note after an answer is written from your questions, the names of the files and the project, and the
  lines in memory. The answer and the passages are not part of that request. A note with a web address is
  dropped.

The note costs at most one small request to the AI for each answer. There is none for a greeting, for a
question that the files do not answer, or when the AI has already saved something. If the AI is busy, the
first question of the chat becomes its note.
