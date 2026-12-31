/**
 * The words of the public pages. The pages, the structured data for search engines and the
 * Markdown versions for AI agents are all made from this file, so they always say the same.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
export const NAME = "AskMyStuff";
export const TAGLINE = "Ask your files. Get the line that proves it.";
export const DESCRIPTION =
  "Upload PDFs, Word files and notes, then ask questions. Every answer comes only from your files and links to the exact passage.";
export const SUMMARY =
  "Upload PDFs, Word files and notes, then ask in plain words. AskMyStuff answers only from what you uploaded and takes you to the exact sentence.";

/** Who made this. Shown in the footer and told to search engines and AI agents. */
export const MAKER = {
  name: "Akshar Bhesaniya",
  url: "https://www.aksharbhesaniya.com/",
  links: [
    { label: "Portfolio", href: "https://www.aksharbhesaniya.com/" },
    { label: "GitHub", href: "https://github.com/Akshar2325" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/akshar-bhesaniya/" },
  ],
};

export const STEPS_TITLE = "From a file you never finished to a straight answer";
export const STEPS = [
  {
    title: "Add a file",
    text: "Drop in a PDF, Word file, text file or Markdown note. You can add more at any time, even in the middle of a chat.",
  },
  {
    title: "It becomes passages",
    text: "The file is split at its own headings. Each passage remembers its page and section, and long files get an outline that can be read chapter by chapter.",
  },
  {
    title: "A question finds its passage",
    text: "Search looks for matching words and matching meaning at the same time. The answer is written from the passages it finds, and each claim links back to one.",
  },
];

export const FEATURES = [
  {
    title: "When the answer isn’t there, it says so",
    text: "Most chatbots fill a gap with a guess. AskMyStuff has nothing to guess from: if no passage in your files supports an answer, you get a plain no.",
  },
  {
    title: "Every step it takes is on screen",
    text: "Open any answer to see which files it checked, what it searched for, which pages it read and how long each step took.",
  },
  {
    title: "Projects keep topics apart",
    text: "Put the files of one topic in a project. Chats in a project answer from its files and no others.",
  },
  {
    title: "It remembers how you like answers, not what to say",
    text: "Preferences carry over to every chat. They change the tone and the format. Facts still come from your files.",
  },
];

export const QUESTIONS = [
  {
    question: "What is AskMyStuff?",
    answer:
      "A chatbot that answers questions only from the files you upload. Each claim in an answer links to the sentence it came from, highlighted on its page.",
  },
  {
    question: "Which files can I upload?",
    answer:
      "PDF, DOCX, TXT, MD and public web pages. A file can be up to 10 MB and 200 pages, and you can keep 20 files at a time. Scanned PDFs work when the server has a Gemini API key.",
  },
  {
    question: "Can I keep topics apart?",
    answer:
      "Yes. Make a project and put files in it. Chats in that project use only its files. Chats outside a project can use all of them.",
  },
  {
    question: "Can it still be wrong?",
    answer:
      "Yes. It can misread a passage or miss one. That is why each claim links to its source: open the citation and you see the sentence highlighted on the real page of your PDF. If an answer sums up a passage in other words, the whole passage is marked instead.",
  },
  {
    question: "Who can see my files?",
    answer:
      "Only your account can open them. If you share a chat by link, people with the link see the lines it quotes, not the file. To write an answer, the relevant passages go to the AI provider. On Google’s free Gemini tier, that content can be used to improve Google’s products, so keep private or client documents out of it.",
  },
  {
    question: "What happens when I delete a file?",
    answer:
      "The file, its passages, its search index and its outline are removed. Deleting your account removes everything, including chats and memory.",
  },
  {
    question: "Can I show a chat to someone else?",
    answer:
      "Yes. “Share” above a chat makes a link to a read-only copy with its sources. People see your questions, the answers, the names of the files and the quoted lines, but never your name or the files themselves. You can turn the link off at any time.",
  },
  {
    question: "Can I take my data with me?",
    answer:
      "Yes. One button in Settings saves everything as a ZIP file: your files as you uploaded them, your chats with their sources, and all of it again as data for other programs.",
  },
  {
    question: "Does it search the web?",
    answer: "No. It answers from your uploaded files and nothing else.",
  },
  {
    question: "Is there an app for my phone or computer?",
    answer:
      "Yes. The website installs as an app on phones, tablets and computers, straight from the browser. Use the “Install app” button on the site.",
  },
];

/** What a link preview says about a shared chat, besides its title. Never what is in it. */
export const SHARED_CHAT = {
  title: "Shared chat",
  description:
    "A copy of a chat, shared by someone using AskMyStuff. Each answer shows the line it comes from.",
};

export type Article = {
  title: string;
  description: string;
  intro: string;
  sections: { title: string; text: string[] }[];
};

export const PRIVACY: Article = {
  title: "What happens to your files",
  description:
    "What AskMyStuff stores, what is sent to an AI provider, who can see your files and how to delete them.",
  intro:
    "The short version: your files are used to answer your questions, and an AI provider sees the parts it needs.",
  sections: [
    {
      title: "What is stored",
      text: [
        "Your name, your email and a scrambled form of your password. If you sign in with Google, your Google account number instead of a password. The files you upload, the passages made from them, your chats, and anything saved to memory.",
        "If you turn on two-step login: the public half of each passkey, the key of your authenticator app in encrypted form, and your backup codes in scrambled form. Your fingerprint and your face never leave your device.",
        "One cookie keeps you signed in. Your light or dark theme is remembered in your browser. There is no advertising and no tracking.",
      ],
    },
    {
      title: "What leaves the server",
      text: [
        "To answer a question, the question and the passages it needs go to an AI provider: Google Gemini, or Groq when Gemini is unavailable. When a file is indexed, its text goes to Gemini too.",
        "On Gemini’s free tier, Google can use that content to improve its products, and people at Google may read it. Do not upload private, confidential or client documents while the app runs on the free tier.",
        "If you use the microphone button, your browser turns the speech into text. Chrome and some others send the sound to their maker for that. It never reaches this server.",
        "When no AI key is set up, the app runs in offline mode and none of your files or questions leave the server.",
        "Your email address goes to a mail service when we write to you: to verify it, to reset your password, or to tell you about a change to your account.",
      ],
    },
    {
      title: "Who can see it",
      text: [
        "Other users cannot see your files, chats or memory. The one exception is a chat that you share by link yourself. Whoever runs this server can reach its database and storage.",
        "When you rate an answer, the owner of this site sees the rating and your comment, without your name, your question, the answer or your files.",
      ],
    },
    {
      title: "Chats you share by link",
      text: [
        "“Share” above a chat makes a copy of it that everyone with the link can read, without an account. The copy has the title, your questions, the answers and, for each source, the name of the file, the page, the section and the quoted sentences. It does not have your name, your email, the file itself, the rest of the passage or anything you write later.",
        "The link cannot be guessed, and search engines are told not to list the page. But whoever has the link can pass it on.",
        "You can turn a link off above the chat or in Settings, and the page is gone at once. Deleting the chat, its project or your account does the same. What someone has already saved or copied cannot be taken back.",
      ],
    },
    {
      title: "Memory",
      text: [
        "The app can remember lasting preferences, such as wanting short answers. You can read, edit, delete or turn off memory at any time. Passwords, keys and card numbers are never saved to it.",
      ],
    },
    {
      title: "Deleting",
      text: [
        "Deleting a file removes the file, its passages, its index and its outline. Quotes in old chats, and in copies you shared, stay until you delete the chat.",
        "Deleting your account in Settings removes everything at once. It cannot be undone.",
      ],
    },
    {
      title: "Taking your data with you",
      text: [
        "“Download my data” in Settings saves everything stored about you as one ZIP file: your files as you uploaded them, your chats, your shared links, your projects, what is in memory and how much you used. Your password and the search index are not in it.",
      ],
    },
  ],
};

export const TERMS: Article = {
  title: "Terms of use",
  description: "Plain rules for using AskMyStuff: your files, answers and fair use.",
  intro: "Plain rules for using a small project.",
  sections: [
    {
      title: "What this is",
      text: [
        "AskMyStuff is a personal, non-commercial project. It is offered as it is, without a promise that it will always be available.",
      ],
    },
    {
      title: "Your files",
      text: [
        "Your files stay yours. Upload only files you are allowed to use, and nothing illegal or harmful. Share a chat by link only if you may show others the lines it quotes.",
      ],
    },
    {
      title: "Answers",
      text: [
        "Answers can be wrong or incomplete. Open the citation and read the passage before you rely on an answer, above all for legal, medical or financial decisions.",
      ],
    },
    {
      title: "Fair use",
      text: [
        "The app runs on free services with shared limits, so each account has a daily limit. Do not try to get around it or to reach other people’s data.",
      ],
    },
  ],
};
