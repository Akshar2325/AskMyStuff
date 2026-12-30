import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Privacy" };

const SECTIONS = [
  {
    title: "What is stored",
    text: [
      "Your name, your email and a scrambled form of your password. The files you upload, the passages made from them, your chats, and anything saved to memory.",
      "One cookie keeps you signed in. There is no advertising and no tracking.",
    ],
  },
  {
    title: "What leaves the server",
    text: [
      "To answer a question, the question and the passages it needs go to an AI provider: Google Gemini, or Groq when Gemini is unavailable. When a file is indexed, its text goes to Gemini too.",
      "On Gemini’s free tier, Google can use that content to improve its products, and people at Google may read it. Do not upload private, confidential or client documents while the app runs on the free tier.",
      "When no AI key is set up, the app runs in offline mode and nothing leaves the server.",
    ],
  },
  {
    title: "Who can see it",
    text: [
      "Other users cannot see your files, chats or memory. Whoever runs this server can reach its database and storage.",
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
      "Deleting a file removes the file, its passages, its index and its outline. Quotes in old chats stay until you delete the chat.",
      "Deleting your account in Settings removes everything at once. It cannot be undone.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="What happens to your files"
      intro="The short version: your files are used to answer your questions, and an AI provider sees the parts it needs."
      sections={SECTIONS}
    />
  );
}
