import { describe, expect, it } from "vitest";
import { textHash, wordCount } from "../lib/chapter-text";
import { chapterState, duplicateNumbers, findRenames, parseChapterName, proposedRows } from "../lib/schema/chapters";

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

  it("matches a missing file to unlisted files with the same text", () => {
    expect(findRenames([{ file: "old.md", hash: "1" }, { file: "gone.md" }],
      [{ file: "new.md", hash: "1" }, { file: "other.md", hash: "2" }]))
      .toEqual([{ from: "old.md", candidates: ["new.md"] }]);
  });
});
