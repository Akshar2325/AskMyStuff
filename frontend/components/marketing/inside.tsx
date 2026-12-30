"use client";

import { FileText, ListTree, Search } from "lucide-react";
import { useState } from "react";
import { Switch } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="ml-1 inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] text-xs font-medium text-ink">
      {children}
    </span>
  );
}

/** The promise that matters most, on the largest card. */
export function Refusal() {
  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <div className="grid items-center gap-10 rounded-lg bg-coral p-6 text-white sm:p-12 lg:grid-cols-2 lg:gap-16 lg:p-16">
        <div>
          <h2 className="text-display-xl text-white">When the answer isn’t there, it says so</h2>
          <p className="mt-6 max-w-lg text-lg leading-relaxed">
            Most chatbots fill a gap with a guess. AskMyStuff has nothing to guess from: if no
            passage in your files supports an answer, you get a plain no.
          </p>
        </div>
        <div className="rounded-lg bg-canvas p-5 text-ink sm:p-8">
          <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-4 py-3 text-white">
            Is there a parking space with the flat?
          </p>
          <p className="mt-6 text-title-lg">I couldn’t find this in your files.</p>
          <p className="mt-2 leading-relaxed text-body">
            The rental agreement covers rent, the deposit, pets, repairs and guests, but it never
            mentions parking.
          </p>
        </div>
      </div>
    </section>
  );
}

const TRACE = [
  { icon: FileText, label: "Checked your files", result: "3 files", time: "4 ms" },
  { icon: ListTree, label: "Read the outline", result: "12 top-level sections", time: "6 ms" },
  {
    icon: Search,
    label: "Searched for “late payment fee”",
    result: "8 passages in 2 files",
    time: "31 ms",
  },
  { icon: FileText, label: "Read pages 14 to 16", result: "5 passages", time: "9 ms" },
];

function Activity() {
  return (
    <div className="flex flex-col justify-between gap-10 rounded-lg bg-forest p-6 text-white sm:p-10 lg:col-span-7">
      <div className="max-w-md">
        <h3 className="text-display-md text-white">Every step it takes is on screen</h3>
        <p className="mt-4 leading-relaxed text-white/85">
          Open any answer to see which files it checked, what it searched for, which pages it read
          and how long each step took.
        </p>
      </div>
      <ul className="divide-y divide-white/15 border-y border-white/15">
        {TRACE.map(({ icon: Icon, label, result, time }) => (
          <li key={label} className="flex items-center gap-3 py-3 text-sm">
            <Icon className="size-4 shrink-0 text-mint" strokeWidth={1.5} aria-hidden />
            <span className="flex-1">
              {label}
              <span className="block text-white/70 sm:ml-2 sm:inline">{result}</span>
            </span>
            <span className="text-white/70 tabular-nums">{time}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MemoryCard() {
  const [on, setOn] = useState(true);
  return (
    <div className="flex flex-col justify-between gap-10 rounded-lg bg-cream p-6 text-ink sm:p-10 lg:col-span-5">
      <div>
        <h3 className="text-display-md">It remembers how you like answers, not what to say</h3>
        <p className="mt-4 leading-relaxed text-body">
          Preferences carry over to every chat. They change the tone and the format. Facts still
          come from your files.
        </p>
      </div>
      <div className="rounded-md bg-canvas p-5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium" id="memory-demo">
            Memory
          </span>
          <Switch checked={on} onCheckedChange={setOn} aria-labelledby="memory-demo" />
        </div>
        <p className={cn("mt-3 text-sm transition-opacity", !on && "opacity-35")}>
          Prefers short answers
        </p>
        <div className="mt-4 border-t border-hairline pt-4 text-sm leading-relaxed">
          {on ? (
            <p key="short" className="enter">
              24 hours of written notice.
              <Chip>1</Chip>
            </p>
          ) : (
            <p key="long" className="enter">
              The landlord must give at least 24 hours of written notice before entering the flat,
              except in an emergency such as fire or flooding.
              <Chip>1</Chip>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const READERS = [
  {
    who: "Leases, policies and contracts",
    question: "How much can the rent go up?",
    line: "by no more than 4 percent, with sixty days of written notice",
    source: "rental-agreement.pdf, page 1",
    className: "bg-peach lg:mt-0",
  },
  {
    who: "Lecture notes and papers",
    question: "What is the final electron acceptor?",
    line: "Oxygen is the final electron acceptor and combines with protons to form water.",
    source: "biology-lecture-notes.docx, The electron transport chain",
    className: "bg-mint lg:mt-16",
  },
  {
    who: "Manuals and technical docs",
    question: "How long does an old key keep working?",
    line: "After a rotation the old key keeps working for 72 hours",
    source: "fernhill-api-handbook.md, Authentication",
    className: "bg-surface-strong lg:mt-8",
  },
];

export function WhatsInside() {
  return (
    <section id="whats-inside" className="mx-auto max-w-7xl px-5 sm:px-8">
      <div className="grid gap-6 lg:grid-cols-12">
        <Activity />
        <MemoryCard />
      </div>
      <h2 className="mt-24 max-w-2xl text-display-xl">For the documents you have to get right</h2>
      <div className="mt-10 grid items-start gap-6 lg:grid-cols-3">
        {READERS.map((item) => (
          <figure key={item.who} className={cn("rounded-lg p-6 text-ink sm:p-8", item.className)}>
            <figcaption className="text-title-sm">{item.who}</figcaption>
            <p className="mt-8 w-fit rounded-lg bg-primary px-4 py-2.5 text-sm text-white">
              {item.question}
            </p>
            <blockquote className="mt-3 rounded-md bg-canvas p-5">
              <p className="font-file text-xl leading-relaxed">
                <span className="highlight">{item.line}</span>
              </p>
              <p className="mt-4 text-sm text-quiet">{item.source}</p>
            </blockquote>
          </figure>
        ))}
      </div>
    </section>
  );
}
