import { PREFIXES } from "@/i18n/languages";

// Kept apart from theme.ts, because the server layout needs these and cannot load React hooks.
export const KEY = "theme";
/** The browser bar colour. The same as --color-canvas in design-tokens.css. */
export const BAR = { light: "#ffffff", dark: "#11151c" };

/**
 * Runs in <head> before the first paint, so a dark page never flashes white. It also keeps the
 * install prompt, which the browser can offer before React has started. The intro plays when the
 * landing page itself is loaded or reloaded, not on a link to one of its sections.
 */
export const HEAD_SCRIPT = `(()=>{let t;try{t=localStorage.getItem("${KEY}")}catch{}
if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
document.documentElement.dataset.theme=t;
if(/^\\/(${PREFIXES})?$/.test(location.pathname)&&!location.hash&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.dataset.intro="";
addEventListener("beforeinstallprompt",e=>{e.preventDefault();window.installPrompt=e;dispatchEvent(new Event("installchange"))});
})()`;
