import "server-only";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { readChapterSource } from "./chapter-source";
import { textHash, wordCount } from "./chapter-text";
import { chapterFiles } from "./schema/merge";
import type { Manuscript } from "./schema/manuscript";
import { readRegularFile } from "./vault";

/** A file path as stored in project files: relative to the master's folder, with forward slashes. */
export function projectPath(masterDirectory: string, target: string) {
  return path.relative(masterDirectory, target).split(path.sep).join("/");
}

const generated = ["Agent guide.md", "Initial.md", "Update.md"];

/** Markdown files directly in the folder. Subfolders such as Archive are not searched. */
export async function listChapterFiles(masterDirectory: string, folder: string) {
  const own = path.resolve(folder) === path.resolve(masterDirectory) ? generated : [];
  const entries = await readdir(folder, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && /\.md$/i.test(entry.name) &&
      !/[\\\p{Cc}]/u.test(entry.name) && !own.includes(entry.name))
    .map((entry) => projectPath(masterDirectory, path.join(folder, entry.name)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export type FileInfo = { file: string; words?: number; hash?: string };

function info(file: string, markdown: string | undefined): FileInfo {
  return markdown === undefined ? { file } : { file, words: wordCount(markdown), hash: textHash([markdown]) };
}

/** Lists and measures a folder the author chose, before it is registered as a chapter source. */
export async function folderInventory(masterDirectory: string, folder: string) {
  const files = await listChapterFiles(masterDirectory, folder);
  return Promise.all(files.map(async (file) =>
    info(file, await readRegularFile(path.resolve(masterDirectory, file)).catch(() => undefined))));
}

/** Reads files the project already names, within the folders registered for it. */
export async function projectFileTexts(masterPath: string, files: string[]) {
  const entries = await Promise.all(files.map(async (file) =>
    [file, (await readChapterSource(masterPath, file)).markdown] as const));
  return new Map(entries);
}

export async function projectFileInfo(masterPath: string, files: string[]) {
  return [...await projectFileTexts(masterPath, files)].map(([file, markdown]) => info(file, markdown));
}

/** Replaces each chapter's word count with one counted from its files, when all of them can be read. */
export async function withWordCounts(data: Manuscript, masterPath: string): Promise<Manuscript> {
  const chapters = await Promise.all(data.chapters.map(async (chapter) => {
    const texts = [...(await projectFileTexts(masterPath, chapterFiles(chapter))).values()];
    if (!texts.length || texts.some((text) => text === undefined)) return chapter;
    return { ...chapter, wordCount: texts.reduce((total, text) => total + wordCount(text!), 0) };
  }));
  return { ...data, chapters };
}
