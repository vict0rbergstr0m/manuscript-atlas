"use server";

import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { chooseLocalPath, chooseManuscriptFile } from "../lib/local-manuscripts";
import { initializeProject, type ProjectSetup } from "../lib/initialize-project";
import { activeManuscript, loadManuscript, manuscriptCookie, openSelectedManuscript } from "../lib/manuscript";
import { vaultDataDirectory } from "../lib/vault";
import { NoteConflict, saveNote } from "../lib/notes";
import { noteStatuses, type NoteFormState, type NoteStatus, type NoteTarget } from "../lib/note-types";

export async function openManuscript(_previous: string, form: FormData): Promise<string> {
  const filename = form.get("filename");
  if (typeof filename !== "string" || !filename) return "Choose a manuscript JSON file.";

  const manuscript = await loadManuscript(filename);
  if ("error" in manuscript) return manuscript.error;

  return selectManuscript(manuscript.filename);
}

export async function browseManuscript(): Promise<string> {
  let selectedPath;
  try {
    selectedPath = await chooseManuscriptFile(vaultDataDirectory() ?? homedir());
  } catch {
    return "Could not open the file explorer. Start the app from a Linux desktop session with Zenity installed.";
  }
  if (!selectedPath) return "";

  const manuscript = await openSelectedManuscript(selectedPath);
  if ("error" in manuscript) return manuscript.error;
  return selectManuscript(manuscript.filename);
}

export async function createManuscriptProject(_previous: ProjectSetup, form: FormData): Promise<ProjectSetup> {
  const name = form.get("title");
  const title = typeof name === "string" ? name.trim() : "";
  if (!title || /\p{Cc}/u.test(title) || title.length > 160) {
    return { message: "Enter a project title of up to 160 characters." };
  }

  let source: string | null;
  let parent: string | null;
  let chapters: string | undefined;
  try {
    source = await chooseLocalPath(homedir(), "source");
    if (!source) return {};
    if (form.get("chooseChapters") === "on") {
      const selected = await chooseLocalPath(path.dirname(source), "chapters");
      if (!selected) return {};
      chapters = selected;
    }
    parent = await chooseLocalPath(vaultDataDirectory() ?? homedir(), "parent");
    if (!parent) return {};
  } catch {
    return { message: "Could not open the file explorer. Start the app from a Linux desktop session with Zenity installed." };
  }
  return initializeProject(title, source, parent, chapters);
}

async function selectManuscript(filename: string): Promise<never> {
  (await cookies()).set(manuscriptCookie, filename, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  revalidatePath("/", "layout");
  redirect("/", RedirectType.replace);
}

export async function submitNote(
  filename: string,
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

  const manuscript = await activeManuscript();
  if ("error" in manuscript || manuscript.filename !== filename) {
    return { ...state, error: true, conflict: true, message: "The active manuscript changed or is unavailable. Copy your draft before reloading." };
  }
  const { chapters, characters, scenes } = manuscript.data;
  const targets = { chapter: chapters, scene: scenes, character: characters };
  if (!Object.hasOwn(targets, targetType) || !targets[targetType].some((entry) => entry.id === targetId)) {
    return { ...state, error: true, message: "This page is no longer available." };
  }
  if (!title || !body || title.length > 120 || body.length > 8000 || !validStatus) {
    return { ...state, error: true, message: "Enter a title of 1–120 characters, a note of 1–8,000 characters, and a valid status." };
  }

  let saved;
  try {
    saved = await saveNote(manuscript.notes, targetType, targetId, state.fields, noteId ? { id: noteId, revision } : undefined);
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
