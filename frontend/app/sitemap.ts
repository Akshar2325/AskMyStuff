import type { MetadataRoute } from "next";
import { translatorOf } from "@/i18n/messages";
import { SITE_URL } from "@/lib/content";
import { allPictures } from "@/lib/pictures";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pictures = allPictures(await translatorOf("en"));
  return [
    "/",
    "/tour",
    "/docs",
    "/docs/mcp",
    "/docs/own-domain",
    "/sign-up",
    "/sign-in",
    "/privacy",
    "/terms",
  ].map((path) => ({
    url: `${SITE_URL}${path}`,
    ...(path === "/tour" && { images: pictures.map((picture) => SITE_URL + picture.src) }),
  }));
}
