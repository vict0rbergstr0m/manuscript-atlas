import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { noteStatuses, type Note, type NoteFields, type NoteStatus, type NoteTarget } from "./note-types";
import { isMissingFile, readRegularFile } from "./vault";

const notesSchema = z.array(z.object({
  id: z.string().min(1),
  targetType: z.enum(["chapter", "scene", "character"]),
  targetId: z.string().min(1),
  title: z.string(),
  body: z.string(),
  status: z.custom<NoteStatus>((value) => typeof value === "string" && Object.hasOwn(noteStatuses, value)),
  revision: z.string().min(1),
}));
export type NoteStore = { path: string; starterNotes?: unknown };

let writeQueue: Promise<unknown> = Promise.resolve();

async function readNotes(store: NoteStore): Promise<Note[]> {
  try {
    return notesSchema.parse(JSON.parse(await readRegularFile(store.path)));
  } catch (error) {
    if (isMissingFile(error)) return notesSchema.parse(store.starterNotes ?? []);
    throw error;
  }
}

export async function manuscriptNotes(store: NoteStore): Promise<{ notes: Note[]; error?: string }> {
  try {
    return { notes: await readNotes(store) };
  } catch {
    return { notes: [], error: "The revision notes file could not be read. Check the notes JSON." };
  }
}

export function unresolvedNoteCounts(notes: Note[]) {
  const counts = { chapter: new Map<string, number>(), scene: new Map<string, number>() };
  for (const note of notes) {
    if (note.status === "resolved" || note.targetType === "character") continue;
    const targets = counts[note.targetType];
    targets.set(note.targetId, (targets.get(note.targetId) ?? 0) + 1);
  }
  return counts;
}

export class NoteConflict extends Error {}

export function saveNote(
  store: NoteStore,
  targetType: NoteTarget,
  targetId: string,
  fields: NoteFields,
  existing?: { id: string; revision: string },
): Promise<Note> {
  const save = writeQueue.then(async () => {
    const notes = await readNotes(store);
    const index = existing
      ? notes.findIndex((note) => note.id === existing.id &&
          note.targetId === targetId && note.targetType === targetType)
      : -1;
    if (existing && notes[index]?.revision !== existing.revision) {
      throw new NoteConflict("This note changed since you opened it. Copy your draft before reloading.");
    }

    const note: Note = {
      id: existing?.id ?? randomUUID(),
      targetType,
      targetId,
      ...fields,
      revision: randomUUID(),
    };

    if (index < 0) notes.push(note);
    else notes[index] = note;

    const directory = path.dirname(store.path);
    if (store.starterNotes !== undefined) await mkdir(directory, { recursive: true });
    const tempPath = path.join(directory, `.${randomUUID()}.tmp`);
    try {
      await writeFile(tempPath, `${JSON.stringify(notes, null, 2)}\n`, { flag: "wx" });
      await rename(tempPath, store.path);
    } finally {
      await rm(tempPath, { force: true });
    }
    return note;
  });

  writeQueue = save.catch(() => undefined);
  return save;
}
