import "server-only";
import path from "node:path";
import { queueWrite, writeJsonFile, WriteConflict } from "./atomic-json";
import { categoriesHash } from "./categories-hash";
import { folderInventory, projectFileInfo, projectFileTexts, projectPath, type FileInfo } from "./chapter-inventory";
import { isWithin, sourceRoots } from "./chapter-source";
import { textHash, wordCount } from "./chapter-text";
import { localManuscriptId, rememberedFileHashes, rememberFileHashes, rememberManuscript, rememberProjectSource } from "./local-manuscripts";
import { parseLayers, projectRevision, readProjectFiles } from "./project-files";
import { chapterState, matchRenames, parseChapterName, sortChapterFiles, type ChapterRow } from "./schema/chapters";
import { emptyAuthor, layerPaths, type Analysis, type Setup } from "./schema/layers";
import { chapterFiles, sameValue } from "./schema/merge";
import { buildSetupLists, SetupError, type SetupInput } from "./schema/setup-input";
import { projectFolderName } from "./projects";
import { files as storage } from "./storage";

export { SetupError };

export { projectFolderName };
const changed = "The project files changed. Reload the page and try again.";

async function existingDirectory(selected: string, message: string) {
  try {
    if (!path.isAbsolute(selected)) throw new Error("Expected an absolute path.");
    const resolved = await storage().realPath(selected);
    if ((await storage().stat(resolved))?.kind !== "folder") throw new Error("Expected a directory.");
    return resolved;
  } catch {
    throw new SetupError(message);
  }
}

async function chapterFolderInventory(masterDirectory: string, selected: string) {
  const folder = await existingDirectory(selected, "Choose an existing chapter folder, given as a full path.");
  try {
    return { folder, files: await folderInventory(masterDirectory, folder) };
  } catch {
    throw new SetupError("The chapter folder could not be read.");
  }
}

/** Where a new project would go, and what is in its chapter folder. Writes nothing. */
export async function inspectNewProject(parent: string, chapters: string) {
  const location = await existingDirectory(parent, "Choose an existing folder to save the project in, given as a full path.");
  const projectFolder = path.join(location, projectFolderName);
  if (await storage().exists(projectFolder)) {
    throw new SetupError(`${projectFolder} already exists. Choose another folder, or open that project with Browse for JSON.`);
  }
  return { projectFolder, ...await chapterFolderInventory(projectFolder, chapters) };
}

export async function createProject(parent: string, chapters: string, input: SetupInput) {
  const { projectFolder, folder, files } = await inspectNewProject(parent, chapters);
  const master = path.join(projectFolder, "manuscript.json");
  const lists = buildSetupLists(input, { allowedFiles: new Set(files.map(({ file }) => file)) });
  const setup = { schemaVersion: 2, title: input.title, chapterFolder: projectPath(projectFolder, folder) || ".", ...lists };
  const author = { ...emptyAuthor(), watchWords: input.watchWords };
  const analysis = { schemaVersion: 2, title: input.title, chapters: [], scenes: [], characters: [], analysis: { chapters: {} } };
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  let created = false;
  try {
    if (!await storage().makeFolder(projectFolder)) throw new Error(`${projectFolder} already exists.`);
    created = true;
    const paths = layerPaths(master);
    for (const { file, contents } of [
      { file: master, contents: json(analysis) },
      { file: paths.setup, contents: json(setup) },
      { file: paths.author, contents: json(author) },
    ]) {
      await storage().write(file, contents, { expected: "absent", mode: 0o600 });
    }
    await rememberManuscript(master);
    await rememberProjectSource(master, folder);
    await rememberFileHashes(master, Object.fromEntries(files.flatMap(({ file, hash }) => hash ? [[file, hash]] : [])));
  } catch (error) {
    if (created) await storage().remove(projectFolder, { recursive: true }).catch(() => undefined);
    throw error;
  }
  return { title: input.title, folder: projectFolder, filename: localManuscriptId(master) };
}

export async function readProject(masterPath: string) {
  const files = await readProjectFiles(masterPath);
  const raw = JSON.parse(files.master);
  return { files, raw, ...parseLayers(files, raw), revision: projectRevision(files, true) };
}

