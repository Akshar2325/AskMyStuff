import { createTranslator } from "next-intl";
import english from "@/messages/en.json";

/** English words for the tests, like useTranslations() gives them to a component. */
export const words = createTranslator({ locale: "en", messages: english });
export const steps = createTranslator({ locale: "en", messages: english, namespace: "steps" });
export const sheet = createTranslator({
  locale: "en",
  messages: english,
  namespace: "security.save",
});
export const source = createTranslator({
  locale: "en",
  messages: english,
  namespace: "chat.source",
});
