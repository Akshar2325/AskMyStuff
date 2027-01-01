import Markdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { Diagram } from "@/components/diagram";
import { linkCitations } from "@/lib/citations";
import type { Citation } from "@/lib/types";

/** The look of a question and of a source number, in the app and on the page of a shared chat. */
export const QUESTION =
  "ml-auto w-fit max-w-[85%] rounded-lg bg-bubble px-4 py-3 leading-relaxed break-words whitespace-pre-wrap text-white";
export const CHIP =
  "chip-in mx-0.5 inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] font-sans text-xs font-medium text-on-yellow tabular-nums transition-colors duration-150";

/**
 * An answer as Markdown, with nothing in it that runs or loads. The app and the public page of a
 * shared chat both use it. It has no state and no hooks, so a server can render it too. Only a diagram
 * waits for the browser.
 */
export function AnswerText({
  text,
  live,
  citations,
  children: chip,
}: {
  text: string;
  live?: boolean;
  citations: Pick<Citation, "id" | "number">[] | null;
  /** Draws the source number that stands for this citation. */
  children: (id: string, number: React.ReactNode) => React.ReactNode;
}) {
  const components: Components = {
    a({ href, children }) {
      if (href?.startsWith("#cite-")) return chip(href.slice("#cite-".length), children);
      // The API leaves out addresses that are in no file, but only once the answer is complete.
      if (live) return children;
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow">
          {children}
        </a>
      );
    },
    // An image address could carry private text to another server, so images are never loaded.
    img: () => null,
    pre({ node, children }) {
      const code = node?.children[0];
      const drawn =
        code?.type === "element" && `${code.properties.className}`.includes("language-mermaid");
      if (!drawn || live) return <pre>{children}</pre>;
      const [text] = code.children;
      return <Diagram source={text?.type === "text" ? text.value : ""} />;
    },
    table: ({ children }) => (
      <div className="overflow-x-auto">
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div className="answer text-ink" data-live={live || undefined}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={components}
      >
        {linkCitations(text, citations)}
      </Markdown>
    </div>
  );
}