/** The setup file's chapter folder, listed only if the app's registry allows reading it. */
async function registeredFolder(masterPath: string, chapterFolder: string) {
  const { masterDirectory, roots, message } = await sourceRoots(masterPath);
  const folder = path.resolve(masterDirectory, chapterFolder);
  const resolved = await storage().realPath(folder).catch(() => undefined);
  if (!resolved || !roots.some((root) => isWithin(root, resolved))) {
    return { masterDirectory, folder, files: [] as FileInfo[],
      message: message ?? "The chapter folder is missing, or the app has not been allowed to read it. Choose it again below." };
  }
  return { masterDirectory, folder, files: await folderInventory(masterDirectory, folder) };
}

/** Where each listed chapter stands against the analysis. `texts` holds its files' current contents. */
export function chapterStates(setup: Setup, analysis: Analysis, texts: Map<string, string | undefined>) {
  const records = analysis.analysis?.chapters ?? {};
  const analysed = new Set(analysis.chapters.map(({ id }) => id));
  return setup.chapters.map(({ id, title, files }) => {
    const markdowns = files.map((file) => texts.get(file));
    const readable = files.length > 0 && markdowns.every((markdown) => markdown !== undefined);
    const hash = readable ? textHash(markdowns as string[]) : undefined;
    return {
      id, title, hash,
      words: readable ? (markdowns as string[]).reduce((total, markdown) => total + wordCount(markdown), 0) : undefined,
      state: chapterState({ files, hash, recorded: records[id]?.textHash, analysed: analysed.has(id) }),
    };
  });
}

/** Everything the settings screen shows for an existing project. */
export async function loadProjectSettings(masterPath: string) {
  const { setup, analysis, author, revision } = await readProject(masterPath);
  const inventory = await registeredFolder(masterPath, setup.chapterFolder);
  const listed = new Set(setup.chapters.flatMap(({ files }) => files));
  const removedIds = new Set(setup.removedChapters.map(({ id }) => id));
  const removedFiles = new Set(setup.removedChapters.flatMap(({ files }) => files));
  const excluded = new Set(setup.excluded);
  const records = analysis.analysis?.chapters ?? {};

  // Chapters the analysis has but the list does not are shown as the rest of the app shows them.
  const rows: ChapterRow[] = setup.chapters.map(({ id, title, files }) => ({ key: id, id, title, files, included: true }));
  // Removed chapters have no row; their files count as placed.
  const placed = new Set([...listed, ...removedFiles]);
  for (const chapter of analysis.chapters) {
    if (removedIds.has(chapter.id)) continue;
    const files = chapterFiles(chapter);
    if (rows.some(({ id }) => id === chapter.id) || files.some((file) => placed.has(file))) continue;
    for (const file of files) placed.add(file);
    const included = !files.length || !files.every((file) => excluded.has(file));
    rows.push({ key: chapter.id, id: chapter.id, title: chapter.title, files, included });
  }
  const inFolder = new Set(inventory.files.map(({ file }) => file));
  const rest = [...new Set([...inFolder, ...excluded])].filter((file) => !placed.has(file));
  const newFiles = rest.filter((file) => inFolder.has(file) && !excluded.has(file));
  for (const file of sortChapterFiles(rest)) {
    rows.push({ key: file, title: parseChapterName(file).title, files: [file], included: false });
  }

  const texts = await projectFileTexts(masterPath, [...listed]);
  const chapters = chapterStates(setup, analysis, texts);

  const seen = await rememberedFileHashes(masterPath);
  const current = Object.fromEntries([...texts].flatMap(([file, markdown]) => markdown === undefined ? [] : [[file, textHash([markdown])]]));
  const missing = setup.chapters.flatMap(({ id, title, files }) => files.filter((file) => texts.get(file) === undefined)
    // A one-file chapter's analysed hash is its file's hash.
    .map((file) => ({ file, chapterId: id, chapterTitle: title,
      hash: seen[file] ?? (files.length === 1 ? records[id]?.textHash : undefined) })));
  const renames = matchRenames(missing, inventory.files.filter(({ file }) => !listed.has(file) && !removedFiles.has(file)));
  const scenes: Record<string, number> = {};
  for (const { chapterId } of analysis.scenes) scenes[chapterId] = (scenes[chapterId] ?? 0) + 1;
  const removed = setup.removedChapters.map((chapter) => ({ ...chapter, scenes: scenes[chapter.id] ?? 0 }));

  // Remember what listed files held, keeping the last known text of files that are now missing.
  const remembered = Object.fromEntries([...listed].flatMap((file) => {
    const hash = current[file] ?? seen[file];
    return hash ? [[file, hash]] : [];
  }));
  if (!sameValue(remembered, seen)) await rememberFileHashes(masterPath, remembered).catch(() => undefined);

  const elsewhere = await projectFileInfo(masterPath, [...placed, ...rest].filter((file) => !inFolder.has(file)));
  const { voiceReferenceChapterIds, ...guidance } = setup.guidance;
  return {
    revision,
    title: setup.title,
    projectFolder: path.dirname(masterPath),
    chapterFolder: inventory.folder,
    folderMessage: inventory.message,
    rows,
    files: [...inventory.files, ...elsewhere],
    newFiles,
    categories: setup.categories,
    guidance: { ...guidance, voiceReferenceKeys: voiceReferenceChapterIds },
    watchWords: author.watchWords,
    analysisStarted: analysis.chapters.length > 0,
    chapters,
    renames,
    scenes,
    removed,
  };
}

