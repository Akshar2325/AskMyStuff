import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { LANGUAGE_CODES } from "@/i18n/languages";
import { LANGUAGE_COOKIE, routing } from "@/i18n/routing";
import { ownDomain } from "@/lib/hosts";
import { NO_CHAT } from "@/lib/shared-chat-address";

const chooseLanguage = createMiddleware(routing);
/** Pages with a Markdown version. The rewrites in next.config.ts answer agents that ask for it. */
const HAS_MARKDOWN = /^\/(tour|privacy|terms|docs(\/[a-z-]+)?)?$/;
/** For a short time, languages had addresses of their own, such as /hi/privacy. */
const OLD_ADDRESS = new RegExp(`^/(${LANGUAGE_CODES.join("|")})(?=/|$)`);
/** All there is on someone's own domain: the long link of a chat, or its short name. */
const SHARED_CHAT = /^\/(?:share\/([\w-]{43})|([a-z0-9-]{3,40}))\/?$/i;

/** Finds the language of a page: from the cookie, then from the browser. The address stays. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (ownDomain(request.headers.get("host"))) return onOwnDomain(request);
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

/**
 * Someone's own domain shows their shared chats and nothing else of this website: no sign-in, no app.
 * What does not come through here is done by the rules in next.config.ts: the first page, which leads to
 * the website, and the API and files, which are closed. The API decides if the domain works and whose
 * chats it may show.
 */
function onOwnDomain(request: NextRequest) {
  const url = request.nextUrl.clone();
  const chat = url.pathname.match(SHARED_CHAT);
  url.pathname = `/share/${chat?.[1] ?? chat?.[2] ?? NO_CHAT}`;
  return chooseLanguage(new NextRequest(url, request));
}

// Not for the API and its MCP address, for the files of Next.js and pdf.js, or for anything with a dot in its name.
export const config = { matcher: "/((?!api/|mcp$|_next/|_vercel/|pdfjs/|.*\\.).*)" };
