const UNSPACED = /^(zh|ja)/;

/** Chinese and Japanese are written without spaces between words. */
export const hasSpaces = (language: string) => !UNSPACED.test(language);

/** What belongs between this text and the next one. The wide marks of Chinese and Japanese, such as
 *  。 and ，, bring their own room. */
export const gapAfter = (text: string) =>
  !text || /[。，、！？；：」』）】]$/u.test(text) ? "" : " ";

/** The pieces a line can end after. A comma or a full stop stays with the word before it. */
export function pieces(text: string, language: string): string[] {
  if (hasSpaces(language)) return text.split(" ").filter(Boolean);
  const found: string[] = [];
  for (const { segment } of new Intl.Segmenter(language, { granularity: "word" }).segment(text)) {
    if (found.length && /^[\p{Pe}\p{Pf}\p{Po}]+$/u.test(segment))
      found[found.length - 1] += segment;
    else found.push(segment);
  }
  return found;
}
