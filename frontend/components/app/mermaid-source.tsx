import { Diagram } from "@/components/diagram";

/** A diagram that a file has as text, drawn like the ones in an answer. */
export function MermaidSource({ source, className }: { source: string; className?: string }) {
  return (
    <div className={className}>
      <Diagram source={source} />
    </div>
  );
}
