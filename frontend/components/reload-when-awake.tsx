"use client";

import { useEffect } from "react";

/** Loads the page again once the API answers, and not before, so nobody is interrupted in vain. */
export function ReloadWhenAwake() {
  useEffect(() => {
    let timer = setTimeout(ask, 3000);
    async function ask() {
      const awake = await fetch("/api/v1/health").then(
        (response) => response.ok,
        () => false,
      );
      if (awake) window.location.reload();
      else timer = setTimeout(ask, 3000);
    }
    return () => clearTimeout(timer);
  }, []);
  return null;
}
