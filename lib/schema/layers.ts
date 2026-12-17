import { z } from "zod";
import { manuscriptSchema } from "./manuscript";
import { characterLocationsSchema, mapImageContentType, mapSchema, placeDescriptionSchema } from "./map";
import { recordId } from "./plotlines";
import { authorTimelineSchema } from "./story";

/** File layouts of schema v2. All file paths in them are relative to the master JSON's folder. */

const name = z.string().trim().min(1);
const text = z.string().default("");

export const setupSchema = z.object({
  schemaVersion: z.literal(2),
  title: name,
  chapterFolder: z.string(),
  /** Array order is reading order. */
  chapters: z.array(z.object({ id: recordId, title: name, files: z.array(z.string().min(1)) })),
  excluded: z.array(z.string()).default([]),
  /** Chapters the author took out of the list. Kept whole so they can be restored; their analysis stays on disk. */
  removedChapters: z.array(z.object({ id: recordId, title: name, files: z.array(z.string()) })).default([]),
  categories: z.array(z.object({ id: recordId, name: name.max(80), description: text })).default([]),
  guidance: z.object({
    premise: text,
    intentionalStyle: text,
    doNotInfer: text,
    voiceReferenceChapterIds: z.array(recordId).default([]),
  }).default({ premise: "", intentionalStyle: "", doNotInfer: "", voiceReferenceChapterIds: [] }),
});

// Added records are checked one by one during the merge, so one bad record cannot block the project.
const addedRecords = z.array(z.looseObject({ id: recordId })).default([]);

export const authorSchema = z.object({
  schemaVersion: z.literal(2),
  /** Keyed "kind:id", then by field. A null value means the author cleared the field. */
  overrides: z.record(z.string(), z.record(z.string(), z.object({ value: z.unknown(), aiWas: z.unknown() }))).default({}),
  added: z.object({
    characters: addedRecords,
    locations: addedRecords,
    glossary: addedRecords,
    plotlines: addedRecords,
    objects: addedRecords,
    threads: addedRecords,
    facts: addedRecords,
  }).default({ characters: [], locations: [], glossary: [], plotlines: [], objects: [], threads: [], facts: [] }),
  removed: z.array(z.string()).default([]),
  /** "kind:from" to "kind:into". */
  merged: z.record(z.string(), z.string()).default({}),
  /** "location:id" of a place the AI merged or removed that the author brought back. */
  restored: z.array(z.string()).default([]),
  map: mapSchema.optional(),
  /** An empty description means the author removed it. */
  placeDetails: z.record(recordId, placeDescriptionSchema).default({}),
  placeAliases: z.record(name, z.array(name)).default({}),
  characterLocations: z.record(recordId, characterLocationsSchema).default({}),
  watchWords: z.array(z.string()).default([]),
  ignoredWords: z.array(z.string()).default([]),
  findingStatus: z.record(z.string(), z.unknown()).default({}),
  timeline: authorTimelineSchema.default({ gaps: {}, periodNames: {}, periodOrder: [] }),
  /** A character's chosen colour and portrait file. They are yours alone: the AI never sees them. */
  looks: z.record(recordId, z.object({
    color: z.string().regex(/^#[0-9a-f]{6}$/).optional().catch(undefined),
    portrait: z.string().refine((name) => Boolean(mapImageContentType(name))).optional().catch(undefined),
  })).default({}),
});

/** The AI-owned master: today's manuscript shape plus bookkeeping about the analysis. */
export const analysisSchema = manuscriptSchema.extend({
  schemaVersion: z.literal(2).optional(),
  analysis: z.object({
    chapters: z.record(recordId, z.object({
      textHash: z.string().optional(),
      analyzedAt: z.string().optional(),
      /** The run whose snapshot this analysis was made from. */
      runId: z.string().optional(),
    })).default({}),
    categoriesHash: z.string().optional(),
    runId: z.string().optional(),
  }).optional(),
});

export type Setup = z.infer<typeof setupSchema>;
export type Analysis = z.infer<typeof analysisSchema>;
export type Author = z.infer<typeof authorSchema>;
export type Category = Setup["categories"][number];

export function emptyAuthor(): Author {
  return authorSchema.parse({ schemaVersion: 2 });
}

export const layerSuffixes = [".setup.json", ".author.json"] as const;

/** Layer files are named after the master, like its notes file. */
export function layerPaths(masterPath: string) {
  const stem = masterPath.replace(/\.json$/i, "");
  return { setup: `${stem}${layerSuffixes[0]}`, author: `${stem}${layerSuffixes[1]}` };
}

export function findCategory(categories: Category[], value: string) {
  const wanted = value.trim().toLowerCase();
  return categories.find(({ id }) => id === value) ?? categories.find(({ name }) => name.toLowerCase() === wanted);
}

/** A readable ID made from a name, not already in `taken`. Never starts "a-", which marks the author's records. */
export function categoryId(name: string, taken: Iterable<string>, fallback = "category") {
  const used = new Set(taken);
  const base = name.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").replace(/^(a-)+/, "").slice(0, 60) || fallback;
  let id = base;
  for (let number = 2; used.has(id); number++) id = `${base}-${number}`;
  return id;
}
