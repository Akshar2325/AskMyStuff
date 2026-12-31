"use client";

import { FileText, Folder, ListTree, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Switch } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="ml-1 inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] text-xs font-medium text-on-yellow">
      {children}
    </span>
  );
}

/** The promise that matters most, on the largest card. */
export function Refusal() {
  const t = useTranslations("landing.refusal");
  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <div
        data-fx="grow"
        className="grid items-center gap-10 rounded-lg bg-coral p-6 text-white sm:p-12 lg:grid-cols-2 lg:gap-16 lg:p-16"
      >
        <div>
          <h2 data-fx="title" className="text-display-xl text-white">
            {t("title")}
          </h2>
          <p className="mt-6 max-w-lg text-lg leading-relaxed">{t("text")}</p>
        </div>
        <div data-fx="rows" className="rounded-lg bg-canvas p-5 text-ink sm:p-8">
          <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-bubble px-4 py-3 text-white">
            {t("question")}
          </p>
          <p className="mt-6 text-title-lg">{t("answer")}</p>
          <p className="mt-2 leading-relaxed text-body">{t("detail")}</p>
        </div>
      </div>
    </section>
  );
}

const TRACE = [
  { icon: FileText, step: "files", ms: 4 },
  { icon: ListTree, step: "outline", ms: 6 },
  { icon: Search, step: "search", ms: 31 },
  { icon: FileText, step: "pages", ms: 9 },
] as const;

function Activity() {
  const t = useTranslations("landing.activity");
  return (
    <div className="flex flex-col justify-between gap-10 rounded-lg bg-forest p-6 text-white sm:p-10 lg:col-span-7">
      <div className="max-w-md">
        <h3 className="text-display-md text-white">{t("title")}</h3>
        <p className="mt-4 leading-relaxed text-white/85">{t("text")}</p>
      </div>
      <ul data-fx="rows" className="divide-y divide-white/15 border-y border-white/15">
        {TRACE.map(({ icon: Icon, step, ms }) => (
          <li key={step} className="flex items-center gap-3 py-3 text-sm">
            <Icon className="size-4 shrink-0 text-white/70" strokeWidth={1.5} aria-hidden />
            <span className="flex-1">
              {t(`${step}.label`)}
              <span className="block text-white/70 sm:ml-2 sm:inline">{t(`${step}.result`)}</span>
            </span>
            <span className="text-white/70 tabular-nums">{t("time", { ms })}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MemoryCard() {
  const t = useTranslations("landing.memory");
  const [on, setOn] = useState(true);
  return (
    <div className="flex flex-col justify-between gap-10 rounded-lg bg-cream p-6 text-ink sm:p-10 lg:col-span-5">
      <div>
        <h3 className="text-display-md">{t("title")}</h3>
        <p className="mt-4 leading-relaxed text-body">{t("text")}</p>
      </div>
      <div className="rounded-md bg-canvas p-5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium" id="memory-demo">
            {t("label")}
          </span>
          <Switch checked={on} onCheckedChange={setOn} aria-labelledby="memory-demo" />
        </div>
        <p className={cn("mt-3 text-sm", !on && "text-quiet line-through")}>{t("preference")}</p>
        <div className="mt-4 border-t border-hairline pt-4 text-sm leading-relaxed">
          {on ? (
            <p key="short" className="enter">
              {t("short")}
              <Chip>1</Chip>
            </p>
          ) : (
            <p key="long" className="enter">
              {t("long")}
              <Chip>1</Chip>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const FOLDERS = ["flat", "biology"] as const;

/** The same question in two projects gets two answers. */
function ProjectsCard() {
  const t = useTranslations("landing.projects");
  const [open, setOpen] = useState(0);
  const folder = FOLDERS[open];
  return (
    <div className="grid items-center gap-10 rounded-lg bg-mustard p-6 text-ink sm:p-10 lg:col-span-12 lg:grid-cols-2 lg:gap-16">
      <div>
        <h3 className="text-display-md">{t("title")}</h3>
        <p className="mt-4 max-w-md leading-relaxed">{t("text")}</p>
      </div>
      <div>
        <div role="group" aria-label={t("open")} className="flex gap-1 px-3">
          {FOLDERS.map((item, index) => (
            <button
              key={item}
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
              <span className={index === open ? "" : "text-quiet"}>{t(`${item}.name`)}</span>
            </button>
          ))}
        </div>
        <div className="relative min-h-52 rounded-md bg-canvas p-5 sm:p-6" aria-live="polite">
          <p className="ml-auto w-fit rounded-lg bg-bubble px-4 py-2.5 text-sm text-white">
            {t("question")}
          </p>
          <div key={folder} className="enter mt-5">
            <p className="font-file text-xl leading-relaxed">
              <span className="highlight highlight-draw [--draw-delay:200ms]">
                {t(`${folder}.line`)}
              </span>
              <Chip>1</Chip>
            </p>
            <p className="mt-3 text-sm text-quiet">{t(`${folder}.source`)}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const READERS = [
  { reader: "leases", className: "bg-peach lg:mt-0" },
  { reader: "notes", className: "bg-mint lg:mt-16" },
  { reader: "manuals", className: "bg-surface-strong lg:mt-8" },
] as const;

export function WhatsInside() {
  const t = useTranslations("landing.readers");
  return (
    <section id="whats-inside" className="mx-auto max-w-7xl px-5 sm:px-8">
      <div className="grid gap-6 lg:grid-cols-12">
        <Activity />
        <MemoryCard />
        <ProjectsCard />
      </div>
      <h2 data-fx="title" className="mt-24 max-w-2xl text-display-xl">
        {t("title")}
      </h2>
      <div data-fx="fan" className="mt-10 grid items-start gap-6 lg:grid-cols-3">
        {READERS.map(({ reader, className }) => (
          <figure key={reader} className={cn("rounded-lg p-6 text-ink sm:p-8", className)}>
            <figcaption className="text-title-sm">{t(`${reader}.who`)}</figcaption>
            <p className="mt-8 w-fit rounded-lg bg-bubble px-4 py-2.5 text-sm text-white">
              {t(`${reader}.question`)}
            </p>
            <blockquote className="mt-3 rounded-md bg-canvas p-5">
              <p className="font-file text-xl leading-relaxed">
                <span className="highlight highlight-scroll">{t(`${reader}.line`)}</span>
              </p>
              <p className="mt-4 text-sm text-quiet">{t(`${reader}.source`)}</p>
            </blockquote>
          </figure>
        ))}
      </div>
    </section>
  );
}
