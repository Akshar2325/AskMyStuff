import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { PageProgress } from "@/components/page-progress";
import { Providers } from "@/components/providers";
import { ServiceWorker } from "@/components/service-worker";
import { DESCRIPTION, MAKER, NAME, SITE_URL } from "@/lib/content";
import { BAR, HEAD_SCRIPT } from "@/lib/theme-script";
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

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: NAME,
  authors: [{ name: MAKER.name, url: MAKER.url }],
  creator: MAKER.name,
  title: {
    default: `${NAME}: ask your files, get the line that proves it`,
    template: `%s | ${NAME}`,
  },
  description: DESCRIPTION,
  appleWebApp: { capable: true, title: NAME, statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BAR.light },
    { media: "(prefers-color-scheme: dark)", color: BAR.dark },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The head script sets data-theme before React starts, which React would report as a mismatch.
    <html
      lang="en"
      className={`${schibsted.variable} ${newsreader.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <PageProgress />
        <Providers>{children}</Providers>
        <ServiceWorker />
      </body>
    </html>
  );
}
