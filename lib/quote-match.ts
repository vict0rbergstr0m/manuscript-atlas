/** Whether quoted words are in a chapter's reader-visible text. Pure; used by the validator and the app. */
import { paragraphLayout, readerMarkdown, readerText } from "./reader-text";

export const squeeze = (text: string) => text.normalize("NFC").replace(/\s+/gu, " ").trim();

/** What a reader sees of some Markdown, headings included, on one line. */
export const visibleText = (markdown: string) => squeeze(readerText(paragraphLayout(readerMarkdown(markdown, true)), true));

/** `text` is already reader-visible. Quotes may keep the file's Markdown marks; the words must be exact. */
export function containsQuote(text: string, quote: string) {
  if (text.includes(squeeze(quote))) return true;
  const plain = visibleText(quote);
  return Boolean(plain) && text.includes(plain);
}
