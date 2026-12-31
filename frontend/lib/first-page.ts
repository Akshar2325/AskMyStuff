import { safeNext } from "./safe-next";

const KEY = "askmystuff.firstPage";

/** Where someone without an account wanted to go. Kept for this tab, through sign-up and all its steps. */
export function rememberFirstPage(path: string) {
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // Storage can be blocked. The way in then ends at a new chat, as for everyone else.
  }
}

/**
 * Where a new account starts. It has no chats, files or projects yet, so an address of one of them
 * would only lead to "This page isn’t here".
 */
export function takeFirstPage(): string {
  try {
    const path = safeNext(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    // An app that waits for a yes is still there after signing up.
    return /^\/(app\/[a-z]+$|connect\?)/.test(path) ? path : "/app";
  } catch {
    return "/app";
  }
}
