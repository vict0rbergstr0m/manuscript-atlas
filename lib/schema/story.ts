import { z } from "zod";
import { recordId } from "./plotlines";

/**
 * Story records: scene elements and chronology, setups and payoffs, who knows what, and objects.
 * All optional, so masters and runs made before them stay valid. Rules that tie fields together are
 * checked on agent output only: the author changes one field at a time.
 */

const name = z.string().trim().min(1);

export const certainties = ["stated", "inferred", "unclear"] as const;
export const threadStatuses = ["open", "paid-off", "abandoned"] as const;
/** In the order they come within a day. */
export const timesOfDay = ["before-dawn", "dawn", "morning", "midday", "afternoon", "evening", "night"] as const;
export const timeOfDayLabels: Record<(typeof timesOfDay)[number], string> = {
  "before-dawn": "Before dawn", dawn: "Dawn", morning: "Morning", midday: "Midday", afternoon: "Afternoon", evening: "Evening", night: "Night",
};

export const sceneStoryShape = {
  purpose: z.string().optional(),
  conflict: z.string().optional(),
  outcome: z.string().optional(),
  openingHook: z.string().optional(),
  closingHook: z.string().optional(),
  /** Where the scene falls in story time. Only the order of the numbers matters. */
  storyOrder: z.number().optional(),
  storyTime: z.string().optional(),
  storyCertainty: z.enum(certainties).optional(),
  /** Day 1 is the first scene of the main story; earlier days are 0, -1 and so on. */
  storyDay: z.number().int().optional(),
  timeOfDay: z.enum(timesOfDay).optional(),
  /** A named stretch of backstory, such as "The king's childhood". Used instead of a day. */
  storyPeriod: z.string().trim().min(1).optional(),
  approximate: z.boolean().optional(),
};

/** The author's changes to the timeline as a whole, kept in the author file so that AI runs leave them be. */
export const authorTimelineSchema = z.object({
  /** The scene that is Day 1. `base` is what was taken off the AI's numbers, for when the scene has none. */
  dayOne: z.object({ sceneId: recordId, base: z.number().int() }).optional(),
  /** By scene: it happens `days` after the scene `after`. Later scenes move with it. */
  gaps: z.record(recordId, z.object({ after: recordId, days: z.number().int() })).default({}),
  /** The AI's name of a period to yours. */
  periodNames: z.record(z.string(), z.string().min(1)).default({}),
  /** Oldest first, by your names. */
  periodOrder: z.array(z.string()).default([]),
});
export type AuthorTimeline = z.infer<typeof authorTimelineSchema>;

export const threadSchema = z.object({
  id: recordId,
  title: name,
  setup: z.string().optional(),
  openedSceneId: recordId,
  status: z.enum(threadStatuses),
  closedSceneId: recordId.optional(),
  payoff: z.string().optional(),
});

export const factSchema = z.object({
  id: recordId,
  fact: name,
  /** Where the reader learns it; absent when the reader is never told. */
  readerSceneId: recordId.optional(),
  knows: z.array(z.object({
    characterId: recordId,
    /** Absent when the character knew before the book begins. */
    sceneId: recordId.optional(),
    how: z.string().optional(),
  })),
});

export const objectSchema = z.object({
  id: recordId,
  name,
  description: z.string().optional(),
  events: z.array(z.object({
    sceneId: recordId,
    holderId: recordId.optional(),
    state: z.string().optional(),
  })),
});

export type Thread = z.infer<typeof threadSchema>;
export type Fact = z.infer<typeof factSchema>;
export type StoryObject = z.infer<typeof objectSchema>;

export const storyListNames = ["threads", "facts", "objects"] as const;