export type ProjectSettings = Awaited<ReturnType<typeof loadProjectSettings>>;

/** Lists a newly chosen chapter folder for an existing project. Writes nothing. */
export async function inspectChapterFolder(masterPath: string, selected: string) {
  return chapterFolderInventory(path.dirname(await storage().realPath(masterPath)), selected);
}

function conflictAsSetupError(error: unknown): never {
  if (error instanceof WriteConflict) throw new SetupError(changed);
  throw error;
}

async function openForWrite(masterPath: string, revision: string) {
  const project = await readProject(masterPath);
  if (project.revision !== revision) throw new SetupError(changed);
  const mode = (await storage().stat(masterPath))?.mode;
  return { ...project, mode };
}

/**
 * Saves the setup file, and watch words in the author file. `selectedFolder` is set only when the
 * author chose another chapter folder, which then becomes the folder the app may read.
 */
export function saveProjectSettings(masterPath: string, revision: string, input: SetupInput, selectedFolder?: string) {
  return queueWrite(async () => {
    const project = await openForWrite(masterPath, revision);
    const { files, setup, analysis, author } = project;
    const removedIds = new Set(setup.removedChapters.map(({ id }) => id));
    const removedFiles = new Set(setup.removedChapters.flatMap(({ files }) => files));
    const masterDirectory = path.dirname(await storage().realPath(masterPath));
    const chosen = selectedFolder ? await chapterFolderInventory(masterDirectory, selectedFolder) : undefined;
    const inventory = chosen ?? await registeredFolder(masterPath, setup.chapterFolder);
    const allowedFiles = new Set([
      ...inventory.files.map(({ file }) => file),
      ...setup.chapters.flatMap((chapter) => chapter.files),
      ...setup.excluded,
      ...analysis.chapters.flatMap(chapterFiles),
      ...removedFiles,
    ]);
    // A removed chapter is not on the form. Restoring is a separate action, so a row that names one is refused.
    if (input.chapters.some(({ id }) => id && removedIds.has(id))) {
      throw new SetupError("A removed chapter cannot be saved from this form. Restore it first.");
    }
    const lists = buildSetupLists(input, { allowedFiles, knownIds: [...analysis.chapters.map(({ id }) => id), ...removedIds] });
    const claimed = new Set(lists.chapters.flatMap(({ files }) => files));
    lists.excluded = [...new Set([...lists.excluded, ...removedFiles])].filter((file) => !claimed.has(file));

    // Start from the files' own JSON so fields the app does not know survive.
    const nextSetup = {
      ...JSON.parse(files.setup!),
      title: input.title,
      chapterFolder: chosen ? projectPath(masterDirectory, chosen.folder) || "." : setup.chapterFolder,
      ...lists,
    };
    try {
      await writeJsonFile(files.paths.setup, nextSetup, { expected: files.setup });
      if (!sameValue(author.watchWords, input.watchWords)) {
        const nextAuthor = files.author === null ? emptyAuthor() : JSON.parse(files.author);
        await writeJsonFile(files.paths.author, { ...nextAuthor, watchWords: input.watchWords },
          { expected: files.author, mode: project.mode });
      }
    } catch (error) {
      conflictAsSetupError(error);
    }
    if (chosen) {
      await rememberProjectSource(masterPath, chosen.folder);
    }
  });
}

/**
 * Points chapters at their renamed files. Every pair must be one the app finds itself right now, and no
 * file may be used twice. The chapters keep their IDs, so scenes, findings and edits stay with them.
 */
