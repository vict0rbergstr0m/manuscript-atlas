import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { runIdPattern } from "./schema/run";

export type LocalTarget = { root?: string; master?: string };

/**
 * The book folder on this computer, and the project's master, from an argument, `ATLAS_LOCAL_ROOT`, or the ignored
 * `.local/agent-target.json` (`root`, or `master` whose folder sits in the book folder).
 */
export async function localTarget(appDirectory: string, env: Record<string, string | undefined>, root?: string): Promise<LocalTarget> {
  let file: { root?: unknown; master?: unknown } = {};
  try {
    file = JSON.parse(await readFile(path.join(appDirectory, ".local", "agent-target.json"), "utf8")) ?? {};
  } catch {}
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
  const master = text(file.master);
  return { root: root ?? text(env.ATLAS_LOCAL_ROOT) ?? text(file.root) ?? (master && path.dirname(path.dirname(master))), master };
}

const isFolder = (folder: string) => stat(folder).then((info) => info.isDirectory(), () => false);

/**
 * The run folder on this computer, found after the sync. `target` is a full path, a run ID, or the run's path in the book folder
 * (`Manuscript Atlas/runs/<id>`, as the prompt gives it). Returns the places looked at when it is not there.
 */
export async function findLocalRun(target: string, { root, master }: LocalTarget, cwd: string) {
  const candidates = path.isAbsolute(target) ? [target]
    : runIdPattern.test(target) ? [
      ...(master ? [path.join(path.dirname(master), "runs", target)] : []),
      ...(root ? [path.join(root, "Manuscript Atlas", "runs", target)] : []),
    ]
    : [...(root ? [path.join(root, target)] : []), path.resolve(cwd, target)];
  for (const candidate of candidates) {
    if (await isFolder(candidate) && await stat(path.join(candidate, "request.json")).then(() => true, () => false)) return { folder: candidate };
  }
  return { tried: candidates };
}
