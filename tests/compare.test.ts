import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addComparison, ageOn, loadComparisons, removeComparison } from "../lib/comparisons";
import { bookFileChapters, measureBookFile } from "../lib/prose/book-file";
import { markupParagraphs } from "../lib/prose/epub";
import { isHardWrapped, pagedText, plainParagraphs } from "../lib/prose/import";
import references from "../lib/prose/reference-authors.json";
import { measureStyle, styleSchema } from "../lib/prose/style";

// All text here is made up.
const gutenberg = `The Project Gutenberg eBook of Nothing

*** START OF THE PROJECT GUTENBERG EBOOK NOTHING ***

CONTENTS

 CHAPTER I

CHAPTER I

[Illustration: A boat [_Copyright_]]

The ferry came in slowly and the old man watched it from
the pier. He did not move until the ropes were tied.
Then he stood.

"You are _very_ late," he said. "I had almost given up on
you."[1] She laughed--it was not a kind laugh--and
walked past him.

THE END

*** END OF THE PROJECT GUTENBERG EBOOK NOTHING ***

Licence text that must not be counted.
`;

describe("preparing a published book", () => {
  it("rejoins wrapped lines and drops headings, boilerplate and marks", () => {
    expect(isHardWrapped(gutenberg)).toBe(true);
    expect(plainParagraphs(gutenberg, { from: "^CHAPTER I$" })).toEqual([
      "The ferry came in slowly and the old man watched it from the pier. He did not move until the ropes were tied. Then he stood.",
      '"You are very late," he said. "I had almost given up on you." She laughed—it was not a kind laugh—and walked past him.',
    ]);
  });

  it("keeps one paragraph to a line when the file is not wrapped", () => {
    const text = "Chapter 1\n\nShe left.\n\n[[A note.]]\n\nHe stayed and *waited*.\nNobody came.";
    expect(plainParagraphs(text, { drop: "^\\[\\[" })).toEqual(["She left.", "He stayed and waited.", "Nobody came."]);
  });

  it("measures wrapped, curly and straight versions alike", () => {
    const wrapped = plainParagraphs(gutenberg, { from: "^CHAPTER I$" });
    const straight = measureStyle([wrapped]);
    const curly = measureStyle([wrapped.map((line) => line.replace(/"([^"]*)"/g, "“$1”"))]);
    expect(curly).toEqual(straight);
    // The same text as a manuscript would hold it.
    const manuscript = measureStyle(bookFileChapters("a.md", Buffer.from(
      "# One\n\nThe ferry came in slowly and the old man watched it from the pier. He did not move until the ropes were tied. Then he stood.\n\n" +
      "“You are *very* late,” he said. “I had almost given up on you.” She laughed—it was not a kind laugh—and walked past him.")));
    expect(manuscript).toEqual(straight);
    expect(straight.paragraph).toBe(straight.words / 2);
    expect(straight.dialogue).toBeGreaterThan(20);
  });

  it("rebuilds paragraphs from typeset pages", () => {
    const page = "\n      12     A. Writer\n\n          The boat was empty and no-\n      body saw it. Nothing else\n      moved on the water.\n          He waited. The light went\n      out on the far bank.\n      Then rain.\n\nProof\n";
    const next = "         2\nt t t t t\n\n      T   he tide turned.\n\nProof\n";
    expect(pagedText(`${page}\f${next}`, { head: /A\. Writer/, foot: /^Proof/, skip: /^(\d+|t( t)+)$/ }).split("\n"))
      .toEqual(["The boat was empty and nobody saw it. Nothing else moved on the water.", "He waited. The light went out on the far bank. Then rain.", "The tide turned."]);
  });
});

/** A minimal ZIP: local headers, a central directory and its end record. */
function zip(files: Record<string, string>, { encrypted = false } = {}) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, contents] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(contents));
    const header = (size: number, signature: number, flagsAt: number) => {
      const buffer = Buffer.alloc(size);
      buffer.writeUInt32LE(signature, 0);
      buffer.writeUInt16LE(encrypted ? 1 : 0, flagsAt);
      buffer.writeUInt16LE(8, flagsAt + 2);
      buffer.writeUInt32LE(data.length, flagsAt + 12);
      buffer.writeUInt16LE(Buffer.byteLength(name), flagsAt + 20);
      return buffer;
    };
    const local = header(30, 0x04034b50, 6);
    const entry = header(46, 0x02014b50, 8);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const page = (body: string) => `<?xml version="1.0"?><html><head><title>Never counted</title></head><body>${body}</body></html>`;
