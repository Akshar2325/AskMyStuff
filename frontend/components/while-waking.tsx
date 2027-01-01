"use client";

import { useEffect, useState } from "react";
import { useRouter } from "@/i18n/navigation";

/** Seconds before each new try. A server that is not there after these two minutes has a problem. */
export const PAUSES = [3, 5, 8, 12, 20, 30, 45];

/**
 * Shows its children while the API wakes up, and asks for the page again once it answers. The page is
 * not loaded anew, or the tries would start from the beginning each time and never end.
 */
export function WhileWaking({
  children,
  gaveUp,
}: {
  children: React.ReactNode;
  /** Shown after the last try. */
  gaveUp: React.ReactNode;
}) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries === PAUSES.length) return;
    let gone = false;
    const timer = setTimeout(async () => {
      const awake = await fetch("/share/awake.json").then(
        (response) => response.ok,
        () => false,
      );
      if (gone) return;
      if (awake) router.refresh();
      setTries(tries + 1);
    }, PAUSES[tries] * 1000);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [router, tries]);
  return tries === PAUSES.length ? gaveUp : children;
}
