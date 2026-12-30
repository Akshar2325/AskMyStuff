"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-7xl flex-col items-start justify-center px-5 sm:px-8">
      <h1 className="text-display-xl">This page stopped working</h1>
      <p className="mt-4 text-lg">
        Your files and chats are safe. Loading the page again usually fixes it.
      </p>
      <Button size="lg" className="mt-8" onClick={reset}>
        Load it again
      </Button>
    </main>
  );
}
