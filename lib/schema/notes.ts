import { z } from "zod";
import { noteStatuses, type NoteStatus } from "../note-types";

export const notesSchema = z.array(z.object({
  id: z.string().min(1),
  targetType: z.enum(["chapter", "scene", "character"]),
  targetId: z.string().min(1),
  title: z.string(),
  body: z.string(),
  status: z.custom<NoteStatus>((value) => typeof value === "string" && Object.hasOwn(noteStatuses, value)),
  revision: z.string().min(1),
}));
