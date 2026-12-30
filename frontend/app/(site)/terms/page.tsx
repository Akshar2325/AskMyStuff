import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = { title: "Terms" };

const SECTIONS = [
  {
    title: "What this is",
    text: [
      "AskMyStuff is a personal, non-commercial project. It is offered as it is, without a promise that it will always be available.",
    ],
  },
  {
    title: "Your files",
    text: [
      "Your files stay yours. Upload only files you are allowed to use, and nothing illegal or harmful.",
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
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of use"
      intro="Plain rules for using a small project."
      sections={SECTIONS}
    />
  );
}
