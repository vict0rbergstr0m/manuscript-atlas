import "server-only";
import path from "node:path";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import demoManuscript from "../examples/lantern-archive.json";
import demoNotes from "../examples/lantern-archive.notes.json";
import { localManuscriptId, localManuscriptPrefix, rememberedManuscript, rememberedManuscriptIds, rememberManuscript } from "./local-manuscripts";
import type { NoteStore } from "./notes";
import { isLayered, LayerError, parseLayers, projectRevision, readProjectFiles, type ProjectFiles } from "./project-files";
import { layerSuffixes, type Category } from "./schema/layers";
import type { AuthorTimeline } from "./schema/story";
import { scenesInChapter, validateManuscript, type Manuscript } from "./schema/manuscript";
import { merge, splitTitles, type MergeResult } from "./schema/merge";
import { discoverProjects } from "./projects";
import { files as storage, remoteStorage } from "./storage";
import { fileRevision, isMissingFile, stateDirectory } from "./vault";

export const manuscriptCookie = "atlas-manuscript";
export const bundledDemo = { value: "bundled-demo", label: "Bundled demo" };

export { scenesInChapter, type Manuscript };
type ManuscriptResult = {
  data: Manuscript;
  filename: string;
  label: string;
  notes: NoteStore;
  sourcePath?: string;
  revision?: string;
  /** Set for layered (version 2) projects. */
  layers?: Omit<MergeResult, "data"> & { categories: Category[]; timeline: AuthorTimeline };
} | { error: string };

type Loaded = Extract<ManuscriptResult, { data: Manuscript }>;

/**
 * Parsed projects kept for the life of the process, so a request that finds the files unchanged skips JSON parsing, validation
 * and merging. An entry is only used when the hash of the raw files matches; only successful results are kept, a few at most,
 * least recently used out first. Callers get the shared object, so they must copy before changing anything: outside production
 * it is deep-frozen so a mutation throws instead of leaking into the next request.
 */
const memoLimit = 8;
const memo = new Map<string, { hash: string; result: Loaded }>();

