import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Providers } from "@/components/providers";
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
  title: {
    default: "AskMyStuff: ask your files, get the line that proves it",
    template: "%s | AskMyStuff",
  },
  description:
    "Upload PDFs, Word files and notes, then ask questions. Every answer comes only from your files and links to the exact passage.",
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${schibsted.variable} ${newsreader.variable}`}>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
