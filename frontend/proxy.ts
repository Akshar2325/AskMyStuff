import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { PREFIXES } from "@/i18n/languages";
import { routing } from "@/i18n/routing";

const chooseLanguage = createMiddleware(routing);
/** Pages with a Markdown version. The rewrites in next.config.ts answer agents that ask for it. */
const HAS_MARKDOWN = new RegExp(`^(/(${PREFIXES}))?/?(privacy|terms)?$`);

/** Finds the language of a page: from its address, then from the cookie, then from the browser. */
export function proxy(request: NextRequest) {
  const wantsMarkdown = request.headers.get("accept")?.includes("text/markdown");
  if (wantsMarkdown && HAS_MARKDOWN.test(request.nextUrl.pathname)) return NextResponse.next();
  return chooseLanguage(request);
}

// Not for the API, for the files of Next.js and pdf.js, or for anything with a dot in its name.
export const config = { matcher: "/((?!api/|_next/|_vercel/|pdfjs/|.*\\.).*)" };