function freezeDeep<T>(value: T): T {
  if (process.env.NODE_ENV === "production" || typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeDeep(child);
  return value;
}

function remember(key: string, hash: string, result: ManuscriptResult) {
  if (!("data" in result)) return result;
  memo.set(key, { hash, result: freezeDeep(result) });
  while (memo.size > memoLimit) memo.delete(memo.keys().next().value!);
  return result;
}

function recall(key: string, hash: string) {
  const entry = memo.get(key);
  if (entry?.hash !== hash) return undefined;
  memo.delete(key);
  memo.set(key, entry);
  return entry.result;
}

/** Forget every memoized project (for tests). */
export function clearManuscriptMemo() {
  memo.clear();
}

const reopen = () => remoteStorage() ? "That project is not in the list any more. Choose one below." : "Browse for the manuscript again to reopen it.";

function isMasterFilename(filename: string) {
  const lower = filename.toLowerCase();
  return !filename.startsWith(".") && !/[\\/]/.test(filename) && lower.endsWith(".json") &&
    ![".notes.json", ".findings.json", ...layerSuffixes].some((suffix) => lower.endsWith(suffix));
}

export async function listSavedProjects() {
  const saved = await Promise.all((await rememberedManuscriptIds()).map(loadManuscript));
  return saved.flatMap((entry) => "data" in entry
    ? [{ id: entry.filename, title: entry.data.title }]
    : []).sort((a, b) => a.title.localeCompare(b.title));
}

export async function loadManuscript(filename: string): Promise<ManuscriptResult> {
  if (filename === bundledDemo.value) {
    // The notes path follows the state directory, so only the parsed book is shared.
    const notes = { path: path.join(stateDirectory(), "lantern-archive.notes.json"), starterNotes: demoNotes };
    const shared = recall(filename, "demo") ?? remember(filename, "demo", parseManuscript(demoManuscript, filename, bundledDemo.label, notes));
    return "data" in shared ? { ...shared, notes } : shared;
  }

  if (filename.startsWith(localManuscriptPrefix)) {
    const filePath = await rememberedManuscript(filename);
    return filePath ? readManuscriptFile(filePath, filename) : { error: reopen() };
  }

  return { error: reopen() };
}

export async function openSelectedManuscript(selectedPath: string): Promise<ManuscriptResult> {
  if (!path.isAbsolute(selectedPath) || !isMasterFilename(path.basename(selectedPath))) {
    return { error: "Choose a master JSON file. Revision notes are opened with the master." };
  }

  let filePath: string;
  try {
    filePath = await storage().realPath(selectedPath);
  } catch {
    return { error: "The selected file could not be found or opened." };
  }

  const identifier = localManuscriptId(filePath);
  const manuscript = await readManuscriptFile(filePath, identifier);
  if ("data" in manuscript && await rememberedManuscript(identifier) !== filePath) {
    try {
      await rememberManuscript(filePath);
    } catch {
      return { error: "The app could not remember this selection. Check that the app directory is writable." };
    }
  }
  return manuscript;
}

async function readManuscriptFile(filePath: string, identifier: string): Promise<ManuscriptResult> {
  const label = path.basename(filePath);
  if (!isMasterFilename(label)) return { error: "Choose a master JSON file." };
  let files: ProjectFiles;
  try {
    files = await readProjectFiles(filePath);
  } catch (error) {
    return { error: isMissingFile(error) ? remoteStorage() ? `The project "${label}" was not found. It may have been moved or deleted. Choose a project below.`
      : `"${label}" was not found. Browse to reopen it if it moved.`
      : `"${label}" or its setup or author file could not be read.` };
  }

  const key = `${identifier}\0${filePath}`;
  const hash = fileRevision(JSON.stringify([files.master, files.setup, files.author]));
  const known = recall(key, hash);
  if (known) return known;
  return remember(key, hash, parseFiles(files, filePath, identifier, label));
}

function parseFiles(files: ProjectFiles, filePath: string, identifier: string, label: string): ManuscriptResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(files.master);
  } catch {
    return { error: `"${label}" contains invalid JSON.` };
  }
  const notes = { path: filePath.slice(0, -5) + ".notes.json" };
  const layered = isLayered(files, parsed);
  const revision = projectRevision(files, layered);
  if (!layered) return parseManuscript(parsed, identifier, label, notes, filePath, revision);

  try {
    const { setup, analysis, author } = parseLayers(files, parsed);
    const { data, ...layers } = merge(setup, analysis, author);
    return { data, layers: { ...layers, categories: setup.categories, timeline: author.timeline }, filename: identifier, label, notes, sourcePath: filePath, revision };
  } catch (error) {
    if (!(error instanceof LayerError)) throw error;
    const name = path.basename(error.layer === "master" ? filePath : files.paths[error.layer]);
    if (error.detail === "missing") return { error: `"${label}" is missing its setup file "${name}". Restore it to open the project.` };
    if (error.detail === "json") return { error: `"${name}" contains invalid JSON.` };
    return { error: `"${name}" has invalid data${error.location ? ` at ${error.location}` : ""}.` };
  }
}

function parseManuscript(parsed: unknown, filename: string, label: string, notes: NoteStore, sourcePath?: string, revision?: string): ManuscriptResult {
  const result = validateManuscript(parsed);
  if (result.issues) {
    const [{ path: location, message }] = result.issues;
    if (location === undefined) return { error: message };
    return { error: location ? `"${label}" has invalid manuscript data at ${location}.`
      : `"${label}" has invalid manuscript data.` };
  }

  return {
    data: splitTitles(result.data),
    filename,
    label,
    notes,
    sourcePath,
    revision,
  };
}

/** The selected manuscript. With nothing selected on a server, the one project in the bucket, if there is exactly one; otherwise the demo. */
export async function selectedManuscript(selected: string | undefined) {
  if (selected === undefined && remoteStorage()) {
    try {
      const projects = await discoverProjects();
      if (projects.length === 1) return openSelectedManuscript(projects[0].path);
    } catch (error) {
      console.error("Could not look for projects", error);
    }
  }
  return loadManuscript(selected ?? bundledDemo.value);
}

export const activeManuscript = cache(async () => selectedManuscript((await cookies()).get(manuscriptCookie)?.value));

export async function requireManuscript() {
  const manuscript = await activeManuscript();
  if ("error" in manuscript) redirect("/manuscripts");
  return manuscript;
}

export function sceneLocation({ chapters, scenes }: Manuscript, sceneId: string) {
  const scene = scenes.find((entry) => entry.id === sceneId);
  if (!scene) return null;

  const chapterNumber = chapters.findIndex((entry) => entry.id === scene.chapterId) + 1;
  const sceneNumber = scenesInChapter(scenes, scene.chapterId).findIndex((entry) => entry.id === sceneId) + 1;
  return `Ch. ${chapterNumber}, Sc. ${sceneNumber}`;
}
