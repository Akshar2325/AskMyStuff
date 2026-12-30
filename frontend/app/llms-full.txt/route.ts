import { PRIVACY, TERMS } from "@/lib/content";
import { articleMarkdown, homeMarkdown, textResponse } from "@/lib/markdown";

export const dynamic = "force-static";
export const GET = () =>
  textResponse(
    [homeMarkdown(), articleMarkdown(PRIVACY, "/privacy"), articleMarkdown(TERMS, "/terms")].join(
      "\n---\n\n",
    ),
    "plain",
  );
