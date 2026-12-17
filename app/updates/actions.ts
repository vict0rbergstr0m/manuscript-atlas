"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hostAllowed } from "../../lib/local-host";
import { activeManuscript } from "../../lib/manuscript";
import { signedIn } from "../../lib/require-session";
import { applyProseRun, prepareProseRun, type ProseRunInput } from "../../lib/prose-runs";
import { applyRun, cancelRun, findRun, reopenRun, prepareRun, preparePlacesRun, restoreBackup, RunError } from "../../lib/runs";
import { isProseKind } from "../../lib/schema/findings";

/** Runs a change on the project the page was showing, and returns the message to show if it fails. */
async function attempt<T>(form: FormData, task: (masterPath: string) => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    if (!await signedIn()) throw new RunError("Sign in again.");
    if (!await hostAllowed()) throw new RunError("Open the atlas at 127.0.0.1 on this computer to run updates.");
    const manuscript = await activeManuscript();
    if ("error" in manuscript || manuscript.filename !== form.get("filename") || !manuscript.sourcePath || !manuscript.layers) {
      throw new RunError("The active manuscript changed. Reload the page.");
    }
    return { value: await task(manuscript.sourcePath) };
  } catch (error) {
    if (error instanceof RunError) return { error: error.message };
    console.error("An update action failed", error);
    return { error: "That did not work. Check that the project folder is readable and writable." };
  }
}

export async function prepare(_previous: string, form: FormData): Promise<string> {
  const kind = form.get("kind") === "initial" ? "initial" : "update";
  const result = await attempt(form, (master) => prepareRun(master, kind, new Date(), { backfill: form.get("backfill") === "on" }));
  if ("error" in result) return result.error;
  revalidatePath("/updates");
  redirect(`/updates/runs/${result.value}`);
}

export async function preparePlaces(_previous: string, form: FormData): Promise<string> {
  const result = await attempt(form, (master) => preparePlacesRun(master));
  if ("error" in result) return result.error;
  revalidatePath("/updates");
  redirect(`/updates/runs/${result.value}`);
}

export async function prepareProse(_previous: string, form: FormData): Promise<string> {
  const kind = String(form.get("kind"));
  if (!isProseKind(kind)) return "Choose what to ask for.";
  const chapterIds = form.getAll("chapter").map(String);
  const input: ProseRunInput = kind === "coach" ? { kind, chapterIds, passage: String(form.get("passage") ?? "") }
    : kind === "voice" || kind === "continuity" ? { kind, chapterIds }
    : kind === "plot-logic" ? { kind, chapterIds, note: String(form.get("note") ?? "") }
    : { kind, chapterIds, types: form.getAll("type").map(String), skipJudged: form.get("skipJudged") === "on" };
  const result = await attempt(form, (master) => prepareProseRun(master, input));
  if ("error" in result) return result.error;
  revalidatePath("/updates");
  redirect(`/updates/runs/${result.value}`);
}

export async function apply(_previous: string, form: FormData): Promise<string> {
  const id = String(form.get("run"));
  const useAi = new Set<string>();
  for (const [name, value] of form) {
    if (name.startsWith("conflict:") && value === "ai") useAi.add(name.slice("conflict:".length));
  }
  // A places run lists each merge and removal with a box ticked to apply it; the ones left unticked are declined.
  const ticked = new Set(form.getAll("decision-apply").map(String));
  const declined = new Set(form.getAll("decision-listed").map(String).filter((key) => !ticked.has(key)).map((key) => key.slice(key.indexOf(":") + 1)));
  const options = { revision: String(form.get("revision")), ownEdits: form.get("ownEdits") === "on" };
  const result = await attempt<unknown>(form, async (master) => isProseKind((await findRun(master, id)).request.kind)
    ? applyProseRun(master, id, options) : applyRun(master, id, { ...options, useAi, declined }));
  if ("error" in result) return result.error;
  revalidatePath("/", "layout");
  return "";
}

export async function restore(_previous: string, form: FormData): Promise<string> {
  const result = await attempt(form, (master) => restoreBackup(master, String(form.get("backup")), String(form.get("revision"))));
  if ("error" in result) return result.error;
  revalidatePath("/", "layout");
  return "";
}

/** Sets a run aside, or takes it back, without touching its files. */
export async function setRunCancelled(_previous: string, form: FormData): Promise<string> {
  const id = String(form.get("run"));
  const result = await attempt(form, (master) => form.get("cancel") === "on" ? cancelRun(master, id) : reopenRun(master, id));
  if ("error" in result) return result.error;
  revalidatePath("/updates");
  revalidatePath(`/updates/runs/${id}`);
  return "";
}
