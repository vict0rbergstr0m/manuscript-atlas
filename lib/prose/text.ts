import { createHash } from "node:crypto";
import { paragraphLayout, readerMarkdown, readerText } from "../reader-text";
import { abbreviations } from "./words";

export type Word = {
  text: string;
  /** Lower case, straight apostrophe, possessive "'s" removed. */
  key: string;
  start: number;
  end: number;
  /** Inside dialogue quotes. */
  quoted: boolean;
};
export type Sentence = { text: string; paragraph: number; words: Word[] };
/** A stretch of dialogue, as offsets into its paragraph. `end` is past the closing mark. */
export type Quote = { start: number; end: number; paragraph: number };
export type ProseText = {
  hash: string;
  paragraphs: { text: string; words: number }[];
  sentences: Sentence[];
  quotes: Quote[];
  /** Paragraphs that follow a scene break or start another file. */
  breaks?: number[];
};

export function hashText(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

export function wordKey(word: string) {
  return word.toLowerCase().replace(/’/g, "'").replace(/'s$|'$/, "");
}

const sceneMark = "\uE002";

/** The paragraphs, and the ones that follow a scene break. */
export function proseSections(markdown: string) {
  const layout = paragraphLayout(readerMarkdown(markdown, true)).replace(/^\*\*\*$/gm, sceneMark);
  const paragraphs: string[] = [];
  const breaks: number[] = [];
  for (const line of readerText(layout).split("\n").map((line) => line.replace(/\s+/gu, " ").trim())) {
    if (line === sceneMark) {
      if (paragraphs.length && breaks.at(-1) !== paragraphs.length) breaks.push(paragraphs.length);
    } else if (/[\p{L}\p{N}]/u.test(line)) paragraphs.push(line);
  }
  return { paragraphs, breaks };
}

/** The visible prose of a chapter, one paragraph per line, with line breaks read as Obsidian shows them. */
export function proseParagraphs(markdown: string) {
  return proseSections(markdown).paragraphs;
}

export type QuoteStyle = "double" | "single";

/** UK books often mark speech with single quotes. */
export function quoteStyle(texts: string[]): QuoteStyle {
  let double = 0;
  let single = 0;
  for (const text of texts) {
    double += text.match(/[“"]/g)?.length ?? 0;
    single += text.match(/(?<=^|[\s—–(])[‘'](?=\p{Lu})/gu)?.length ?? 0;
  }
  return single > double ? "single" : "double";
}

export function quoteRanges(paragraph: string, style: QuoteStyle = "double") {
  const ranges: { start: number; end: number }[] = [];
  // An apostrophe is only a closing single quote after punctuation: “the pilots’ hall” stays open.
  const marks = style === "double" ? /[“”"]/g
    : /(?<=^|[\s—–(])[‘'](?=\S)|(?<=[,.!?…—–:;-])[’'](?![\p{L}\p{N}])/gu;
  let open: number | undefined;
  for (const { 0: mark, index } of paragraph.matchAll(marks)) {
    const opens = style === "double" ? mark === "“" || (mark !== "“" && open === undefined)
      : open === undefined && (index === 0 || /[\s—–(]/.test(paragraph[index - 1]));
    if (open === undefined) {
      if (opens) open = index;
    } else if (!(mark === "“" || mark === "‘")) {
      ranges.push({ start: open, end: index + 1 });
      open = undefined;
    }
  }
  // Speech running on into the next paragraph has no closing mark.
  if (open !== undefined) ranges.push({ start: open, end: paragraph.length });
  return ranges;
}

const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const wordSegmenter = new Intl.Segmenter("en", { granularity: "word" });

export function splitSentences(paragraph: string) {
  const parts: { start: number; end: number }[] = [];
  for (const { segment, index } of sentenceSegmenter.segment(paragraph)) {
    const previous = parts.at(-1);
    const before = previous ? paragraph.slice(previous.start, previous.end).trimEnd() : "";
    const abbreviated = before.match(/(?:^|\s|["“‘(])(\p{L}+)\.$/u)?.[1];
    // “Run!” she said. is one sentence, and so is a name after "Dr.".
    const joined = previous && (/^["”’')\]]*[\s—–-]*\p{Ll}/u.test(segment) || !/[\p{L}\p{N}]/u.test(segment) ||
      (abbreviated !== undefined && (abbreviations.has(abbreviated.toLowerCase()) && abbreviated !== "no" ||
        /^\p{Lu}$/u.test(abbreviated) && abbreviated !== "I")));
    if (joined) previous.end = index + segment.length;
    else parts.push({ start: index, end: index + segment.length });
  }
  return parts;
}

export function splitWords(text: string) {
  const words: { text: string; start: number; end: number }[] = [];
  for (const { segment, index, isWordLike } of wordSegmenter.segment(text)) {
    if (!isWordLike) continue;
    const previous = words.at(-1);
    // "well-known" is one word.
    if (previous && index === previous.end + 1 && /[-‐‑]/.test(text[previous.end])) {
      previous.end = index + segment.length;
      previous.text = text.slice(previous.start, previous.end);
    } else {
      words.push({ text: segment, start: index, end: index + segment.length });
    }
  }
  return words;
}

export function parseProse(paragraphs: string[], style: QuoteStyle): Omit<ProseText, "hash"> {
  const result: Omit<ProseText, "hash"> = { paragraphs: [], sentences: [], quotes: [] };
  for (const [paragraph, text] of paragraphs.entries()) {
    const quotes = quoteRanges(text, style);
    result.quotes.push(...quotes.map((quote) => ({ ...quote, paragraph })));
    let count = 0;
    for (const part of splitSentences(text)) {
      const raw = text.slice(part.start, part.end);
      const sentence = raw.trim();
      const offset = part.start + raw.indexOf(sentence);
      const words = splitWords(sentence).map((word): Word => ({
        ...word,
        key: wordKey(word.text),
        quoted: quotes.some(({ start, end }) => offset + word.start >= start && offset + word.start < end),
      }));
      if (!words.length) continue;
      count += words.length;
      result.sentences.push({ text: sentence, paragraph, words });
    }
    result.paragraphs.push({ text, words: count });
  }
  return result;
}

const parsed = new Map<string, ProseText>();
const extracted = new Map<string, ReturnType<typeof proseSections>>();

function remember<T>(cache: Map<string, T>, key: string, make: () => T) {
  let value = cache.get(key);
  if (value === undefined) {
    value = make();
    cache.set(key, value);
    if (cache.size > 600) cache.delete(cache.keys().next().value!);
  }
  return value;
}

/** A chapter's files read as one, with where each new section starts. */
export function chapterSections(markdowns: string[]) {
  const paragraphs: string[] = [];
  const breaks: number[] = [];
  for (const markdown of markdowns) {
    const file = remember(extracted, hashText(markdown), () => proseSections(markdown));
    const offset = paragraphs.length;
    if (offset) breaks.push(offset);
    breaks.push(...file.breaks.map((paragraph) => paragraph + offset));
    paragraphs.push(...file.paragraphs);
  }
  return { paragraphs, breaks };
}

export function chapterParagraphs(markdowns: string[]) {
  return chapterSections(markdowns).paragraphs;
}

/** Parsed chapters, cached by the text of their files. The quote style is judged over the whole book. */
export function parseChapters(chapters: string[][]) {
  const sections = chapters.map(chapterSections);
  const style = quoteStyle(sections.flatMap(({ paragraphs }) => paragraphs));
  return sections.map(({ paragraphs, breaks }) => {
    const hash = hashText(`${style}\n${breaks.join(",")}\n${paragraphs.join("\n")}`);
    return remember(parsed, hash, () => ({ hash, breaks, ...parseProse(paragraphs, style) }));
  });
}
