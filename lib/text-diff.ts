/** A readable diff of chapter prose: by paragraph, then by word inside rewritten paragraphs. */
import { paragraphLayout, readerMarkdown, readerText } from "./reader-text";

export type Part = { type: "same" | "removed" | "added"; text: string };
export type Block = Part | { type: "changed"; parts: Part[] };

/** The visible paragraphs of a chapter's files. Comments and spacing do not count. */
export function readerLines(markdowns: string[]) {
  return markdowns.flatMap((markdown) => readerText(paragraphLayout(readerMarkdown(markdown, true))
    .replace(/^\*\*\*$/gm, "\\*\\*\\*"), true).split("\n"))
    .map((line) => line.replace(/\s+/gu, " ").trim()).filter(Boolean);
}

/** Longest common subsequence, as a list of kept, removed, and added items. */
function sequence(before: string[], after: string[]): Part[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  const width = b.length + 1;
  const lengths = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i * width + j] = a[i] === b[j] ? lengths[(i + 1) * width + j + 1] + 1
        : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }
  const same = (text: string): Part => ({ type: "same", text });
  const parts: Part[] = before.slice(0, start).map(same);
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      parts.push(same(a[i]));
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) {
      parts.push({ type: "removed", text: a[i++] });
    } else {
      parts.push({ type: "added", text: b[j++] });
    }
  }
  return parts.concat(before.slice(before.length - end).map(same));
}

/** Word changes between two versions of a paragraph, or nothing when they share too little to compare. */
function words(before: string, after: string): Part[] | undefined {
  const split = (text: string) => text.match(/\S+\s*|\s+/g) ?? [];
  const parts = sequence(split(`${before} `), split(`${after} `));
  const shared = parts.reduce((total, part) => total + (part.type === "same" ? part.text.length : 0), 0);
  if (shared < 0.35 * Math.max(before.length, after.length)) return;
  const joined: Part[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) joined.push({ type: "removed", text: removed });
    if (added) joined.push({ type: "added", text: added });
    removed = added = "";
  };
  for (const part of parts) {
    if (part.type === "removed") removed += part.text;
    else if (part.type === "added") added += part.text;
    else {
      flush();
      const last = joined.at(-1);
      if (last?.type === "same") last.text += part.text;
      else joined.push({ ...part });
    }
  }
  flush();
  return joined;
}

export function diffParagraphs(before: string[], after: string[]): Block[] {
  const blocks: Block[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  function flush() {
    let paired = 0;
    for (const text of removed) {
      const parts = paired < added.length ? words(text, added[paired]) : undefined;
      if (parts) {
        blocks.push({ type: "changed", parts });
        paired++;
      } else blocks.push({ type: "removed", text });
    }
    blocks.push(...added.slice(paired).map((text): Block => ({ type: "added", text })));
    removed = [];
    added = [];
  }
  for (const part of sequence(before, after)) {
    if (part.type === "removed") removed.push(part.text);
    else if (part.type === "added") added.push(part.text);
    else {
      flush();
      blocks.push(part);
    }
  }
  flush();
  return blocks;
}

/** Keeps `context` unchanged paragraphs around each change and counts the ones left out. */
export function collapseSame(blocks: Block[], context = 1) {
  const near = blocks.map((_, index) => blocks.slice(Math.max(0, index - context), index + context + 1)
    .some(({ type }) => type !== "same"));
  const result: (Block | { type: "skipped"; count: number })[] = [];
  blocks.forEach((block, index) => {
    if (near[index]) return result.push(block);
    const last = result.at(-1);
    if (last?.type === "skipped") last.count++;
    else result.push({ type: "skipped", count: 1 });
  });
  return result;
}

/** The plain-text form given to the agent: [-removed-] and {+added+}. */
export function formatDiff(blocks: Block[]) {
  return `${collapseSame(blocks).map((block) => {
    if (block.type === "skipped") return `... ${block.count} unchanged paragraph(s) ...`;
    if (block.type === "changed") {
      return block.parts.map(({ type, text }) => type === "same" ? text : type === "removed" ? `[-${text.trimEnd()}-] ` : `{+${text.trimEnd()}+} `)
        .join("").trim();
    }
    return block.type === "same" ? block.text : block.type === "removed" ? `[-${block.text}-]` : `{+${block.text}+}`;
  }).join("\n\n")}\n`;
}
