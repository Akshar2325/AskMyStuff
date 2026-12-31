import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/content";

/** Search engines and AI crawlers are welcome on every public page. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app/", "/onboarding", "/connect", "/api/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
