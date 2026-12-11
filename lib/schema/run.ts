import { z } from "zod";
import { conditionSchema } from "./conditions";
import { bookFactsSchema, manuscriptSchema } from "./manuscript";
import { placeTypes } from "./place-types";
import { plotConnectionSchema, plotlineSchema, recordId } from "./plotlines";
import { factSchema, objectSchema, threadSchema } from "./story";
import { populationSchema } from "./settlement";

/** Files of an AI run, in `runs/<id>/` beside the master. */

/** Run kinds and the guide in `docs/agent/` each one follows. Later kinds add a line here. */
export const runGuides = { initial: "analysis", update: "analysis", coach: "prose", voice: "prose", triage: "prose", continuity: "continuity", "plot-logic": "plot-logic" } as const;
export type RunKind = keyof typeof runGuides;

export const runIdPattern = /^\d{4}-\d{2}-\d{2}_\d{4}-[a-z]+(-[a-z]+)*(-\d+)?$/;
const runPath = z.string().regex(/^(?!.*\.\.)runs\/[^\\]+$/);

export const requestSchema = z.object({
  schemaVersion: z.literal(2),
  id: z.string().regex(runIdPattern),
  kind: z.enum(Object.keys(runGuides) as [RunKind, ...RunKind[]]),
  createdAt: z.string(),
  /** A run only for the places: types, parents and conditions, with no chapter to write. */
  places: z.boolean().optional(),
  /** File name of the master, beside the runs folder. */
  master: z.string().regex(/^[^/\\]+\.json$/i),
  /** SHA-256 of each file the agent must leave alone; null when it did not exist. */
  protected: z.record(z.string().regex(/^[^/\\]+$/), z.string().nullable()),
  contextHash: z.string(),
  categoriesHash: z.string(),
  /** The author's chapters in reading order. */
  chapters: z.array(z.object({
    id: recordId,
    number: z.number(),
    title: z.string(),
    textHash: z.string().optional(),
    /** The agent must write this chapter. */
    required: z.boolean(),
    /** The text is unchanged; the chapter is read again to add the story details. */
    backfill: z.boolean().optional(),
    /**
     * Copies of the chapter's files, relative to the project folder. `path` is the file as it was, for
     * history; `read` is the same without front matter and comments, for the agent.
     */
    snapshots: z.array(z.object({
      source: z.string(), path: runPath, sha256: z.string(),
      read: runPath.optional(), readSha256: z.string().optional(),
    })),
    diff: runPath.optional(),
  })),
});
export type RunRequest = z.infer<typeof requestSchema>;

export const contextSchema = z.looseObject({
  categories: z.array(z.object({ id: recordId, name: z.string(), description: z.string() })),
  /**
   * `type`, `parentId` and `conditions` are what the author sees now; `authorSet` names the ones the author chose, which the agent must not
   * propose. `label` marks a place that so far only appears as a scene's place name: a proposal for it makes it a location.
   */
  locations: z.array(z.object({
    id: recordId, name: z.string(),
    type: z.enum(placeTypes).optional(), parentId: recordId.optional(),
    conditions: z.array(conditionSchema).optional(),
    population: populationSchema.nullable().optional(),
    authorSet: z.array(z.enum(["type", "parentId", "conditions", "population"])).optional(),
    label: z.boolean().optional(),
  })),
  authorEdits: z.looseObject({
    added: z.looseObject({
      characters: z.array(z.looseObject({ id: recordId })),
      glossary: z.array(z.looseObject({ id: recordId })).default([]),
      plotlines: z.array(z.looseObject({ id: recordId })).default([]),
      threads: z.array(z.looseObject({ id: recordId })).default([]),
      facts: z.array(z.looseObject({ id: recordId })).default([]),
      objects: z.array(z.looseObject({ id: recordId })).default([]),
    }),
    removed: z.array(z.string()).default([]),
    merged: z.record(z.string(), z.string()).default({}),
  }),
  /** The AI's own records so far. Their IDs must be kept or retired. */
  previous: manuscriptSchema.partial(),
});
export type RunContext = z.infer<typeof contextSchema>;

const shape = manuscriptSchema.shape;
const chapterShape = shape.chapters.element.shape;
const sceneOutput = shape.scenes.element.omit({ chapterId: true }).extend({ startQuote: z.string().trim().min(1) }).strict();

export const chapterOutputSchema = z.strictObject({
  id: recordId,
  summary: z.string().trim().min(1),
  readingExperience: chapterShape.readingExperience,
  mentionedPlaces: chapterShape.mentionedPlaces,
  primaryLocationId: chapterShape.primaryLocationId,
  scenes: z.array(sceneOutput),
});
export type ChapterOutput = z.infer<typeof chapterOutputSchema>;

/** What the text says about where a place lies. Only these fields of an existing location, or of a place known only from scene labels, can be proposed. */
const placeTypeOutput = z.enum(placeTypes, { error: (issue) => `Unknown place type ${JSON.stringify(issue.input)}. Use one of: ${placeTypes.join(", ")}.` });
export const placeProposalSchema = z.strictObject({ id: recordId, type: placeTypeOutput.optional(), parentId: recordId.optional(), conditions: z.array(conditionSchema).optional(), population: populationSchema.optional() });
export type PlaceProposal = z.infer<typeof placeProposalSchema>;

export const bookOutputSchema = z.strictObject({
  ...bookFactsSchema.required().shape,
  characters: z.array(shape.characters.element.strict()),
  plotlines: z.array(plotlineSchema.strict()),
  plotConnections: z.array(plotConnectionSchema),
  acts: z.array(shape.acts.unwrap().element.strict()),
  glossary: z.array(shape.glossary.unwrap().element.strict()),
  placeAliases: shape.placeAliases.unwrap(),
  threads: z.array(threadSchema.strict()).optional(),
  facts: z.array(factSchema.strict()).optional(),
  objects: z.array(objectSchema.strict()).optional(),
  locations: z.array(placeProposalSchema).optional(),
  retired: z.array(z.strictObject({
    id: recordId,
    reason: z.string().trim().min(1),
    replacedBy: recordId.optional(),
  })),
});
export type BookOutput = z.infer<typeof bookOutputSchema>;
