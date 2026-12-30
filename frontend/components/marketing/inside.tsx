"use client";

import { FileText, Folder, ListTree, Search } from "lucide-react";
import { useState } from "react";
import { Switch } from "@/components/ui/misc";
import { FEATURES } from "@/lib/content";
import { cn } from "@/lib/utils";

const [REFUSAL, STEPS_SHOWN, PROJECTS, MEMORY] = FEATURES;

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="ml-1 inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] text-xs font-medium text-on-yellow">
      {children}
    </span>
  );
}

/** The promise that matters most, on the largest card. */
export function Refusal() {
  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <div
        data-fx="grow"
        className="grid items-center gap-10 rounded-lg bg-coral p-6 text-white sm:p-12 lg:grid-cols-2 lg:gap-16 lg:p-16"
      >
        <div>
          <h2 data-fx="title" className="text-display-xl text-white">
            {REFUSAL.title}
          </h2>
          <p className="mt-6 max-w-lg text-lg leading-relaxed">{REFUSAL.text}</p>
        </div>
        <div data-fx="rows" className="rounded-lg bg-canvas p-5 text-ink sm:p-8">
          <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-bubble px-4 py-3 text-white">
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
        <h3 className="text-display-md text-white">{STEPS_SHOWN.title}</h3>
        <p className="mt-4 leading-relaxed text-white/85">{STEPS_SHOWN.text}</p>
      </div>
      <ul data-fx="rows" className="divide-y divide-white/15 border-y border-white/15">
        {TRACE.map(({ icon: Icon, label, result, time }) => (
          <li key={label} className="flex items-center gap-3 py-3 text-sm">
            <Icon className="size-4 shrink-0 text-white/70" strokeWidth={1.5} aria-hidden />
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
        <h3 className="text-display-md">{MEMORY.title}</h3>
        <p className="mt-4 leading-relaxed text-body">{MEMORY.text}</p>
      </div>
      <div className="rounded-md bg-canvas p-5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium" id="memory-demo">
            Memory
          </span>
          <Switch checked={on} onCheckedChange={setOn} aria-labelledby="memory-demo" />
        </div>
        <p className={cn("mt-3 text-sm", !on && "text-quiet line-through")}>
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

const FOLDERS = [
  {
    name: "Flat move",
    line: "The rent is due on the first day of each month.",
    source: "rental-agreement.pdf, page 1",
  },
  {
    name: "Biology 201",
    line: "Lab reports are due by Friday at 5 pm.",
    source: "biology-lecture-notes.docx",
  },
];

/** The same question in two projects gets two answers. */
function ProjectsCard() {
  const [open, setOpen] = useState(0);
  const folder = FOLDERS[open];
  return (
    <div className="grid items-center gap-10 rounded-lg bg-mustard p-6 text-ink sm:p-10 lg:col-span-12 lg:grid-cols-2 lg:gap-16">
      <div>
        <h3 className="text-display-md">{PROJECTS.title}</h3>
        <p className="mt-4 max-w-md leading-relaxed">{PROJECTS.text}</p>
      </div>
      <div>
        <div role="group" aria-label="Open a project" className="flex gap-1 px-3">
          {FOLDERS.map((item, index) => (
            <button
              key={item.name}
              type="button"
              aria-pressed={index === open}
              onClick={() => setOpen(index)}
              className={cn(
                "flex items-center gap-2 rounded-t-md bg-canvas px-4 py-3 text-sm font-medium transition-transform duration-300 ease-out",
                index !== open && "translate-y-1.5 hover:translate-y-0.5",
              )}
            >
              <Folder
                className={cn("size-4", index === open ? "text-ink" : "text-quiet")}
                strokeWidth={1.5}
                aria-hidden
              />
              <span className={index === open ? "" : "text-quiet"}>{item.name}</span>
            </button>
          ))}
        </div>
        <div className="relative min-h-52 rounded-md bg-canvas p-5 sm:p-6" aria-live="polite">
          <p className="ml-auto w-fit rounded-lg bg-bubble px-4 py-2.5 text-sm text-white">
            When is it due?
          </p>
          <div key={folder.name} className="enter mt-5">
            <p className="font-file text-xl leading-relaxed">
              <span className="highlight highlight-draw [--draw-delay:200ms]">{folder.line}</span>
              <Chip>1</Chip>
            </p>
            <p className="mt-3 text-sm text-quiet">{folder.source}</p>
          </div>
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
        <ProjectsCard />
      </div>
      <h2 data-fx="title" className="mt-24 max-w-2xl text-display-xl">
        For the documents you have to get right
      </h2>
      <div data-fx="fan" className="mt-10 grid items-start gap-6 lg:grid-cols-3">
        {READERS.map((item) => (
          <figure key={item.who} className={cn("rounded-lg p-6 text-ink sm:p-8", item.className)}>
            <figcaption className="text-title-sm">{item.who}</figcaption>
            <p className="mt-8 w-fit rounded-lg bg-bubble px-4 py-2.5 text-sm text-white">
              {item.question}
            </p>
            <blockquote className="mt-3 rounded-md bg-canvas p-5">
              <p className="font-file text-xl leading-relaxed">
                <span className="highlight highlight-scroll">{item.line}</span>
              </p>
              <p className="mt-4 text-sm text-quiet">{item.source}</p>
            </blockquote>
          </figure>
        ))}
      </div>
    </section>
  );
}
