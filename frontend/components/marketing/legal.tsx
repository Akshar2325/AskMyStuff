import type { Article } from "@/lib/content";

export function LegalPage({ title, intro, sections }: Article) {
  return (
    <article className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <h1 className="max-w-3xl text-display-xl">{title}</h1>
      <p className="mt-6 max-w-2xl text-lg leading-relaxed">{intro}</p>
      <div className="mt-16 border-t border-hairline">
        {sections.map((section) => (
          <section
            key={section.title}
            className="grid gap-4 border-b border-hairline py-8 lg:grid-cols-[4fr_8fr]"
          >
            <h2 className="text-title-lg">{section.title}</h2>
            <div className="max-w-2xl space-y-4 leading-relaxed">
              {section.text.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section.steps && (
                <ol className="list-decimal space-y-3 pl-5 marker:text-quiet marker:[font-variant-numeric:normal]">
                  {section.steps.map((step) => (
                    <li key={step} className="pl-2">
                      {step}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}
