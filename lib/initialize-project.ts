import "server-only";
import { lstat, mkdir, open, realpath, rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { localManuscriptId, rememberManuscript, rememberProjectSource, rememberPromptSource } from "./local-manuscripts";
import { projectPromptFiles } from "./project-prompts";
import { readRegularFile } from "./vault";

export type ProjectSetup = { message?: string; project?: { title: string; folder: string; chapters: string; filename: string; prompt: string } };

export async function initializeProject(title: string, selectedSource: string, selectedParent: string, selectedChapters?: string): Promise<ProjectSetup> {
  let source: string;
  let parent: string;
  let chapters: string;
  try {
    source = await realpath(selectedSource);
    if (path.extname(source).toLowerCase() !== ".md") throw new Error("Expected Markdown.");
    await readRegularFile(source);
  } catch {
    return { message: "Choose a readable Markdown manuscript." };
  }
  try {
    parent = await realpath(selectedParent);
    if (!(await stat(parent)).isDirectory()) throw new Error("Expected a directory.");
  } catch {
    return { message: "Choose an existing parent folder." };
  }
  try {
    if (selectedChapters) {
      chapters = await realpath(selectedChapters);
      if (!(await stat(chapters)).isDirectory()) throw new Error("Expected a directory.");
    } else {
      const sourceFolder = path.dirname(source);
      const conventional = path.join(sourceFolder, "Chapters");
      const info = await lstat(conventional).catch(() => undefined);
      chapters = info?.isDirectory() ? conventional : sourceFolder;
    }
  } catch {
    return { message: "Choose an existing chapter files folder." };
  }

  const folder = path.join(parent, "Manuscript Atlas");
  const master = path.join(folder, "manuscript.json");
  const written: string[] = [];
  let created = false;
  try {
    const { initial, files: prompts } = await projectPromptFiles(source, chapters, master);
    const files = [
      { file: master, contents: `${JSON.stringify({ title, chapters: [], scenes: [], characters: [] }, null, 2)}\n` },
      ...prompts,
    ];
    await mkdir(folder, { mode: 0o700 });
    created = true;
    for (const { file, contents } of files) {
      const handle = await open(file, "wx", 0o600);
      written.push(file);
      try {
        await handle.writeFile(contents, "utf8");
      } finally {
        await handle.close();
      }
    }
    await rememberManuscript(master);
    await rememberProjectSource(master, chapters);
    await rememberPromptSource(master, source);
    return { project: { title, folder, chapters, filename: localManuscriptId(master), prompt: initial } };
  } catch (error) {
    if (!created && (error as NodeJS.ErrnoException).code === "EEXIST") {
      return { message: `A folder or file already exists at ${folder}. Choose another parent folder, or use Browse for JSON to open the existing project.` };
    }
    if (created) {
      await Promise.allSettled(written.map((file) => rm(file, { force: true })));
      await rmdir(folder).catch(() => undefined);
    }
    console.error("Could not initialize manuscript", error);
    return { message: "The project could not be created. Check that the parent folder and Atlas app directory are writable." };
  }
}
