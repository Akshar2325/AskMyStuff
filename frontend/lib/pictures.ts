import type { AllWords } from "@/i18n/messages";
import { NAME } from "./content";

/**
 * The pictures of the app, on the tour and the home page. Google Images finds them there, in the sitemap
 * and in the structured data. Their file names count too, so they say what is on them.
 * e2e/pictures.spec.ts takes them again.
 */
export type Picture = { src: string; width: number; height: number; title: string; alt: string };

const screen = (width: number, height: number) => (file: string, title: string) => ({
  src: `/pictures/${file}.webp`,
  width,
  height,
  title,
  alt: `${NAME}: ${title}`,
});
const wide = screen(1920, 1200);
const phone = screen(780, 1600);
const logo = screen(1200, 900);

export function pictures(t: AllWords) {
  const shot = (
    name:
      | "answer"
      | "highlight"
      | "steps"
      | "refusal"
      | "files"
      | "projects"
      | "share"
      | "twoStep"
      | "languages",
    file: string,
  ) => ({ ...wide(file, t(`tour.${name}.title`)), text: t(`tour.${name}.text`) });
  return {
    home: wide("askmystuff-home-page", t("landing.title")),
    shots: [
      shot("answer", "ask-your-pdf-answer-with-source"),
      shot("highlight", "pdf-sentence-highlighted-dark-mode"),
      shot("steps", "every-step-of-an-answer"),
      shot("refusal", "answer-not-in-your-files"),
      shot("files", "your-pdf-word-and-text-files"),
      shot("projects", "project-with-its-own-files"),
      shot("share", "shared-chat-read-only"),
      shot("twoStep", "two-step-login-authenticator-app"),
      shot("languages", "ten-languages-hindi"),
    ],
    phones: [
      phone("phone-chat-with-your-files", t("tour.phone.chat")),
      phone("phone-pdf-sentence-highlighted", t("tour.phone.source")),
      phone("phone-files-dark-mode", t("tour.phone.files")),
    ],
    logos: [
      logo("askmystuff-logo-light", t("tour.logo.light")),
      logo("askmystuff-logo-dark", t("tour.logo.dark")),
      logo("askmystuff-logo-yellow", t("tour.logo.yellow")),
    ],
  };
}

/** All of them, in the order of the tour. */
export function allPictures(t: AllWords): Picture[] {
  const { home, shots, phones, logos } = pictures(t);
  return [home, ...shots, ...phones, ...logos];
}
