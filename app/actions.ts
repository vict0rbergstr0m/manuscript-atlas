"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { chooseLocalPath } from "../lib/local-manuscripts";
import { hostAllowed } from "../lib/local-host";
import { loadUpgradePreview, upgradeProject, UpgradeError } from "../lib/upgrade-project";
import { activeManuscript, loadManuscript, manuscriptCookie, openSelectedManuscript } from "../lib/manuscript";
import { remoteStorage } from "../lib/storage";
import { signedIn } from "../lib/require-session";
import { NoteConflict, saveNote } from "../lib/notes";
import { noteStatuses, type NoteFormState, type NoteStatus, type NoteTarget } from "../lib/note-types";

export async function openManuscript(_previous: string, form: FormData): Promise<string> {
  if (!await signedIn()) return "Sign in again.";
  const filename = form.get("filename");
  if (typeof filename !== "string" || !filename) return "Choose a manuscript JSON file.";

  const manuscript = await loadManuscript(filename);
  if ("error" in manuscript) return manuscript.error;

  return selectManuscript(manuscript.filename, form.get("next") === "/updates" ? "/updates" : "/");
}

/** Opens a project from the list of those found in the bucket. */
export async function openProject(_previous: string, form: FormData): Promise<string> {
  if (!await signedIn()) return "Sign in again.";
  const project = form.get("path");
  if (!remoteStorage()) return "Open projects with Browse for JSON.";
  if (typeof project !== "string" || !project) return "Choose a project.";
  const manuscript = await openSelectedManuscript(project);
  if ("error" in manuscript) return manuscript.error;
  return selectManuscript(manuscript.filename);
}

export async function browseManuscript(): Promise<string> {
  if (!await signedIn()) return "Sign in again.";
  let selectedPath;
  try {
    selectedPath = await chooseLocalPath("json");
  } catch {
    return "Could not open the file explorer. Start the app from a Linux desktop session with Zenity installed.";
  }
  if (!selectedPath) return "";

  const manuscript = await openSelectedManuscript(selectedPath);
  if ("error" in manuscript) return manuscript.error;
  return selectManuscript(manuscript.filename);
}

export async function upgradeManuscript(_previous: string, form: FormData): Promise<string> {
  if (!await signedIn()) return "Sign in again.";
  const manuscript = await activeManuscript();
  if ("error" in manuscript || manuscript.filename !== form.get("filename") || !manuscript.sourcePath || manuscript.layers) {
    return "The active manuscript changed or is already upgraded. Reload the page.";
  }
  const picks: Record<string, string> = {};
  for (const [key, value] of form) {
    if (key.startsWith("pick:") && typeof value === "string" && value) picks[key.slice(5)] = value;
  }
  const folder = String(form.get("folder") ?? "");
  if (!folder || form.get("allow") !== "on") return "Confirm the chapter folder before upgrading.";
  try {
    if (!await hostAllowed()) return "Open the atlas at 127.0.0.1 on this computer to upgrade projects.";
    await upgradeProject(manuscript.sourcePath, String(form.get("revision")),
      { picks, protect: form.get("protect") === "on", folder });
  } catch (error) {
    if (error instanceof UpgradeError) return error.message;
    console.error("Could not upgrade the project", error);
    return "The project could not be upgraded. Check that the project folder is writable.";
  }
  revalidatePath("/", "layout");
  redirect("/", RedirectType.replace);
}

/** The upgrade preview for a chapter folder the author typed or picked. Writes nothing. */
export async function previewUpgradeFolder(filename: string, folder: string) {
  try {
    if (!await signedIn()) return { error: "Sign in again." };
    if (!await hostAllowed()) return { error: "Open the atlas at 127.0.0.1 on this computer to upgrade projects." };
    const manuscript = await activeManuscript();
    if ("error" in manuscript || manuscript.filename !== filename || !manuscript.sourcePath || manuscript.layers) {
      return { error: "The active manuscript changed or is already upgraded. Reload the page." };
    }
    return { plan: await loadUpgradePreview(manuscript.sourcePath, String(folder)) };
  } catch (error) {
    if (error instanceof UpgradeError) return { error: error.message };
    console.error("Could not preview the chapter folder", error);
    return { error: "That folder could not be read." };
  }
}

async function selectManuscript(filename: string, destination = "/"): Promise<never> {
  (await cookies()).set(manuscriptCookie, filename, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  revalidatePath("/", "layout");
  redirect(destination, RedirectType.replace);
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
  if (!await signedIn()) return { ...state, error: true, message: "Sign in again. Your draft is still in the form." };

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
