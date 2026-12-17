"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { hostAllowed } from "../../lib/local-host";
import { chooseLocalPath } from "../../lib/local-manuscripts";
import { signedIn } from "../../lib/require-session";
import { activeManuscript } from "../../lib/manuscript";
import {
  applyRenames, createProject, inspectChapterFolder, inspectNewProject, markAnalyzed, removeChapter, restoreChapter,
  saveProjectSettings, SetupError,
} from "../../lib/project-setup";
import { setupInputSchema } from "../../lib/schema/setup-input";

async function attempt<T>(task: () => Promise<T>): Promise<T | { error: string }> {
  try {
    if (!await signedIn()) throw new SetupError("Sign in again.");
    if (!await hostAllowed()) throw new SetupError("Open the atlas at 127.0.0.1 on this computer to set up projects.");
    return await task();
  } catch (error) {
    if (error instanceof SetupError) return { error: error.message };
    console.error("Project setup failed", error);
    return { error: "That did not work. Check that the folders are readable and writable." };
  }
}

/** The open project, if it is still the one the page was showing. */
async function openProject(filename: string) {
  const manuscript = await activeManuscript();
  if ("error" in manuscript || manuscript.filename !== filename || !manuscript.sourcePath || !manuscript.layers) {
    throw new SetupError("The active manuscript changed. Reload the page.");
  }
  return manuscript.sourcePath;
}

function readInput(input: unknown) {
  const result = setupInputSchema.safeParse(input);
  if (!result.success) {
    throw new SetupError("Check the title (up to 160 characters), category names (up to 80), and the length of your guidance and watch words.");
  }
  return result.data;
}

export async function browseFolder(kind: "parent" | "chapters"): Promise<{ path: string | null } | { error: string }> {
  return attempt(async () => {
    try {
      return { path: await chooseLocalPath(kind) };
    } catch {
      throw new SetupError("Could not open the file explorer. Type the full folder path instead.");
    }
  });
}

export async function listNewChapters(parent: string, chapters: string) {
  return attempt(() => inspectNewProject(String(parent), String(chapters)));
}

export async function listProjectFolder(filename: string, folder: string) {
  return attempt(async () => inspectChapterFolder(await openProject(filename), String(folder)));
}

export async function createNewProject(parent: string, chapters: string, input: unknown) {
  return attempt(async () => ({ project: await createProject(String(parent), String(chapters), readInput(input)) }));
}

export async function saveSettings(filename: string, revision: string, input: unknown, folder?: string) {
  const result = await attempt(async () => {
    await saveProjectSettings(await openProject(filename), revision, readInput(input), folder ? String(folder) : undefined);
    return {};
  });
  if ("error" in result) return result;
  revalidatePath("/", "layout");
  redirect("/setup?settings=1&saved=1", RedirectType.replace);
}

export async function markChaptersAnalyzed(_previous: string, form: FormData): Promise<string> {
  const result = await attempt(async () => {
    const chapters = form.getAll("chapter").map((value) => {
      const [id, hash] = String(value).split(":");
      return { id, hash };
    });
    await markAnalyzed(await openProject(String(form.get("filename"))), String(form.get("revision")), chapters);
    return {};
  });
  if ("error" in result) return result.error;
  revalidatePath("/", "layout");
  return "";
}

/** Applies every `rename` field, each a JSON `{"from":...,"to":...}`. */
export async function applyRenamedFiles(_previous: string, form: FormData): Promise<string> {
  const result = await attempt(async () => {
    const renames = form.getAll("rename").map((value) => {
      try {
        const { from, to } = JSON.parse(String(value));
        if (typeof from !== "string" || typeof to !== "string") throw new Error("Bad pair.");
        return { from, to };
      } catch {
        throw new SetupError("That rename could not be read. Reload the page and try again.");
      }
    });
    await applyRenames(await openProject(String(form.get("filename"))), String(form.get("revision")), renames);
    return {};
  });
  if ("error" in result) return result.error;
  revalidatePath("/", "layout");
  return "";
}

async function chapterAction(form: FormData, task: (masterPath: string, revision: string, chapterId: string) => Promise<void>) {
  const result = await attempt(async () => {
    await task(await openProject(String(form.get("filename"))), String(form.get("revision")), String(form.get("chapterId")));
    return {};
  });
  if ("error" in result) return result.error;
  revalidatePath("/", "layout");
  return "";
}

export async function removeChapterAction(_previous: string, form: FormData): Promise<string> {
  return chapterAction(form, removeChapter);
}

export async function restoreChapterAction(_previous: string, form: FormData): Promise<string> {
  return chapterAction(form, restoreChapter);
}
