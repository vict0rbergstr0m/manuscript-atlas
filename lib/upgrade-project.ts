import "server-only";
import { mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { queueWrite, writeJsonFile, WriteConflict } from "./atomic-json";
import { categoriesHash } from "./categories-hash";
import { listChapterFiles, projectPath } from "./chapter-inventory";
import { isWithin, sourceRoots } from "./chapter-source";
import { rememberedProjectSource, rememberProjectSource } from "./local-manuscripts";
import { projectRevision, readProjectFiles, type ProjectFiles } from "./project-files";
import { validateManuscript, type Manuscript } from "./schema/manuscript";
import { chapterFiles } from "./schema/merge";
import { buildUpgrade, previewUpgrade, type UpgradeChoices, type UpgradeFolder } from "./schema/upgrade";

export class UpgradeError extends Error {}

function readMaster(files: ProjectFiles): { raw: Manuscript; data: Manuscript } {
  if (files.setup !== null || files.author !== null) {
    throw new UpgradeError("This project already has a setup or author file, so it cannot be upgraded again.");
  }
  let raw;
  try {
    raw = JSON.parse(files.master);
  } catch {
    throw new UpgradeError("The master JSON is not valid JSON.");
  }
  const result = validateManuscript(raw);
  if (result.issues || raw.schemaVersion !== undefined) throw new UpgradeError("Only a valid version 1 master can be upgraded.");
  return { raw, data: result.data };
}

type ChapterFolder = UpgradeFolder & {
  /** The folder in full, with links followed: what confirming it lets the app read. */
  folderPath: string;
  /** Set when the app may not list the folder, so the author has to confirm one. */
  message?: string;
  /** Chapter files the master names that the app could not read after upgrading. */
  outside: string[];
};

async function existingFolder(selected: string) {
  const resolved = path.isAbsolute(selected) ? await realpath(selected).catch(() => undefined) : undefined;
  return resolved && (await stat(resolved)).isDirectory() ? resolved : undefined;
}

/**
 * The folder the author confirmed, or else the folder most chapter files are in. A folder named only by
 * the master is listed only when the app may already read it. Writes nothing.
 */
async function chapterFolder(masterPath: string, master: Manuscript, confirmed?: string): Promise<ChapterFolder> {
  const { masterDirectory, roots, message } = await sourceRoots(masterPath);
  const counts = new Map<string, number>();
  const named = master.chapters.flatMap(chapterFiles);
  for (const file of named) {
    const folder = path.resolve(masterDirectory, path.dirname(file));
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const conventional = path.resolve(masterDirectory, "..", "Chapters");
  let folder = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
    ?? await rememberedProjectSource(path.join(masterDirectory, path.basename(masterPath)))
    ?? ((await stat(conventional).catch(() => undefined))?.isDirectory() ? conventional : masterDirectory);

  let resolved = await existingFolder(folder);
  if (confirmed !== undefined) {
    const chosen = await existingFolder(confirmed);
    if (!chosen) throw new UpgradeError("Choose an existing chapter folder, given as a full path.");
    // Paths keep the folder as the master names it, even when it is reached through a link.
    if (chosen !== resolved) folder = resolved = chosen;
  }
  const allowed = confirmed !== undefined ? [masterDirectory, resolved!] : roots;
  const readable = async (target: string) => {
    const real = await realpath(target).catch(() => undefined);
    return real !== undefined && allowed.some((root) => isWithin(root, real));
  };
  const outside = [];
  for (const file of named) if (!await readable(path.resolve(masterDirectory, file))) outside.push(file);

  const result = { chapterFolder: projectPath(masterDirectory, folder) || ".", folderPath: resolved ?? folder, outside };
  if (!resolved || !await readable(folder)) {
    return { ...result, files: [], message: message ?? (resolved
      ? "The app has not been allowed to read this folder. Check the path, then choose Use this folder."
      : "This folder was not found. Choose the folder that holds your chapter files.") };
  }
  return { ...result, files: await listChapterFiles(masterDirectory, folder) };
}

/** `confirmed` is a chapter folder the author typed or picked. */
export async function loadUpgradePreview(masterPath: string, confirmed?: string) {
  const files = await readProjectFiles(masterPath);
  const { data } = readMaster(files);
  const folder = await chapterFolder(masterPath, data, confirmed);
  return {
    ...previewUpgrade(data, folder),
    revision: projectRevision(files, false),
    folderPath: folder.folderPath,
    folderMessage: folder.message,
    outside: folder.outside,
  };
}

/**
 * Backs up the master, then writes the author and setup files and the new master. `folder` is the chapter
 * folder the author confirmed; it is recorded in the app's registry as a folder the app may read.
 */
export function upgradeProject(masterPath: string, revision: string, choices: UpgradeChoices & { folder?: string }):
  Promise<{ backup: string }> {
  return queueWrite(async () => {
    const files = await readProjectFiles(masterPath);
    const { raw, data } = readMaster(files);
    if (projectRevision(files, false) !== revision) {
      throw new UpgradeError("The master JSON changed since the preview. Reload the page and check it again.");
    }
    const folder = await chapterFolder(masterPath, data, choices.folder);
    if (folder.message) throw new UpgradeError("Confirm the chapter folder first. The app may not read it yet.");
    let upgraded;
    try {
      upgraded = buildUpgrade(raw, folder, choices);
    } catch (error) {
      throw new UpgradeError(error instanceof Error ? error.message : "The upgrade could not be prepared.");
    }

    const directory = path.dirname(masterPath);
    const mode = (await stat(masterPath)).mode & 0o777;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const history = path.join(directory, "history", `${stamp}-upgrade`);
    await mkdir(history, { recursive: true, mode: 0o700 });
    const backup = path.join(history, path.basename(masterPath));
    await writeFile(backup, files.master, { flag: "wx", mode });

    // Before the files change: if this fails, nothing has been upgraded.
    if (choices.folder !== undefined) {
      await rememberProjectSource(path.join(await realpath(directory), path.basename(masterPath)), folder.folderPath);
    }
    const created: string[] = [];
    try {
      await writeJsonFile(files.paths.author, upgraded.author, { expected: null, mode });
      created.push(files.paths.author);
      await writeJsonFile(files.paths.setup, upgraded.setup, { expected: null, mode });
      created.push(files.paths.setup);
      const analysis = { ...upgraded.analysis,
        analysis: { ...upgraded.analysis.analysis, categoriesHash: categoriesHash(upgraded.setup.categories) } };
      await writeJsonFile(masterPath, analysis, { expected: files.master });
    } catch (error) {
      await Promise.allSettled(created.map((file) => rm(file, { force: true })));
      if (error instanceof WriteConflict) throw new UpgradeError("A project file changed while upgrading. Nothing was upgraded.");
      throw error;
    }
    return { backup };
  });
}
