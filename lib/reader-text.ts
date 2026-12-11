import type { RootContent } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visibleWikiLabels } from "./name-matches";

function withoutFrontMatter(markdown: string) {
  return markdown.replace(/^\uFEFF/, "")
    .replace(/^---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m, (block, offset) => offset === 0 ? "" : block);
}

/** Where the `%%comments%%` are. Markers inside code, and a `%%` that is never closed, are ordinary text. */
function commentRanges(text: string) {
  const tokens = /^ {0,3}(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)|`+|%%/gm;
  const ranges: { start: number; end: number }[] = [];

  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    const [token, fence] = match;
    if (token === "%%") {
      const end = text.indexOf("%%", tokens.lastIndex);
      if (end < 0) continue;
      ranges.push({ start: match.index, end: end + 2 });
      tokens.lastIndex = end + 2;
    } else if (fence) {
      const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \t\r]*(?:\n|$)`, "gm");
      closing.lastIndex = tokens.lastIndex;
      tokens.lastIndex = closing.exec(text) ? closing.lastIndex : text.length;
    } else {
      const closing = new RegExp("(?<!`)" + token + "(?!`)", "g");
      closing.lastIndex = tokens.lastIndex;
      const end = closing.exec(text);
      if (end && !/\r?\n[ \t]*\r?\n/.test(text.slice(tokens.lastIndex, end.index))) {
        tokens.lastIndex = closing.lastIndex;
      }
    }
  }
  return ranges;
}

function replaceComments(text: string, replacement: (comment: string, start: number, end: number) => string) {
  let cursor = 0;
  const parts = commentRanges(text).map(({ start, end }) => {
    const part = text.slice(cursor, start) + replacement(text.slice(start, end), start, end);
    cursor = end;
    return part;
  });
  return parts.join("") + text.slice(cursor);
}

/** With `dropCommentLines`, lines that held nothing but a comment are removed instead of left blank. */
export function readerMarkdown(markdown: string, dropCommentLines = false) {
  // Copy code as written. Only editorial comments are removed.
  const result = replaceComments(withoutFrontMatter(markdown), (comment) => dropCommentLines
    ? `${comment.replace(/[^\r\n]*(\r?\n)/g, "\0$1").replace(/[^\r\n\0]+$/, "")}\0`
    : comment.replace(/[^\r\n]/g, ""));
  return dropCommentLines ? result.replace(/^[ \t\0]*\0[ \t\0]*(?:\r?\n|$)/gm, "").replace(/\0/g, "") : result;
}

/** Stands where comment `n` was, for the reading view. */
export const commentMarker = /\uE000(\d+)\uE001/g;
const markers = String.raw`(?:[ \t]*\uE000\d+\uE001)*`;

/**
 * The same text as `readerMarkdown`, with a marker where each comment was, and the comments. A comment on
 * lines of its own gets its own paragraph where that does not break a wrapped one.
 */
export function markedMarkdown(markdown: string, first = 0) {
  const text = withoutFrontMatter(markdown).replace(/[\uE000\uE001]/g, "");
  const comments: string[] = [];
  const marked = replaceComments(text, (comment, start, end) => {
    const body = comment.slice(2, -2).trim();
    if (!body) return "";
    const marker = `\uE000${first + comments.length}\uE001`;
    comments.push(body);
    const before = text.slice(0, start);
    const alone = /(?:^|\n)[ \t]*$/.test(before) && /^[ \t]*(?:\r?\n|$)/.test(text.slice(end));
    const earlier = before.replace(/%%[\s\S]*?%%/g, "").trimEnd();
    const boundary = !earlier || /\n[ \t]*\r?\n[ \t]*$/.test(before) || /[.!?…"”’'*_—]$/.test(earlier);
    return alone && boundary ? `\n${marker}\n` : marker;
  });
  return { markdown: marked, comments };
}

/** Words in a piece of plain text, counted as chapter words are. */
export function plainWords(text: string) {
  return text.split(/[\s—–]+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** The author's comments in a chapter file, in order. */
export function readerComments(markdown: string) {
  return markedMarkdown(markdown).comments.map((text) => ({ text, words: plainWords(text) }));
}

/**
 * In a manuscript a tab or four spaces start an ordinary paragraph, not a code block as in plain
 * Markdown. Everything that reads chapter text parses it with this.
 */
export const markdownParser = unified().use(remarkParse).use(function () {
  const data = this.data();
  (data.micromarkExtensions ??= []).push({ disable: { null: ["codeIndented"] } });
});

/** A line holding only a scene break. `---` counts only after a blank line; otherwise it underlines a heading. */
const sceneBreak = /^[ \t]*(?:\\\*(?:[ \t]*\\\*)*|\*(?:[ \t]*\*){2,}|_(?:[ \t]*_){2,}|-(?:[ \t]*-){2,})[ \t]*$/;

/**
 * Reads lines the way Obsidian shows them: scene breaks stand alone, and a line that ends a sentence
 * or an indented line starts a new paragraph. For display and sentence statistics; not for hashes.
 */
export function paragraphLayout(markdown: string) {
  let fence: string | undefined;
  let previous = "";
  const lines = markdown.split(/\r?\n/).flatMap((line) => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker && fence && marker.startsWith(fence)) fence = undefined;
    const bare = line.replace(commentMarker, "");
    const isBreak = !fence && sceneBreak.test(bare) && !(/^[ \t]*-/.test(bare) && previous.trim());
    previous = bare;
    if (!isBreak) return [line];
    const notes = line.match(commentMarker);
    return ["", ...notes ? [notes.join(""), ""] : [], "***", ""];
  });
  return lines.join("\n")
    .replace(new RegExp(String.raw`([.!?…"”’'*_—]${markers})[ \t]*\n(?=[ \t]*(?:\uE000\d+\uE001[ \t]*)*[*_]*["“‘']?[*_]*\p{Lu})`, "gu"), "$1\n\n")
    .replace(/([^\n])\n(?=(?:\t| {4})[ \t]*[^\s*+\-\d>|`~])/g, "$1\n\n");
}

export function readerText(markdown: string, includeHeadings = false) {
  function visibleText(node: RootContent): string {
    if (node.type === "text") return node.value.replace(/\r?\n[ \t]*/g, " ");
    if (node.type === "break") return " ";
    if (node.type === "inlineCode" || node.type === "image" || node.type === "imageReference") return "\n";
    if ((!includeHeadings && node.type === "heading") || node.type === "footnoteDefinition") return "";
    if ("children" in node) {
      const joiner = node.type === "paragraph" || node.type === "heading" || node.type === "emphasis" || node.type === "strong" ||
        node.type === "link" || node.type === "linkReference" ? "" : "\n";
      return node.children.map(visibleText).join(joiner);
    }
    return "";
  }
  const prose = markdownParser.parse(readerMarkdown(markdown, true)).children.map(visibleText).join("\n");
  return visibleWikiLabels(prose.normalize("NFC"));
}
