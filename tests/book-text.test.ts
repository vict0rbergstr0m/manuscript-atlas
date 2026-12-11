import { describe, expect, it } from "vitest";
import { textHash, wordCount } from "../lib/chapter-text";
import { proseParagraphs } from "../lib/prose/text";
import { markedMarkdown, paragraphLayout, readerComments, readerMarkdown, readerText } from "../lib/reader-text";
import { diffParagraphs, formatDiff, readerLines } from "../lib/text-diff";

const paragraphs = (markdown: string) => readerText(markdown).split("\n").filter(Boolean);

describe("indented paragraphs", () => {
  const indented = "The gate opened.\n\n\tAda went in.\n\n    Nobody followed her.";

  it("are prose, not code, everywhere chapter text is read", () => {
    expect(paragraphs(indented)).toEqual(["The gate opened.", "Ada went in.", "Nobody followed her."]);
    expect(wordCount(indented)).toBe(9);
    expect(textHash([indented])).not.toBe(textHash(["The gate opened."]));
    expect(proseParagraphs(indented)).toHaveLength(3);
    expect(readerLines([indented])).toHaveLength(3);
  });

  it("start a new paragraph without a blank line", () => {
    expect(proseParagraphs("The gate\n\tAda went in")).toEqual(["The gate", "Ada went in"]);
  });

  it("still leave fenced code out", () => {
    expect(paragraphs("Text.\n\n```\nhidden\n```")).toEqual(["Text."]);
  });
});

describe("scene breaks", () => {
  it.each(["\\*", "\\*\\*\\*", "\\* \\* \\*", "* * *", "***", "___", "---"])("reads %s as a break", (marker) => {
    expect(paragraphLayout(`Before.\n\n${marker}\n\nAfter.`).split("\n").filter(Boolean)).toEqual(["Before.", "***", "After."]);
  });

  it("keeps --- under a line as a heading, and leaves code alone", () => {
    expect(paragraphLayout("Title\n---")).toBe("Title\n---");
    expect(paragraphLayout("```\n\\*\n```")).toBe("```\n\\*\n```");
  });

  it("are not words or sentences", () => {
    const text = "Before.\n\n\\*\n\nAfter.";
    expect(wordCount(text)).toBe(2);
    expect(proseParagraphs(text)).toEqual(["Before.", "After."]);
    expect(proseParagraphs("Before.\n\\*\nAfter.")).toEqual(["Before.", "After."]);
  });
});

describe("comments", () => {
  const text = "---\ntag: %%not one%%\n---\nThe lamp %%too bright?%% glowed.\n\n%%\nCut this\nlater — maybe\n%%\n\nUse `%%code%%` here.\n\n```\n%%also code%%\n```\n\nHalf %% open.";

  it("are found where readerMarkdown removes them", () => {
    expect(readerComments(text)).toEqual([{ text: "too bright?", words: 2 }, { text: "Cut this\nlater — maybe", words: 4 }]);
    expect(readerMarkdown(text)).not.toMatch(/bright|Cut this/);
    expect(readerMarkdown(text)).toMatch(/%%code%%[\s\S]*%%also code%%[\s\S]*%% open/);
  });

  it("leave a mark without changing words, hashes, or paragraphs", () => {
    const marked = markedMarkdown("One.%%a%%\nTwo. %%b%%");
    expect(marked.comments).toEqual(["a", "b"]);
    expect(paragraphLayout(marked.markdown)).toBe("One.0\n\nTwo. 1");
    expect(wordCount("One. %%three more words%%")).toBe(1);
    expect(textHash(["One.\n\n%% note %%\n\nTwo."])).toBe(textHash(["One.\n\nTwo."]));
    expect(proseParagraphs("One.\n%% Note. %%\nTwo.")).toEqual(["One.", "Two."]);
  });

  it("do not hide a scene break on the same line", () => {
    expect(paragraphLayout(markedMarkdown("\\* %%break%%").markdown)).toContain("***");
  });
});

describe("chapter diff", () => {
  it("shows changed words inside a paragraph and whole added or removed paragraphs", () => {
    const blocks = diffParagraphs(
      readerLines(["Same line.\n\nAda walked to the old gate at dusk.\n\nGone entirely."]),
      readerLines(["Same line.\n\n\tAda ran to the old gate at dusk. %% note %%\n\nSomething else was written here instead."]),
    );
    expect(blocks[0]).toEqual({ type: "same", text: "Same line." });
    expect(blocks[1]).toMatchObject({ type: "changed" });
    expect(formatDiff(blocks)).toContain("Ada [-walked-] {+ran+} to the old gate");
    expect(blocks.map(({ type }) => type)).toEqual(["same", "changed", "removed", "added"]);
  });

  it("is empty of changes when only comments and spacing differ", () => {
    expect(diffParagraphs(readerLines(["A  b.\n\nC."]), readerLines(["A b. %%x%%\n\nC."])).every(({ type }) => type === "same")).toBe(true);
  });
});
