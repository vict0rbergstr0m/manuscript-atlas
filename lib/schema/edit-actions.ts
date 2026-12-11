import { z } from "zod";

/** What the editing UI can ask for. Keys are "kind:id", or "place:<place page id>". */
const key = z.string().min(3).max(300).regex(/^[a-z]+:[A-Za-z0-9_+-]+$/);
const values = z.record(z.string().min(1).max(200), z.unknown());
export const addableKinds = ["character", "location", "glossary", "plot", "thread", "fact", "object"] as const;

export const editActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set"), key, values }),
  z.object({ type: z.literal("revert"), key, field: z.string().min(1).max(200) }),
  z.object({ type: z.literal("keep"), key, field: z.string().min(1).max(200) }),
  z.object({ type: z.literal("add"), kind: z.enum(addableKinds), values }),
  z.object({ type: z.literal("remove"), key }),
  z.object({ type: z.literal("restore"), key }),
  z.object({ type: z.literal("merge"), key, into: key }),
  z.object({ type: z.literal("unmerge"), key }),
  /** Replaces a record you protected with the AI's own. */
  z.object({ type: z.literal("useAi"), key }),
  z.object({ type: z.literal("reassign"), key, to: key }),
  z.object({ type: z.literal("discard"), key }),
  /** Makes the scene's day Day 1 and renumbers the rest; null goes back to the AI's numbering. */
  z.object({ type: z.literal("dayOne"), sceneId: z.string().min(1).max(300).nullable() }),
  /** Days between the scene before and this one, moving it and all later days; null undoes your gap. */
  z.object({ type: z.literal("gap"), sceneId: z.string().min(1).max(300), days: z.number().int().min(0).max(100000).nullable() }),
  z.object({ type: z.literal("renamePeriod"), from: z.string().min(1).max(300), to: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal("movePeriod"), name: z.string().min(1).max(300), earlier: z.boolean() }),
]);
export type EditAction = z.infer<typeof editActionSchema>;
