import "server-only";
import { mkdir, open, realpath, rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { queueWrite, writeJsonFile, WriteConflict } from "./atomic-json";
import { categoriesHash } from "./categories-hash";
import { folderInventory, projectFileInfo, projectFileTexts, projectPath, type FileInfo } from "./chapter-inventory";
import { isWithin, sourceRoots } from "./chapter-source";
import { textHash, wordCount } from "./chapter-text";
import { localManuscriptId, rememberedFileHashes, rememberFileHashes, rememberManuscript, rememberProjectSource } from "./local-manuscripts";
import { parseLayers, projectRevision, readProjectFiles } from "./project-files";
import { chapterState, findRenames, parseChapterName, sortChapterFiles, type ChapterRow } from "./schema/chapters";
import { emptyAuthor, layerPaths, type Analysis, type Setup } from "./schema/layers";
import { chapterFiles, sameValue } from "./schema/merge";
import { buildSetupLists, SetupError, type SetupInput } from "./schema/setup-input";

export { SetupError };

export const projectFolderName = "Manuscript Atlas";
const changed = "The project files changed. Reload the page and try again.";

async function existingDirectory(selected: string, message: string) {
  try {
    if (!path.isAbsolute(selected)) throw new Error("Expected an absolute path.");
    const resolved = await realpath(selected);
    if (!(await stat(resolved)).isDirectory()) throw new Error("Expected a directory.");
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
  if (await stat(projectFolder).catch(() => undefined)) {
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
  const written: string[] = [];
  let created = false;
  try {
    await mkdir(projectFolder, { mode: 0o700 });
    created = true;
    const paths = layerPaths(master);
    for (const { file, contents } of [
      { file: master, contents: json(analysis) },
      { file: paths.setup, contents: json(setup) },
      { file: paths.author, contents: json(author) },
    ]) {
      const handle = await open(file, "wx", 0o600);
      written.push(file);
      try {
        await handle.writeFile(contents, "utf8");
      } finally {
        await handle.close();
      }
    }
    await rememberManuscript(master);
    await rememberProjectSource(master, folder);
    await rememberFileHashes(master, Object.fromEntries(files.flatMap(({ file, hash }) => hash ? [[file, hash]] : [])));
  } catch (error) {
    if (created) {
      await Promise.allSettled(written.map((file) => rm(file, { force: true })));
      await rmdir(projectFolder).catch(() => undefined);
    }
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
  const resolved = await realpath(folder).catch(() => undefined);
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
  const excluded = new Set(setup.excluded);
  const records = analysis.analysis?.chapters ?? {};

  // Chapters the analysis has but the list does not are shown as the rest of the app shows them.
  const rows: ChapterRow[] = setup.chapters.map(({ id, title, files }) => ({ key: id, id, title, files, included: true }));
  const placed = new Set(listed);
  for (const chapter of analysis.chapters) {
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
  const missing = setup.chapters.flatMap(({ id, files }) => files.filter((file) => texts.get(file) === undefined)
    // A one-file chapter's analysed hash is its file's hash.
    .map((file) => ({ file, hash: seen[file] ?? (files.length === 1 ? records[id]?.textHash : undefined) })));
  const renames = findRenames(missing, inventory.files.filter(({ file }) => !listed.has(file)));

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
  };
}

export type ProjectSettings = Awaited<ReturnType<typeof loadProjectSettings>>;

/** Lists a newly chosen chapter folder for an existing project. Writes nothing. */
export async function inspectChapterFolder(masterPath: string, selected: string) {
  return chapterFolderInventory(path.dirname(await realpath(masterPath)), selected);
}

function conflictAsSetupError(error: unknown): never {
  if (error instanceof WriteConflict) throw new SetupError(changed);
  throw error;
}

async function openForWrite(masterPath: string, revision: string) {
  const project = await readProject(masterPath);
  if (project.revision !== revision) throw new SetupError(changed);
  const mode = (await stat(masterPath)).mode & 0o777;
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
    const masterDirectory = path.dirname(await realpath(masterPath));
    const chosen = selectedFolder ? await chapterFolderInventory(masterDirectory, selectedFolder) : undefined;
    const inventory = chosen ?? await registeredFolder(masterPath, setup.chapterFolder);
    const allowedFiles = new Set([
      ...inventory.files.map(({ file }) => file),
      ...setup.chapters.flatMap((chapter) => chapter.files),
      ...setup.excluded,
      ...analysis.chapters.flatMap(chapterFiles),
    ]);
    const lists = buildSetupLists(input, { allowedFiles, knownIds: analysis.chapters.map(({ id }) => id) });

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

/** Points a chapter at a renamed file. Only a rename the app detected is accepted. */
export function acceptRename(masterPath: string, revision: string, from: string, to: string) {
  return queueWrite(async () => {
    const settings = await loadProjectSettings(masterPath);
    const { files } = await openForWrite(masterPath, revision);
    if (!settings.renames.some((rename) => rename.from === from && rename.candidates.includes(to))) {
      throw new SetupError(changed);
    }
    const setup = JSON.parse(files.setup!);
    for (const chapter of setup.chapters) {
      chapter.files = chapter.files.map((file: string) => file === from ? to : file);
    }
    if (setup.excluded) setup.excluded = setup.excluded.filter((file: string) => file !== to);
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
