import { createHash } from "node:crypto";
import { plainWords, readerText } from "./reader-text";

// Parsing Markdown is the slow part, and most files do not change between requests.
const cache = new Map<string, { text: string; words: number }>();

function measure(markdown: string) {
  const key = createHash("sha256").update(markdown).digest("hex");
  let entry = cache.get(key);
  if (!entry) {
    // Spacing is evened out so that adding or removing a comment does not count as a change.
    const text = readerText(markdown, true).split("\n").map((line) => line.replace(/\s+/gu, " ").trim())
      .filter(Boolean).join("\n");
    const words = plainWords(readerText(markdown));
    entry = { text, words };
    cache.set(key, entry);
  }
  return entry;
}

/** Hash of the reader-visible text of a chapter's files, in order. */
export function textHash(markdowns: string[]) {
  return createHash("sha256").update(markdowns.map((markdown) => measure(markdown).text).join("\n")).digest("hex");
}

/** Words of prose, without headings, comments, or code. */
export function wordCount(markdown: string) {
  return measure(markdown).words;
}
