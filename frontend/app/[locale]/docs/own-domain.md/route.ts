import { everyLanguage } from "@/i18n/languages";
import { ownDomainMarkdown, textFile } from "@/lib/markdown";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = everyLanguage;
export const GET = textFile("markdown", ownDomainMarkdown);
