"use client";

import { Button } from "@/components/ui/button";

/** The page from the 404 game, crumpled. It smooths itself out while the button is pointed at. */
function CrumpledPage() {
  return (
    <svg
      viewBox="-20 -48 40 50"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mb-8 h-40 fill-paper stroke-on-yellow *:origin-bottom *:transition-[opacity,scale] *:duration-300"
      aria-hidden
    >
      <g className="group-has-[button:focus-visible]:scale-125 group-has-[button:focus-visible]:opacity-0 group-has-[button:hover]:scale-125 group-has-[button:hover]:opacity-0">
        <path d="M-17-8-13-25-3-33 10-31 18-20 17-6 7 0-9 0z" />
        <path d="M-13-25-2-17 10-31M7 0-2-17 17-9" fill="none" />
      </g>
      <g className="scale-75 opacity-0 group-has-[button:focus-visible]:scale-100 group-has-[button:focus-visible]:opacity-100 group-has-[button:hover]:scale-100 group-has-[button:hover]:opacity-100">
        <path d="M-17-46H6L17-35V0h-34z" />
        <path d="M6-46v11h11" className="fill-mint" />
        <path d="M-12-15h24v6h-24z" className="fill-yellow stroke-none" />
        <path d="M-4-28v1M7-28v1" strokeWidth="4" />
      </g>
    </svg>
  );
}

export default function ErrorPage() {
  // Next.js offers a "reset" here, but it shows the same page with the same broken data again.
  const load = () => location.reload();
  return (
    <main className="group mx-auto flex min-h-dvh max-w-7xl flex-col items-start justify-center px-5 sm:px-8">
      <CrumpledPage />
      <h1 className="text-display-xl">This page got crumpled</h1>
      <p className="mt-4 text-lg">
        Your files and chats are safe. Loading the page again usually fixes it.
      </p>
      <Button size="lg" className="mt-8" onClick={load}>
        Load it again
      </Button>
    </main>
  );
}
