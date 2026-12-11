import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { queueWrite, readOptionalFile, writeJsonFile, WriteConflict } from "./atomic-json";
import type { Note, NoteFields, NoteTarget } from "./note-types";
import { notesSchema } from "./schema/notes";


export type NoteStore = { path: string; starterNotes?: unknown };

async function readNotes(store: NoteStore): Promise<{ source: string | null; notes: Note[] }> {
  const source = await readOptionalFile(store.path);
  return { source, notes: notesSchema.parse(source === null ? store.starterNotes ?? [] : JSON.parse(source)) };
}

export async function manuscriptNotes(store: NoteStore): Promise<{ notes: Note[]; error?: string }> {
  try {
    return { notes: (await readNotes(store)).notes };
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
  return queueWrite(async () => {
    const { source, notes } = await readNotes(store);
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

    if (store.starterNotes !== undefined) await mkdir(path.dirname(store.path), { recursive: true });
    try {
      await writeJsonFile(store.path, notes, { expected: source });
    } catch (error) {
      if (error instanceof WriteConflict) {
        throw new NoteConflict("The notes file changed while saving. Copy your draft before reloading.");
      }
      throw error;
    }
    return note;
  });
}
