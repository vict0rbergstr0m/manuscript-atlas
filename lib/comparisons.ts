/**
 * Authors the book can be compared with: the built-in ones, whose numbers ship with the app, and the
 * ones added from book files the author owns. Only numbers and typed details are kept, never text.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { queueWrite, readOptionalFile, writeJsonFile } from "./atomic-json";
import references from "./prose/reference-authors.json";
import { styleSchema, type StyleNumbers } from "./prose/style";
import { stateDirectory } from "./vault";

const text = z.string().trim().min(1).max(120).regex(/^\P{Cc}*$/u);
const year = z.preprocess((value) => value === "" || value === null ? undefined : value,
  z.coerce.number().int().min(1).max(2200).optional());

export const detailsSchema = z.object({
  title: text,
  author: text,
  birthYear: year,
  deathYear: year,
  publicationYear: year,
});
export type Details = z.infer<typeof detailsSchema>;

const entrySchema = detailsSchema.extend({
  id: z.string().regex(/^own-[0-9a-f-]{36}$/),
  addedAt: z.string(),
  numbers: styleSchema,
});
type Entry = z.infer<typeof entrySchema>;
const fileSchema = z.object({ schemaVersion: z.literal(1), books: z.array(entrySchema) });

const file = () => path.join(stateDirectory(), "comparisons.json");

async function read() {
  const contents = await readOptionalFile(file());
  return { contents, books: contents === null ? [] : fileSchema.parse(JSON.parse(contents)).books };
}

async function change(edit: (books: Entry[]) => Entry[]) {
  return queueWrite(async () => {
    const { contents, books } = await read();
    await mkdir(stateDirectory(), { recursive: true, mode: 0o700 });
    await writeJsonFile(file(), { schemaVersion: 1, books: edit(books) }, { expected: contents, mode: 0o600 });
  });
}

export async function addComparison(details: Details, numbers: StyleNumbers) {
  const entry = { ...details, id: `own-${randomUUID()}`, addedAt: new Date().toISOString(), numbers };
  await change((books) => {
    if (books.length >= 50) throw new Error("There are already 50 books of your own. Remove one first.");
    return [...books, entry];
  });
  return entry.id;
}

export function removeComparison(id: string) {
  return change((books) => books.filter((book) => book.id !== id));
}

/** Whole years from `born` to `date`, both as YYYY-MM-DD. */
export function ageOn(born: string, date: string) {
  const years = Number(date.slice(0, 4)) - Number(born.slice(0, 4));
  return date.slice(5, 10) < born.slice(5, 10) ? years - 1 : years;
}

export type Comparison = {
  id: string;
  /** For the narrow labels beside the bars. */
  short: string;
  author: string;
  book: string;
  genre?: string;
  born?: number;
  published?: string;
  life?: string;
  note?: string;
  own: boolean;
  numbers: StyleNumbers;
};

const day = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function builtIn(now: Date): Comparison[] {
  return references.map((entry) => {
    const born = Number(entry.born.slice(0, 4));
    const died = "died" in entry ? entry.died as string : undefined;
    return {
      id: entry.id, short: entry.short, author: entry.author, book: entry.book, genre: entry.genre, born,
      published: `Published ${entry.published.slice(0, 4)}, aged ${ageOn(entry.born, entry.published)}`,
      life: died ? `Born ${born} · died ${died.slice(0, 4)}, aged ${ageOn(entry.born, died)}`
        : `Born ${born} · ${ageOn(entry.born, day(now))} today`,
      note: "note" in entry ? entry.note as string : undefined,
      own: false,
      numbers: styleSchema.parse(entry.numbers),
    };
  });
}

/** Years only are typed for your own books, so their ages are approximate. */
function ownBook({ id, title, author, birthYear: born, deathYear, publicationYear, numbers }: Entry, now: Date): Comparison {
  const age = (year: number) => born !== undefined && year >= born ? year - born : undefined;
  const atPublication = publicationYear === undefined ? undefined : age(publicationYear);
  const atDeath = deathYear === undefined ? undefined : age(deathYear);
  const today = age(now.getFullYear());
  return {
    id, author, book: title, born, own: true, numbers,
    short: author.split(/\s+/).at(-1)!,
    published: publicationYear === undefined ? undefined
      : `Published ${publicationYear}${atPublication === undefined ? "" : `, aged about ${atPublication}`}`,
    life: born === undefined ? undefined
      : deathYear !== undefined ? `Born ${born} · died ${deathYear}${atDeath === undefined ? "" : `, aged about ${atDeath}`}`
      : `Born ${born}${today === undefined ? "" : ` · about ${today} today`}`,
  };
}

/** Everyone, oldest first: an order that ranks nothing. */
export async function loadComparisons(now = new Date()) {
  let own: Comparison[] = [];
  let message: string | undefined;
  try {
    own = (await read()).books.map((book) => ownBook(book, now));
  } catch (error) {
    console.error("Could not read the added books", error);
    message = "The books you added could not be read.";
  }
  const authors = [...builtIn(now), ...own].sort((a, b) => (a.born ?? Infinity) - (b.born ?? Infinity));
  return { authors, message };
}
