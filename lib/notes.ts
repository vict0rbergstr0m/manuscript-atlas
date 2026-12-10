import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Note, NoteFields, NoteTarget } from "./note-types";

const notesPath = path.join(process.cwd(), "data", "notes.json");
let writeQueue: Promise<unknown> = Promise.resolve();

async function readNotes(): Promise<Note[]> {
  return JSON.parse(await readFile(notesPath, "utf8"));
}

export async function notesFor(targetType: NoteTarget, targetId: string) {
  const notes = await readNotes();
  return notes.filter((note) => note.targetType === targetType && note.targetId === targetId);
}

export async function unresolvedNoteCounts() {
  const counts = { chapter: new Map<string, number>(), scene: new Map<string, number>() };
  for (const note of await readNotes()) {
    if (note.status === "resolved" || note.targetType === "character") continue;
    const targets = counts[note.targetType];
    targets.set(note.targetId, (targets.get(note.targetId) ?? 0) + 1);
  }
  return counts;
}

export class NoteConflict extends Error {}

export function saveNote(
  targetType: NoteTarget,
  targetId: string,
  fields: NoteFields,
  existing?: { id: string; revision: string },
): Promise<Note> {
  const save = writeQueue.then(async () => {
    const notes = await readNotes();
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

    const tempPath = path.join(path.dirname(notesPath), `.${randomUUID()}.tmp`);
    try {
      await writeFile(tempPath, `${JSON.stringify(notes, null, 2)}\n`, { flag: "wx" });
      await rename(tempPath, notesPath);
    } finally {
      await rm(tempPath, { force: true });
    }
    return note;
  });

  writeQueue = save.catch(() => undefined);
  return save;
}
