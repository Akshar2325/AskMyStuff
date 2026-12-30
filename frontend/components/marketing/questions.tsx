"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { Accordion } from "radix-ui";
import { Button } from "@/components/ui/button";

const QUESTIONS = [
  {
    question: "Which files can I upload?",
    answer:
      "PDF, DOCX, TXT and MD. A file can be up to 10 MB and 200 pages, and you can keep 20 files at a time. Scanned PDFs work when the server has a Gemini API key.",
  },
  {
    question: "Can it still be wrong?",
    answer:
      "Yes. It can misread a passage or miss one. That is why each claim links to its source: open the citation and you see the highlighted sentence with the text around it.",
  },
  {
    question: "Who can see my files?",
    answer:
      "Only your account can open them. To write an answer, the relevant passages go to the AI provider. On Google’s free Gemini tier, that content can be used to improve Google’s products, so keep private or client documents out of it.",
  },
  {
    question: "What happens when I delete a file?",
    answer:
      "The file, its passages, its search index and its outline are removed. Deleting your account removes everything, including chats and memory.",
  },
  {
    question: "Does it search the web?",
    answer: "No. It answers from your uploaded files and nothing else.",
  },
];

export function Questions() {
  return (
    <section
      id="questions"
      className="mx-auto grid max-w-7xl gap-10 px-5 py-24 sm:px-8 lg:grid-cols-[5fr_7fr]"
    >
      <h2 className="text-display-xl">Questions people ask before uploading</h2>
      <Accordion.Root
        type="single"
        collapsible
        defaultValue="0"
        className="border-t border-hairline"
      >
        {QUESTIONS.map((item, index) => (
          <Accordion.Item
            key={item.question}
            value={String(index)}
            className="border-b border-hairline"
          >
            <Accordion.Header>
              <Accordion.Trigger className="group flex w-full items-center justify-between gap-4 py-5 text-left text-title-sm text-ink">
                {item.question}
                <Plus
                  className="size-5 shrink-0 text-quiet transition-transform duration-200 group-data-[state=open]:rotate-45"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content className="data-[state=open]:animate-[enter_200ms_ease-out]">
              <p className="max-w-2xl pb-6 leading-relaxed">{item.answer}</p>
            </Accordion.Content>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    </section>
  );
}

export function Closing() {
  return (
    <section className="mx-auto max-w-7xl px-5 sm:px-8">
      <div className="flex flex-col items-start gap-8 rounded-lg bg-surface-dark p-6 text-white sm:p-12 lg:flex-row lg:items-end lg:justify-between lg:p-16">
        <div>
          <h2 className="max-w-2xl text-display-xl text-white">
            Bring the document you’ve been putting off
          </h2>
          <p className="mt-4 text-lg text-white/80">
            No file at hand? Start with one of the samples.
          </p>
        </div>
        <Button asChild size="lg" variant="secondary" className="border-transparent">
          <Link href="/sign-up">Upload your first file</Link>
        </Button>
      </div>
    </section>
  );
}