export function applyRenames(masterPath: string, revision: string, renames: { from: string; to: string }[]) {
  return queueWrite(async () => {
    const { files } = await openForWrite(masterPath, revision);
    const settings = await loadProjectSettings(masterPath);
    const froms = new Set(renames.map(({ from }) => from));
    const tos = new Set(renames.map(({ to }) => to));
    if (!renames.length || froms.size !== renames.length || tos.size !== renames.length ||
      !renames.every(({ from, to }) => settings.renames.some((found) => found.from === from && found.to === to))) {
      throw new SetupError(changed);
    }
    const moved = new Map(renames.map(({ from, to }) => [from, to]));
    const setup = JSON.parse(files.setup!);
    for (const chapter of setup.chapters) {
      chapter.files = chapter.files.map((file: string) => moved.get(file) ?? file);
    }
    if (setup.excluded) setup.excluded = setup.excluded.filter((file: string) => !tos.has(file));
    await writeJsonFile(files.paths.setup, setup, { expected: files.setup }).catch(conflictAsSetupError);

    const seen = await rememberedFileHashes(masterPath);
    const next = { ...seen };
    for (const [from, to] of moved) {
      if (seen[from] !== undefined) next[to] = seen[from];
      delete next[from];
    }
    await rememberFileHashes(masterPath, next).catch(() => undefined);
  });
}

/** Moves a chapter out of the list. Its setup entry is kept to restore it; its analysis stays on disk. */
export function removeChapter(masterPath: string, revision: string, chapterId: string) {
  return queueWrite(async () => {
    const { files, setup: parsed } = await openForWrite(masterPath, revision);
    const chapter = parsed.chapters.find(({ id }) => id === chapterId);
    if (!chapter) throw new SetupError(changed);
    if (parsed.chapters.length === 1) throw new SetupError("A project needs at least one chapter.");
    const setup = JSON.parse(files.setup!);
    setup.chapters = setup.chapters.filter(({ id }: { id: string }) => id !== chapterId);
    setup.removedChapters = [...parsed.removedChapters, chapter];
    setup.excluded = [...new Set([...parsed.excluded, ...chapter.files])];
    if (setup.guidance?.voiceReferenceChapterIds) {
      setup.guidance.voiceReferenceChapterIds = setup.guidance.voiceReferenceChapterIds.filter((id: string) => id !== chapterId);
    }
    await writeJsonFile(files.paths.setup, setup, { expected: files.setup }).catch(conflictAsSetupError);
  });
}

/** Puts a removed chapter back at the end of the list, without files another chapter now uses. */
export function restoreChapter(masterPath: string, revision: string, chapterId: string) {
  return queueWrite(async () => {
    const { files, setup: parsed } = await openForWrite(masterPath, revision);
    const chapter = parsed.removedChapters.find(({ id }) => id === chapterId);
    if (!chapter) throw new SetupError(changed);
    const used = new Set(parsed.chapters.flatMap(({ files }) => files));
    const restored = { ...chapter, files: chapter.files.filter((file) => !used.has(file)) };
    const setup = JSON.parse(files.setup!);
    setup.chapters = [...setup.chapters, restored];
    setup.removedChapters = parsed.removedChapters.filter(({ id }) => id !== chapterId);
    setup.excluded = parsed.excluded.filter((file) => !restored.files.includes(file));
    await writeJsonFile(files.paths.setup, setup, { expected: files.setup }).catch(conflictAsSetupError);
  });
}

/** Records the current text of these chapters as the text the analysis covers. */
export function markAnalyzed(masterPath: string, revision: string, chapters: { id: string; hash: string }[]) {
  return queueWrite(async () => {
    const { files, raw, setup } = await openForWrite(masterPath, revision);
    // From here on, a change to the categories asks for an update.
    const categories = raw.analysis?.categoriesHash ?? categoriesHash(setup.categories);
    const records = { ...raw.analysis?.chapters };
    for (const { id, hash } of chapters) {
      const chapter = setup.chapters.find((entry) => entry.id === id);
      const texts = chapter && [...(await projectFileTexts(masterPath, chapter.files)).values()];
      if (!texts?.length || texts.some((text) => text === undefined) || textHash(texts as string[]) !== hash) {
        throw new SetupError("A chapter's text changed since this page loaded. Reload and check it again.");
      }
      records[id] = { ...records[id], textHash: hash, analyzedAt: new Date().toISOString() };
    }
    await writeJsonFile(masterPath, { ...raw, analysis: { ...raw.analysis, chapters: records, categoriesHash: categories } },
      { expected: files.master })
      .catch(conflictAsSetupError);
  });
}
