/** The text of the file and of the printed sheet, so both say the same. */
export const backupCodesTitle = (email: string) => `AskMyStuff backup codes for ${email}`;

export function backupCodesFile(email: string, codes: string[], made: Date): string {
  return [
    backupCodesTitle(email),
    `Made on ${made.toLocaleDateString(undefined, { dateStyle: "long" })}. Each code works once.`,
    "",
    ...codes,
    "",
  ].join("\r\n");
}
