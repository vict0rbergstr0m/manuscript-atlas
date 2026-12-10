"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { chapters, characters, scenes } from "../lib/manuscript";
import { NoteConflict, saveNote } from "../lib/notes";
import { noteStatuses, type NoteFormState, type NoteStatus, type NoteTarget } from "../lib/note-types";

const targets = { chapter: chapters, scene: scenes, character: characters };

export async function submitNote(
  targetType: NoteTarget,
  targetId: string,
  noteId: string | null,
  _previous: NoteFormState,
  form: FormData,
): Promise<NoteFormState> {
  const title = String(form.get("title") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  const statusValue = String(form.get("status"));
  const validStatus = Object.hasOwn(noteStatuses, statusValue);
  const status = validStatus ? statusValue as NoteStatus : "open";
  const revision = String(form.get("revision") ?? "");
  const state = { attempt: randomUUID(), fields: { title, body, status }, revision };

  if (!Object.hasOwn(targets, targetType) || !targets[targetType].some((entry) => entry.id === targetId)) {
    return { ...state, error: true, message: "This page is no longer available." };
  }
  if (!title || !body || title.length > 120 || body.length > 8000 || !validStatus) {
    return { ...state, error: true, message: "Enter a title of 1–120 characters, a note of 1–8,000 characters, and a valid status." };
  }

  let saved;
  try {
    saved = await saveNote(targetType, targetId, state.fields, noteId ? { id: noteId, revision } : undefined);
  } catch (error) {
    if (error instanceof NoteConflict) {
      return { ...state, error: true, conflict: true, message: error.message };
    }
    console.error("Could not save note", error);
    return { ...state, error: true, message: "The note could not be saved. Your draft is still in the form." };
  }

  const section = targetType === "character" ? "characters" : targetType === "chapter" ? "chapters" : "scenes";
  revalidatePath(`/${section}/${targetId}`);
  if (targetType !== "character") revalidatePath("/");
  return {
    ...state,
    fields: noteId ? state.fields : { title: "", body: "", status: "open" },
    revision: noteId ? saved.revision : "",
    message: noteId ? "Changes saved." : "Note added.",
  };
}
