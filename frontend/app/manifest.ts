import type { MetadataRoute } from "next";
import { DESCRIPTION, NAME } from "@/lib/content";
import { BAR } from "@/lib/theme-script";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: NAME,
    short_name: NAME,
    description: DESCRIPTION,
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: BAR.light,
    theme_color: BAR.light,
    categories: ["productivity", "education"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "New chat", url: "/app" },
      { name: "Files", url: "/app/files" },
    ],
    screenshots: [
      { src: "/screenshots/wide.png", sizes: "1280x800", type: "image/png", form_factor: "wide" },
      {
        src: "/screenshots/phone.png",
        sizes: "780x1688",
        type: "image/png",
        form_factor: "narrow",
      },
    ],
  };
}
