import { getLocale, getTranslations } from "next-intl/server";
import { GuidePage } from "@/components/marketing/guide";
import { mcpGuide } from "@/lib/docs";
import { guideData, publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/docs/mcp", "mcp", { markdown: true });

export default async function McpPage() {
  const t = await getTranslations();
  const guide = mcpGuide(t);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(guideData(t, await getLocale(), guide, "/docs/mcp")).replace(
            /</g,
            "\\u003c",
          ),
        }}
      />
      <GuidePage {...guide} />
    </>
  );
}
