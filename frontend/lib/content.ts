/**
 * What the public pages say, put together from messages/. The pages, the structured data for search
 * engines and the Markdown versions for AI agents all use these, so they always say the same.
 */
import type { AllWords } from "@/i18n/messages";
import { MAX_PAGES } from "./files";

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(
  /\/$/,
  "",
);
/** The same in every language. */
export const NAME = "AskMyStuff";

/** Who made this. Shown in the footer and told to search engines and AI agents. */
export const MAKER = {
  name: "Akshar Bhesaniya",
  url: "https://www.aksharbhesaniya.com/",
  /** The labels are in "footer" in messages/. */
  links: [
    { label: "portfolio" as const, href: "https://www.aksharbhesaniya.com/" },
    { label: "github" as const, href: "https://github.com/Akshar2325" },
    { label: "linkedin" as const, href: "https://www.linkedin.com/in/akshar-bhesaniya/" },
  ],
};

export const steps = (t: AllWords) =>
  (["add", "split", "find"] as const).map((step) => ({
    title: t(`landing.steps.${step}.title`),
    text: t(`landing.steps.${step}.text`),
  }));

export const features = (t: AllWords) =>
  (["refusal", "activity", "projects", "memory"] as const).map((feature) => ({
    title: t(`landing.${feature}.title`),
    text: t(`landing.${feature}.text`),
  }));

export const questions = (t: AllWords) =>
  (
    [
      "what",
      "files",
      "topics",
      "wrong",
      "memory",
      "who",
      "deleting",
      "sharing",
      "ownDomain",
      "export",
      "make",
      "apps",
      "web",
      "app",
    ] as const
  ).map((item) => ({
    question: t(`questions.${item}.question`),
    answer: t(`questions.${item}.answer`, { pages: MAX_PAGES }),
  }));

export type Article = {
  title: string;
  intro: string;
  sections: { title: string; text: string[]; steps?: string[] }[];
};

export const privacy = (t: AllWords): Article => ({
  title: t("privacy.title"),
  intro: t("privacy.intro"),
  sections: [
    {
      title: t("privacy.stored.title"),
      text: [t("privacy.stored.account"), t("privacy.stored.twoStep"), t("privacy.stored.browser")],
    },
    {
      title: t("privacy.leaves.title"),
      text: [
        t("privacy.leaves.provider"),
        t("privacy.leaves.deepseek"),
        t("privacy.leaves.freeTier"),
        t("privacy.leaves.microphone"),
        t("privacy.leaves.offline"),
        t("privacy.leaves.mail"),
      ],
    },
    { title: t("privacy.who.title"), text: [t("privacy.who.others"), t("privacy.who.ratings")] },
    {
      title: t("privacy.sharing.title"),
      text: [
        t("privacy.sharing.copy"),
        t("privacy.sharing.link"),
        t("privacy.sharing.ownDomain"),
        t("privacy.sharing.off"),
      ],
    },
    {
      title: t("privacy.apps.title"),
      text: [t("privacy.apps.what"), t("privacy.apps.where"), t("privacy.apps.stored")],
    },
    { title: t("privacy.memory.title"), text: [t("privacy.memory.text")] },
    {
      title: t("privacy.deleting.title"),
      text: [t("privacy.deleting.file"), t("privacy.deleting.account")],
    },
    { title: t("privacy.export.title"), text: [t("privacy.export.text")] },
  ],
});

export const terms = (t: AllWords): Article => ({
  title: t("terms.title"),
  intro: t("terms.intro"),
  sections: (["what", "files", "answers", "fair"] as const).map((section) => ({
    title: t(`terms.${section}.title`),
    text: [t(`terms.${section}.text`)],
  })),
});

export const ownDomainGuide = (t: AllWords): Article => ({
  title: t("ownDomainGuide.title"),
  intro: t("ownDomainGuide.intro"),
  sections: [
    {
      title: t("ownDomainGuide.before.title"),
      text: [t("ownDomainGuide.before.domain"), t("ownDomainGuide.before.offered")],
    },
    {
      title: t("ownDomainGuide.connect.title"),
      text: [],
      steps: (["enter", "record", "proof", "others", "wait"] as const).map((step) =>
        t(`ownDomainGuide.connect.${step}`),
      ),
    },
    {
      title: t("ownDomainGuide.providers.title"),
      text: (["cloudflare", "godaddy", "namecheap", "hostinger", "others"] as const).map((name) =>
        t(`ownDomainGuide.providers.${name}`),
      ),
    },
    {
      title: t("ownDomainGuide.share.title"),
      text: [t("ownDomainGuide.share.address"), t("ownDomainGuide.share.short")],
    },
    {
      title: t("ownDomainGuide.visitors.title"),
      text: [t("ownDomainGuide.visitors.page"), t("ownDomainGuide.visitors.only")],
    },
    {
      title: t("ownDomainGuide.trouble.title"),
      text: (["wait", "name", "proxy", "caa", "broken"] as const).map((problem) =>
        t(`ownDomainGuide.trouble.${problem}`),
      ),
    },
    {
      title: t("ownDomainGuide.remove.title"),
      text: [t("ownDomainGuide.remove.press"), t("ownDomainGuide.remove.auto")],
    },
  ],
});
