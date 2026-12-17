import { describe, expect, it } from "vitest";
import { textHash, wordCount } from "../lib/chapter-text";
import { chapterState, duplicateNumbers, matchRenames, normalizeTitle, parseChapterName, proposedRows, renameReason, titleSimilarity } from "../lib/schema/chapters";

describe("chapter file names", () => {
  it("gives numbers and titles", () => {
    expect(parseChapterName("../Chapters/Chapter 00 - Prologue.md")).toEqual({ number: 0, title: "Prologue" });
    expect(parseChapterName("Chapter 09 - Part 2 - The ferry.md")).toEqual({ number: 9, title: "Part 2 - The ferry" });
    expect(parseChapterName("12 Low water.md")).toEqual({ number: 12, title: "Low water" });
    expect(parseChapterName("Ch. 3.md")).toEqual({ number: 3, title: "Ch. 3" });
    expect(parseChapterName("1984 was cold.md").number).toBe(1984);
    expect(parseChapterName("3rd letter.md")).toEqual({ title: "3rd letter" });
    expect(parseChapterName("A poem.md")).toEqual({ title: "A poem" });
  });

  it("flags repeated numbers and leaves unnumbered files unchecked", () => {
    const files = ["Poem.md", "Chapter 24 - Rewrite.md", "Chapter 2 - Two.md", "Chapter 24 - Fountain.md"];
    expect([...duplicateNumbers(files)]).toEqual([24]);
    expect(proposedRows(files).map(({ title, included }) => [title, included]))
      .toEqual([["Two", true], ["Fountain", true], ["Rewrite", true], ["Poem", false]]);
    expect(proposedRows(["b.md", "a.md"]).every(({ included }) => included)).toBe(true);
  });
});

describe("text hashes", () => {
  const text = "---\ntag: x\n---\n# One\n\nThe tide came in.\nIt stayed.\n\nAda left.\n";

  it("ignore front matter, comments, and spacing", () => {
    const edited = [
      "# One\n\nThe tide came in. %% check this %%\nIt stayed.\n\nAda left.",
      "# One\n\nThe tide came in.\n%% a note\n\nover lines %%\nIt stayed.\n\n%% another %%\n\nAda  left.\n",
      "%%top%%\n# One\r\n\r\nThe tide came in.\r\nIt stayed.\r\n\r\nAda left.\r\n",
    ];
    for (const markdown of edited) expect(textHash([markdown])).toBe(textHash([text]));
  });

  it("change with the words, headings, paragraphs, and file order", () => {
    expect(textHash([text.replace("stayed", "left")])).not.toBe(textHash([text]));
    expect(textHash([text.replace("# One", "# Two")])).not.toBe(textHash([text]));
    expect(textHash([text.replace("\n\nAda", " Ada")])).not.toBe(textHash([text]));
    expect(textHash(["a", "b"])).not.toBe(textHash(["b", "a"]));
  });

  it("counts prose words without headings or comments", () => {
    expect(wordCount("# A long heading\n\nOne two—three, well-known don't. %% four five %% — 6")).toBe(6);
  });
});

describe("chapter state and renames", () => {
  it("tells changed, new, unrecorded and missing apart", () => {
    const base = { files: ["a.md"], hash: "1", analysed: true };
    expect(chapterState({ ...base, recorded: "1" })).toBe("current");
    expect(chapterState({ ...base, recorded: "2" })).toBe("changed");
    expect(chapterState(base)).toBe("unrecorded");
    expect(chapterState({ ...base, analysed: false })).toBe("new");
    expect(chapterState({ ...base, hash: undefined })).toBe("missing");
    expect(chapterState({ ...base, files: [] })).toBe("no-file");
  });

});

