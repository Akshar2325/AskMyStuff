/** Next.js calls this when a link, router.push or the back button starts a page change. */
export function onRouterTransitionStart(url: string) {
  window.dispatchEvent(new CustomEvent("pagestart", { detail: url }));
}
