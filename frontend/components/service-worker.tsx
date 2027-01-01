"use client";

import { useEffect } from "react";
import { ownDomain } from "@/lib/hosts";

/** Shows the offline page when there is no connection. Only in production, where files are fixed. */
export function ServiceWorker() {
  useEffect(() => {
    if (ownDomain(location.host)) return; // only shared chats are there
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