describe("rename matching", () => {
  const gone = (file: string, chapterTitle = "", hash?: string, chapterId = file) => ({ file, hash, chapterId, chapterTitle });
  const pairs = (suggestions: ReturnType<typeof matchRenames>) => suggestions.map(({ from, to }) => [from, to]);

  it("normalizes accents, case and punctuation", () => {
    expect(normalizeTitle("  Déjà-Vu: The  Gate! ")).toBe("deja vu the gate");
    expect(titleSimilarity("The Gate", "the gate!")).toBe(1);
    expect(titleSimilarity("", "x")).toBe(0);
    expect(titleSimilarity("chapter 07", "chapter 08")).toBeGreaterThanOrEqual(0.8);
  });

  it("matches the same text first, whatever the names", () => {
    const result = matchRenames([gone("a.md", "A", "h1")], [{ file: "b.md", hash: "h1" }, { file: "a-new.md", hash: "h2" }]);
    expect(result).toEqual([{ from: "a.md", to: "b.md", chapterId: "a.md", confidence: "exact-text", score: 1, sure: true }]);
    expect(renameReason(result[0])).toBe("same text");
  });

  it("follows a renamed and edited chapter by its title", () => {
    const result = matchRenames([gone("03 - The Gate.md", "The Gate", "old")],
      [{ file: "Chapter 04 - The gate.md", hash: "new" }, { file: "Epilogue.md", hash: "x" }]);
    expect(result).toMatchObject([{ to: "Chapter 04 - The gate.md", confidence: "exact-title", sure: true }]);
    expect(renameReason(result[0])).toBe("same title");
  });

  it("matches the chapter's own title when the old file name had none", () => {
    const result = matchRenames([gone("07.md", "The Gate")], [{ file: "09 - The Gate.md" }]);
    expect(result).toMatchObject([{ confidence: "exact-title", sure: true }]);
  });

  it("solves a full renumbering in one pass", () => {
    const titles = ["Arrival", "Tide", "Gate", "Salt", "Return"];
    const missing = titles.map((title, index) => gone(`0${index + 1} - ${title}.md`, title));
    const unlisted = titles.map((title, index) => ({ file: `0${index + 2} - ${title}.md` }));
    const result = matchRenames(missing, unlisted);
    expect(pairs(result)).toEqual(titles.map((title, index) => [`0${index + 1} - ${title}.md`, `0${index + 2} - ${title}.md`]));
    expect(result.every(({ confidence, sure }) => confidence === "exact-title" && sure)).toBe(true);
  });

  it("falls back to the chapter number when the title changed", () => {
    const result = matchRenames([gone("03 - The Gate.md", "The Gate")], [{ file: "03 - Under the bridge.md" }]);
    expect(result).toMatchObject([{ to: "03 - Under the bridge.md", confidence: "number", sure: false }]);
    expect(renameReason(result[0])).toBe("same chapter number, different title");
  });

  it("calls a small title edit similar, and not sure", () => {
    const result = matchRenames([gone("03 - The Gate.md", "The Gate")], [{ file: "03 - The Gates!.md" }]);
    expect(result).toMatchObject([{ confidence: "similar-title", sure: false }]);
    expect(result[0].score).toBeGreaterThan(0.8);
    expect(renameReason(result[0])).toMatch(/^title \d+% similar$/);
  });

  it("does not treat number-only file names as titles", () => {
    expect(matchRenames([gone("Chapter 07.md", "Chapter 07")], [{ file: "Chapter 08.md" }])).toEqual([]);
    expect(matchRenames([gone("07.md", "07")], [{ file: "Chapter 07.md" }]))
      .toMatchObject([{ confidence: "number", sure: false }]);
  });

  it("leaves two files with one title as suggestions, not sure", () => {
    const result = matchRenames([gone("a.md", "Gate")], [{ file: "01 - Gate.md" }, { file: "02 - gate.md" }]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ confidence: "exact-title", sure: false });
  });

  it("does not use the number when either side has a title match elsewhere", () => {
    // 05 - Moon keeps its title elsewhere, so the same-numbered "05 - Sun" is not a guess for it.
    const result = matchRenames([gone("05 - Moon.md", "Moon"), gone("06 - Star.md", "Star")],
      [{ file: "07 - Moon.md" }, { file: "05 - Sun.md" }]);
    expect(pairs(result)).toEqual([["05 - Moon.md", "07 - Moon.md"]]);
    // And a file with a title match elsewhere is not handed out by number.
    expect(matchRenames([gone("05 - Moon.md", "Moon"), gone("09 - Sky.md", "Sky")],
      [{ file: "09 - Moon.md" }, { file: "05 - Other.md" }])).toMatchObject([{ from: "05 - Moon.md", to: "09 - Moon.md" }]);
  });

  it("uses every file at most once and prefers the stronger pair", () => {
    const result = matchRenames([gone("a - Gate.md", "Gate", "h"), gone("b - Gate.md", "Gate")],
      [{ file: "c - Gate.md", hash: "h" }, { file: "d - Gate.md" }]);
    expect(pairs(result)).toEqual([["a - Gate.md", "c - Gate.md"], ["b - Gate.md", "d - Gate.md"]]);
    expect(new Set(result.map(({ to }) => to)).size).toBe(2);
    expect(result.map(({ sure }) => sure)).toEqual([true, false]);
  });
});
