import { z } from "zod";
import { categoryId, type Setup } from "./layers";
import { recordId } from "./plotlines";

/** What the setup screen sends. Chapter rows are in reading order. */
const line = (max: number) => z.string().trim().min(1).max(max).regex(/^\P{Cc}*$/u);
const prose = z.string().trim().max(20_000);

export const setupInputSchema = z.object({
  title: line(160),
  chapters: z.array(z.object({
    key: z.string().min(1),
    id: recordId.optional(),
    title: z.string().trim().max(200),
    files: z.array(z.string().min(1)),
    included: z.boolean(),
  })).max(2000),
  categories: z.array(z.object({ id: recordId.optional(), name: line(80), description: z.string().trim().max(2000) })).max(100),
  guidance: z.object({
    premise: prose,
    intentionalStyle: prose,
    doNotInfer: prose,
    /** Row keys of the chosen chapters. */
    voiceReferenceKeys: z.array(z.string()),
  }),
  watchWords: z.array(line(80)).max(500),
});

export type SetupInput = z.infer<typeof setupInputSchema>;

export class SetupError extends Error {}

/** Turns the rows and categories into the setup file's lists, giving new records stable IDs. */
export function buildSetupLists(input: SetupInput, { allowedFiles, knownIds = [] }: {
  allowedFiles: Set<string>;
  /** Chapter IDs already in the project, which new chapters must not reuse. */
  knownIds?: string[];
}): Pick<Setup, "chapters" | "excluded" | "categories" | "guidance"> {
  const used = new Set<string>();
  for (const row of input.chapters) {
    for (const file of row.files) {
      if (!allowedFiles.has(file)) throw new SetupError(`"${file}" is not a Markdown file in the chapter folder. List the chapters again.`);
      if (used.has(file)) throw new SetupError(`"${file}" is in two chapters.`);
      used.add(file);
    }
  }

  const included = input.chapters.filter((row) => row.included);
  if (!included.length) throw new SetupError("Include at least one chapter.");
  const taken = new Set([...knownIds, ...input.chapters.flatMap(({ id }) => id ?? [])]);
  const assigned = new Set<string>();
  const keys = new Map<string, string>();
  const chapters = included.map((row) => {
    if (!row.title) throw new SetupError("Every included chapter needs a title.");
    let id = row.id;
    if (!id || assigned.has(id)) {
      id = categoryId(row.title, taken, "chapter");
      taken.add(id);
    }
    assigned.add(id);
    keys.set(row.key, id);
    return { id, title: row.title, files: row.files };
  });

  const categoryIds = new Set(input.categories.flatMap(({ id }) => id ?? []));
  const names = new Set<string>();
  const categories = input.categories.map(({ id: existing, name, description }) => {
    if (names.has(name.toLowerCase())) throw new SetupError(`There are two categories called "${name}".`);
    names.add(name.toLowerCase());
    const id = existing ?? categoryId(name, categoryIds);
    categoryIds.add(id);
    return { id, name, description };
  });

  const { premise, intentionalStyle, doNotInfer, voiceReferenceKeys } = input.guidance;
  return {
    chapters,
    excluded: input.chapters.filter((row) => !row.included).flatMap((row) => row.files),
    categories,
    guidance: {
      premise, intentionalStyle, doNotInfer,
      voiceReferenceChapterIds: voiceReferenceKeys.flatMap((key) => keys.get(key) ?? []),
    },
  };
}
