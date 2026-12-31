import type { Metadata, Viewport } from "next";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { locale } from "next/root-params";
import { Document } from "@/app/document";
import { routing } from "@/i18n/routing";
import { siteMetadata, siteViewport } from "@/lib/seo";

export const generateStaticParams = () => routing.locales.map((locale) => ({ locale }));
export const generateMetadata = (): Promise<Metadata> => siteMetadata();
export const viewport: Viewport = siteViewport;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  if (!hasLocale(routing.locales, await locale())) notFound();
  return <Document>{children}</Document>;
}
