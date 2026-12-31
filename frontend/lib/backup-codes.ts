import type { useFormatter } from "next-intl";
import type { WordsOf } from "@/i18n/messages";

type Made = { email: string; codes: string[]; made: Date };

/** The words of the file and of the printed sheet, so both say the same. */
export const backupCodesText = (
  t: WordsOf<"security.save">,
  format: ReturnType<typeof useFormatter>,
  { email, made }: Omit<Made, "codes">,
) => ({
  title: t("sheetTitle", { email }),
  made: t("sheetMade", { date: format.dateTime(made, { dateStyle: "long" }) }),
});

export function backupCodesFile(
  t: WordsOf<"security.save">,
  format: ReturnType<typeof useFormatter>,
  sheet: Made,
): string {
  const { title, made } = backupCodesText(t, format, sheet);
  return [title, made, "", ...sheet.codes, ""].join("\r\n");
}
