/**
 * A diagram that a file has as text. It is shown the way it is written. Whoever draws it changes only
 * this component: every place that shows such a diagram uses it.
 */
export function MermaidSource({ source, className }: { source: string; className?: string }) {
  return (
    <pre
      tabIndex={0}
      className={`overflow-auto rounded-md border border-hairline bg-surface-soft p-4 font-mono text-sm leading-relaxed text-ink ${className ?? ""}`}
    >
      <code>{source}</code>
    </pre>
  );
}
