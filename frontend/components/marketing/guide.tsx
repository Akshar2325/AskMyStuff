import { useTranslations } from "next-intl";
import { CopyCode } from "@/components/copy-code";
import type { Block, Guide } from "@/lib/docs";

/** One guide under /docs. lib/markdown.ts writes the same content as Markdown. */
export function GuidePage({ title, intro, address, sections }: Guide) {
  const t = useTranslations("docs");
  const words = { copy: t("copy"), copied: t("copied") };
  return (
    <article className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <h1 className="max-w-4xl text-display-xl">{title}</h1>
      <p className="mt-6 max-w-2xl text-lg leading-relaxed">{intro}</p>
      {address && (
        <div className="mt-10 max-w-2xl">
          <p className="mb-2 text-sm font-medium text-ink">{address.label}</p>
          <CopyCode text={address.value} label={address.label} {...words} />
        </div>
      )}
      <nav aria-label={t("jump")} className="mt-10">
        <ul className="flex max-w-4xl flex-wrap gap-2">
          {sections.map((section) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="flex min-h-9 items-center rounded-sm border border-hairline px-3 py-1.5 text-sm font-medium text-ink transition-colors duration-150 hover:border-border-strong"
              >
                {section.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-16 border-t border-hairline">
        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            className="grid gap-5 border-b border-hairline py-10 lg:grid-cols-[4fr_8fr]"
          >
            <h2 className="self-start text-title-lg lg:sticky lg:top-24">{section.title}</h2>
            <div className="min-w-0 max-w-2xl space-y-4 leading-relaxed">
              {section.blocks.map((block, index) => (
                <Part key={index} block={block} words={words} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}

function Part({ block, words }: { block: Block; words: { copy: string; copied: string } }) {
  if ("text" in block) return <p>{block.text}</p>;
  if ("code" in block) return <CopyCode text={block.code} {...words} />;
  if ("steps" in block)
    return (
      <ol className="space-y-3">
        {block.steps.map((step, index) => (
          <li key={step} className="flex gap-3">
            <span
              aria-hidden
              className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-hairline text-sm font-medium text-ink tabular-nums"
            >
              {index + 1}
            </span>
            <span className="min-w-0">{step}</span>
          </li>
        ))}
      </ol>
    );
  if ("list" in block)
    return (
      <ul className="list-disc space-y-2 pl-5 marker:text-quiet">
        {block.list.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  return (
    <dl className="divide-y divide-hairline border-y border-hairline">
      {block.terms.map(({ name, text, code }) => (
        <div
          key={name}
          className={code ? "grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[11rem_1fr]" : "py-4"}
        >
          <dt className={code ? "font-mono text-sm leading-7 text-ink" : "font-medium text-ink"}>
            {name}
          </dt>
          <dd className={code ? undefined : "mt-1"}>{text}</dd>
        </div>
      ))}
    </dl>
  );
}