const epub = (chapter: string) => ({
  "META-INF/container.xml": '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
  "OPS/book.opf": `<package><manifest>
    <item id="copyright" href="copyright.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/>
    <item id="up" href="../../../etc/passwd" media-type="application/xhtml+xml"/>
  </manifest><spine><itemref idref="copyright"/><itemref idref="c1"/><itemref idref="up"/></spine></package>`,
  "OPS/copyright.xhtml": page("<p>All rights reserved.</p>"),
  "OPS/text/one.xhtml": chapter,
});

describe("EPUB files", () => {
  const chapter = page('<h1>One</h1><p>The <em>tide</em>\n rose&#8212;fast.</p><script>alert("<p>no</p>")</script>'
    + "<!-- <p>hidden</p> --><p>&ldquo;Run,&rdquo; she said.<br/>Nobody did.</p>");

  it("reads the story's paragraphs only", () => {
    expect(bookFileChapters("a.epub", zip(epub(chapter)))).toEqual([["The tide rose—fast.", "“Run,” she said.", "Nobody did."]]);
    expect(markupParagraphs('<body epub:type="backmatter"><p>Thanks.</p></body>')).toEqual([]);
  });

  it("refuses damaged, protected, oversized and tiny files", () => {
    expect(() => bookFileChapters("a.epub", Buffer.from("not a zip at all, just words"))).toThrow("could not be read");
    expect(() => bookFileChapters("a.epub", zip(epub(chapter), { encrypted: true }))).toThrow("DRM");
    expect(() => bookFileChapters("a.epub", zip(epub(" ".repeat(9 * 1024 * 1024))))).toThrow(/too large|could not be read/);
    expect(() => bookFileChapters("a.pdf", Buffer.from("x"))).toThrow(".txt, .md or .epub");
    expect(() => measureBookFile("a.txt", Buffer.from("Too short."))).toThrow("too few");
  });
});

describe("comparisons", () => {
  let temporary: string;
  beforeEach(async () => {
    temporary = await mkdtemp(path.join(tmpdir(), "atlas-compare-"));
    vi.stubEnv("ATLAS_STATE_DIR", temporary);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(temporary, { recursive: true, force: true });
  });

  it("works out ages from the dates, as of the day asked", async () => {
    expect(ageOn("1975-12-19", "2026-12-18")).toBe(50);
    expect(ageOn("1975-12-19", "2026-12-19")).toBe(51);
    const { authors } = await loadComparisons(new Date(2026, 11, 10));
    expect(authors).toHaveLength(references.length);
    const of = (id: string) => authors.find((author) => author.id === id)!;
    expect(of("dostoevsky")).toMatchObject({ published: "Published 1866, aged 44", life: "Born 1821 · died 1881, aged 59" });
    expect(of("dostoevsky").note).toContain("Constance Garnett");
    expect(of("sanderson")).toMatchObject({ published: "Published 2009, aged 33", life: "Born 1975 · 50 today" });
    expect(authors.map(({ born }) => born)).toEqual([...authors.map(({ born }) => born)].sort());
    for (const entry of references) expect(styleSchema.parse(entry.numbers).words).toBeGreaterThan(50_000);
  });

  it("keeps only numbers and typed details for your own books, and removes them", async () => {
    const text = Array.from({ length: 300 }, () => "The grey heron waited quietly by the sluice.").join("\n");
    const id = await addComparison({ title: "Herons", author: "Ann Other", birthYear: 1980, publicationYear: 2015 },
      measureBookFile("herons.txt", Buffer.from(text)));
    const saved = await readFile(path.join(temporary, "comparisons.json"), "utf8");
    expect(saved).not.toContain("sluice");
    expect((await loadComparisons(new Date(2026, 0, 1))).authors.find((author) => author.id === id)).toMatchObject({
      short: "Other", book: "Herons", own: true, published: "Published 2015, aged about 35", life: "Born 1980 · about 46 today",
    });
    await removeComparison(id);
    expect((await loadComparisons()).authors).toHaveLength(references.length);
  });
});
