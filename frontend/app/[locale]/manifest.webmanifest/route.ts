import type { MetadataRoute } from "next";
import { everyLanguage, type Language, LANGUAGES } from "@/i18n/languages";
import { translatorOf } from "@/i18n/messages";
import { NAME } from "@/lib/content";
import { BAR } from "@/lib/theme-script";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = everyLanguage;

export async function GET(_: Request, { params }: { params: Promise<{ locale: string }> }) {
  const language = (await params).locale as Language;
  const t = await translatorOf(language);
  const manifest: MetadataRoute.Manifest = {
    // The same in every language, so changing the language does not make a second app.
    id: "/app",
    lang: LANGUAGES[language].tag,
    name: NAME,
    short_name: NAME,
    description: t("meta.site.description"),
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
      { name: t("meta.shortcuts.newChat"), url: "/app" },
      { name: t("meta.shortcuts.files"), url: "/app/files" },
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
  return Response.json(manifest, {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
