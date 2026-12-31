import { getLocale } from "next-intl/server";
import localFont from "next/font/local";
import { LANGUAGES } from "@/i18n/languages";
import { pickWords } from "@/i18n/words";
import { HEAD_SCRIPT } from "@/lib/theme-script";
import { PageProgress } from "@/components/page-progress";
import { Providers } from "@/components/providers";
import { ServiceWorker } from "@/components/service-worker";
import "./globals.css";

const schibsted = localFont({
  src: "../fonts/SchibstedGrotesk.woff2",
  variable: "--font-schibsted",
  weight: "400 900",
  display: "swap",
});
const newsreader = localFont({
  src: "../fonts/Newsreader.woff2",
  variable: "--font-newsreader",
  weight: "200 800",
  display: "swap",
});

/** Everything around a page. The 404 page has no layout, so it uses this too. */
export async function Document({ children }: { children: React.ReactNode }) {
  const language = await getLocale();
  return (
    // The head script sets data-theme before React starts, which React would report as a mismatch.
    <html
      lang={LANGUAGES[language].tag}
      // The languages are our own. Chrome would offer Google Translate on top, which also changes the
      // page behind React's back and breaks it.
      translate="no"
      className={`${schibsted.variable} ${newsreader.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="google" content="notranslate" />
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <PageProgress />
        <Providers language={language} words={await pickWords()}>
          {children}
        </Providers>
        <ServiceWorker />
      </body>
    </html>
  );
}
