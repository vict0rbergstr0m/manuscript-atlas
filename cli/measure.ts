/**
 * Measures a local book file with the app's own counting. Only numbers are printed or stored; the book
 * stays where it is. Nothing is downloaded.
 *
 *   npm run measure -- --all [--write]
 *   npm run measure -- <file> [--from RE] [--to RE] [--drop RE] [--check]
 *   npm run measure -- <file> --id <author id> [--write] [--check]
 *
 * `--all` remeasures every built-in author from the files in `reference-books/` (ignored by git), as
 * listed in `lib/prose/reference-books.json`, and says what is missing. `--id` uses the preparation
 * recorded for a built-in author, and `--write` stores the new numbers. `--check` also prints the first
 * and last paragraphs counted, to confirm that only the story is in. A typeset PDF given on its own is
 * first converted with `pdftotext -layout book.pdf book.pages`; `--all` does that itself.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { bookFileChapters } from "../lib/prose/book-file";
import { cutText, pagedText, plainParagraphs, type Preparation } from "../lib/prose/import";
import books from "../lib/prose/reference-books.json";
import { measureStyle } from "../lib/prose/style";

// `npm run` starts in the app's folder.
const dataFile = path.join(process.cwd(), "lib", "prose", "reference-authors.json");
const bookFolder = path.join(process.cwd(), "reference-books");

type Recorded = Preparation & { pages?: { head: string; foot: string; skip?: string } };
type Author = { id: string; preparation: Recorded; numbers: Record<string, unknown> };

function chaptersOf(file: string, bytes: Buffer, preparation: Recorded) {
  if (!preparation.pages) return bookFileChapters(file, bytes, preparation);
  const { head, foot, skip } = preparation.pages;
  const text = pagedText(cutText(bytes.toString("utf8"), preparation), {
    head: new RegExp(head), foot: new RegExp(foot), skip: skip ? new RegExp(skip) : undefined,
  });
  return [plainParagraphs(text, { drop: preparation.drop })];
}

function check(chapters: string[][]) {
  const paragraphs = chapters.flat();
  console.error([`${paragraphs.length} paragraphs`, ...paragraphs.slice(0, 4), "…", ...paragraphs.slice(-4)]
    .map((line) => line.slice(0, 160)).join("\n"));
}

const save = (authors: Author[]) => writeFile(dataFile, `${JSON.stringify(authors, null, 2)}\n`);

/** The figures that differ from the stored ones, apart from ones not stored before. */
function changes(before: Record<string, unknown>, after: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(after).flatMap(([name, value]) => {
    const old = before[name];
    if (old === undefined) return [];
    if (typeof value === "object" && value) return changes(old as Record<string, unknown>, value as Record<string, unknown>, `${name}.`);
    return old === value ? [] : [`${prefix}${name} ${old} -> ${value}`];
  });
}

async function measureAll(authors: Author[], write: boolean, show: boolean) {
  const temporary = await mkdtemp(path.join(tmpdir(), "atlas-measure-"));
  const missing: string[] = [];
  try {
    for (const author of authors) {
      const book = books.find(({ id }) => id === author.id);
      if (!book) {
        missing.push(`${author.id}: not listed in lib/prose/reference-books.json`);
        continue;
      }
      let file = path.join(bookFolder, book.file);
      let bytes = await readFile(file).catch(() => undefined);
      if (!bytes) {
        missing.push(`${author.id}: reference-books/${book.file} (from ${book.url})`);
        continue;
      }
      if (createHash("sha256").update(bytes).digest("hex") !== book.sha256) {
        console.error(`${author.id}: ${book.file} is not the file recorded in the manifest, so its numbers may differ.`);
      }
      if (book.file.endsWith(".pdf")) {
        const pages = path.join(temporary, `${author.id}.pages`);
        execFileSync("pdftotext", ["-layout", file, pages]);
        file = pages;
        bytes = await readFile(file);
      }
      const chapters = chaptersOf(file, bytes, author.preparation);
      if (show) check(chapters);
      const numbers = measureStyle(chapters);
      const changed = changes(author.numbers, numbers);
      console.log(`${author.id}: ${changed.length ? `changed: ${changed.join(", ")}` : "earlier numbers unchanged"}`);
      console.log(JSON.stringify(numbers));
      author.numbers = numbers;
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  if (write) await save(authors);
  if (missing.length) {
    console.error(`\nMissing, so not measured:\n  ${missing.join("\n  ")}`);
    process.exitCode = 1;
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: "string" }, to: { type: "string" }, drop: { type: "string" }, id: { type: "string" },
      write: { type: "boolean" }, check: { type: "boolean" }, all: { type: "boolean" },
    },
  });
  const authors: Author[] = JSON.parse(await readFile(dataFile, "utf8"));
  if (values.all) return measureAll(authors, !!values.write, !!values.check);

  const file = positionals[0];
  if (!file) throw new Error("Give the file to measure, or --all.");
  const author = values.id ? authors.find((entry) => entry.id === values.id) : undefined;
  if (values.id && !author) throw new Error(`No built-in author "${values.id}".`);
  const chapters = chaptersOf(file, await readFile(file), author?.preparation ?? values);

  const numbers = measureStyle(chapters);
  if (values.check) check(chapters);
  console.log(JSON.stringify(numbers));
  if (values.write) {
    if (!author) throw new Error("--write needs --id.");
    author.numbers = numbers;
    await save(authors);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
