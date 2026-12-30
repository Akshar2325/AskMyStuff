import { TERMS } from "@/lib/content";
import { articleMarkdown, textResponse } from "@/lib/markdown";

export const dynamic = "force-static";
export const GET = () => textResponse(articleMarkdown(TERMS, "/terms"), "markdown");
