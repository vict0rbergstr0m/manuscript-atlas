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
};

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
