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
]);
export type EditAction = z.infer<typeof editActionSchema>;
