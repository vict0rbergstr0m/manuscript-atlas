/**
 * Turns a published book's plain text into the paragraphs the statistics count, so that it can be
 * compared with a manuscript: hard-wrapped lines are rejoined, and headings, italics marks and edition
 * furniture are taken out. Pure, and shared by the app and `cli/measure.ts`.
 */

import { median } from "./stats";

export type Preparation = {
  /** The text starts after the last line matching this pattern (tables of contents repeat headings). */
  from?: string;
  /** The text ends before the first line after that matching this pattern. */
  to?: string;
  /** Paragraphs matching this pattern are left out. */
  drop?: string;
};

/** Keeps the lines between the markers, and between Project Gutenberg's own. */
export function cutText(text: string, { from, to }: Preparation = {}) {
  let lines = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((line) => /^\*\*\* ?START OF TH(E|IS) PROJECT GUTENBERG/.test(line));
  const last = lines.findIndex((line) => /^\*\*\* ?END OF TH(E|IS) PROJECT GUTENBERG/.test(line));
  lines = lines.slice(first + 1, last < 0 ? undefined : last);
  const find = (pattern: string) => {
    const expression = new RegExp(pattern, "i");
    return (line: string) => expression.test(line.trim());
  };
  if (from) {
    const start = lines.findLastIndex(find(from));
    if (start < 0) throw new Error(`No line matches the start pattern ${from}`);
    lines = lines.slice(start + 1);
  }
  if (to) {
    const end = lines.findIndex(find(to));
    if (end < 0) throw new Error(`No line matches the end pattern ${to}`);
    lines = lines.slice(0, end);
  }
  return lines.join("\n");
}

/** Removes `[Illustration: …]`, footnote and note blocks, which may hold brackets of their own. */
function withoutNoteBlocks(text: string) {
  const opening = /\[(?:Illustration|Footnote|Sidenote|Transcriber)/gi;
  let result = "";
  let at = 0;
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    let depth = 0;
    let end = match.index;
    for (; end < text.length; end++) {
      if (text[end] === "[") depth++;
      else if (text[end] === "]" && --depth === 0) break;
    }
    // Never closed: ordinary text.
    if (depth) continue;
    result += `${text.slice(at, match.index)}\n\n`;
    at = opening.lastIndex = end + 1;
  }
  return result + text.slice(at);
}

/** Wrapped at a fixed width, as Gutenberg files are, rather than one paragraph to a line. */
export function isHardWrapped(text: string) {
  const lines = text.split("\n");
  const written = lines.filter((line) => line.trim());
  if (!/\n[ \t]*\n/.test(text) || written.filter((line) => line.trimEnd().length <= 90).length <= written.length * .95) return false;
  // Lines that run on into the next one are about as long as the wrapping width.
  const running = lines.filter((line, index) => line.trim() && lines[index + 1]?.trim()).map((line) => line.trim().length);
  return running.length > 0 && median(running) >= 40;
}

const heading = /^(?:(?:chapter|book|part|volume|letter|prologue|epilogue)(?:\s+(?:\d+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth))?|\d{1,3}|[IVXLC]+|the end|finis|contents)\s*[.:\]]*$/i;

/** A chapter or part heading, or a line of capitals standing alone. Manuscript headings are not counted. */
function isHeading(paragraph: string) {
  return heading.test(paragraph) ||
    (paragraph.length < 60 && !/\p{Ll}/u.test(paragraph) && /\p{Lu}{3}/u.test(paragraph) && !/[“”"‘’'!?,]/.test(paragraph));
}

function tidy(paragraph: string) {
  return paragraph
    .replace(/[­​-‍﻿]/g, "")
    .replace(/[ﬀ-ﬄ]/g, (ligature) => ligature.normalize("NFKC"))
    // Footnote marks.
    .replace(/(?<=\S)\[(?:\*|\d{1,3})\]/g, "")
    // _italics_, *emphasis* and =bold= marks.
    .replace(/_/g, "")
    .replace(/(?<![\p{L}\p{N}])[*=](?=[\p{L}\p{N}“"‘'])|(?<=[\p{L}\p{N}.,!?…”"’'])[*=](?![\p{L}\p{N}])/gu, "")
    .replace(/ ?--+ ?/g, "—")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Paragraphs with something to read, tidied, without headings. */
export function cleanParagraphs(paragraphs: string[], { drop }: Preparation = {}) {
  const dropped = drop ? new RegExp(drop, "i") : undefined;
  return paragraphs.map(tidy).filter((paragraph) =>
    /[\p{L}\p{N}]/u.test(paragraph) && !isHeading(paragraph) && !dropped?.test(paragraph));
}

export function plainParagraphs(text: string, preparation: Preparation = {}) {
  const body = withoutNoteBlocks(cutText(text, preparation));
  const blocks = isHardWrapped(body)
    ? body.split(/\n[ \t]*\n/).map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean)
      // A line broken at a dash or hyphen joins without a space.
      .reduce((paragraph, line) => !paragraph ? line : /\p{L}-{1,2}$|—$/u.test(paragraph) ? paragraph + line : `${paragraph} ${line}`, ""))
    : body.split("\n");
  return cleanParagraphs(blocks, preparation);
}

/**
 * Rebuilds paragraphs from `pdftotext -layout` output of a typeset book: running heads, printer's
 * lines and ornaments go, an indented line starts a paragraph, and hyphenated line ends are joined.
 */
export function pagedText(text: string, { head, foot, skip }: { head: RegExp; foot: RegExp; skip?: RegExp }) {
  const paragraphs: string[] = [];
  let open = "";
  const close = () => {
    if (open) paragraphs.push(open);
    open = "";
  };
  for (const page of text.split("\f")) {
    const lines = page.split("\n").filter((line) => !foot.test(line));
    while (lines.length && !lines[0].trim()) lines.shift();
    if (lines.length && head.test(lines[0].trim())) lines.shift();
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines.at(-1)!.trim()) lines.pop();
    const indents = new Map<number, number>();
    for (const line of lines) {
      if (!line.trim()) continue;
      const indent = line.length - line.trimStart().length;
      indents.set(indent, (indents.get(indent) ?? 0) + 1);
    }
    const margin = [...indents].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    for (const line of lines) {
      const words = line.trim();
      const indent = line.length - line.trimStart().length - margin;
      // A blank line, or a centred number or ornament, ends the paragraph.
      if (!words || skip?.test(words)) close();
      else if (indent > 12) {
        close();
        paragraphs.push(words);
      } else {
        if (indent >= 2) close();
        // A drop capital is set apart from the rest of its word.
        const rest = open ? words : words.replace(/^([B-HJ-Z]) +(?=[\p{Ll}’])/u, "$1");
        open = !open ? rest : /\p{L}-$/u.test(open) && /^\p{Ll}/u.test(rest) ? open.slice(0, -1) + rest
          : /—$/.test(open) ? open + rest : `${open} ${rest}`;
      }
    }
  }
  close();
  return paragraphs.join("\n");
}
