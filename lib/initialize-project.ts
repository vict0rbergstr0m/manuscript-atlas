import "server-only";
import { lstat, mkdir, open, realpath, rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { localManuscriptId, rememberManuscript, rememberProjectSource } from "./local-manuscripts";
import { readRegularFile } from "./vault";

export type ProjectSetup = { message?: string; project?: { folder: string; chapters: string; filename: string; prompt: string } };

function handoff(guide: string, phase: "Initial" | "Update", paths: { source: string; chapters: string; master: string; guidePath: string }) {
  const prompt = guide.match(new RegExp(`^\\*\\*${phase}\\*\\*\\s*\\n> (.+)$`, "m"))?.[1];
  if (!prompt) throw new Error(`The agent guide is missing its ${phase} prompt.`);
  return [
    prompt,
    "",
    `Manuscript source: ${JSON.stringify(paths.source)}`,
    `Chapter files folder: ${JSON.stringify(paths.chapters)}`,
    `Master JSON: ${JSON.stringify(paths.master)}`,
    `Agent guide: ${JSON.stringify(paths.guidePath)}`,
  ].join("\n");
}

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
  const guidePath = path.join(folder, "Agent guide.md");
  const written: string[] = [];
  let created = false;
  try {
    const guide = await readRegularFile(path.join(process.cwd(), "docs", "manuscript-agent-guide.md"));
    const paths = { source, chapters, master, guidePath };
    const prompt = handoff(guide, "Initial", paths);
    const update = handoff(guide, "Update", paths);
    const portableGuide = guide.replace(/\[([^\]]+)\]\(\.\.\/[^)]+\)/g, "$1");
    const files = [
      [master, JSON.stringify({ title, chapters: [], scenes: [], characters: [] }, null, 2)],
      [path.join(folder, "Initial.md"), prompt],
      [path.join(folder, "Update.md"), update],
      [guidePath, portableGuide.trimEnd()],
    ];
    await mkdir(folder, { mode: 0o700 });
    created = true;
    for (const [file, contents] of files) {
      const handle = await open(file, "wx", 0o600);
      written.push(file);
      try {
        await handle.writeFile(`${contents}\n`, "utf8");
      } finally {
        await handle.close();
      }
    }
    await rememberManuscript(master);
    await rememberProjectSource(master, chapters);
    return { project: { folder, chapters, filename: localManuscriptId(master), prompt: `${prompt}\n` } };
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
