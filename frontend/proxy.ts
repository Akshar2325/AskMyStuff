import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { LANGUAGE_CODES } from "@/i18n/languages";
import { LANGUAGE_COOKIE, routing } from "@/i18n/routing";

const chooseLanguage = createMiddleware(routing);
/** Pages with a Markdown version. The rewrites in next.config.ts answer agents that ask for it. */
const HAS_MARKDOWN = /^\/(tour|privacy|terms)?$/;
/** For a short time, languages had addresses of their own, such as /hi/privacy. */
const OLD_ADDRESS = new RegExp(`^/(${LANGUAGE_CODES.join("|")})(?=/|$)`);

/** Finds the language of a page: from the cookie, then from the browser. The address stays. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const old = pathname.match(OLD_ADDRESS);
  if (old) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice(old[0].length).replace(/^\/*/, "/");
    const response = NextResponse.redirect(url);
    response.cookies.set({ ...LANGUAGE_COOKIE, value: old[1], sameSite: "lax" });
    return response;
  }
  const wantsMarkdown = request.headers.get("accept")?.includes("text/markdown");
  if (wantsMarkdown && HAS_MARKDOWN.test(pathname)) return NextResponse.next();
  return chooseLanguage(request);
}

// Not for the API, for the files of Next.js and pdf.js, or for anything with a dot in its name.
export const config = { matcher: "/((?!api/|_next/|_vercel/|pdfjs/|.*\\.).*)" };
