import "server-only";
import path from "node:path";
import demoProse from "../examples/lantern-archive.prose.json";
import { rememberedProjectSource } from "./local-manuscripts";
import { bundledDemo } from "./manuscript";
import { files, remoteStorage } from "./storage";
import { isMissingFile, readRegularFile } from "./vault";

/** The folders chapter files may be read from for this master. */
export async function sourceRoots(masterPath: string) {
  const masterDirectory = await files().realPath(path.dirname(masterPath));
  const approved = await rememberedProjectSource(path.join(masterDirectory, path.basename(masterPath)));
  // In a bucket the whole book folder is the boundary, so projects made on the laptop need no approval.
  const roots = remoteStorage() ? ["/"] : [masterDirectory];
  if (approved && await files().realPath(approved).catch(() => undefined) === approved) roots.push(approved);
  return { masterDirectory, roots, message: undefined };
}

export function isWithin(directory: string, file: string) {
  const relative = path.relative(directory, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function readChapterSource(masterPath: string | undefined, sourcePath: string | undefined) {
  if (!sourcePath) return { message: "Add a chapter source path to read the full text here." };
  if (!masterPath) return { message: "Open the master JSON to read its chapter files." };
  if (path.isAbsolute(sourcePath) || /[\\\p{Cc}]/u.test(sourcePath) || path.extname(sourcePath).toLowerCase() !== ".md") {
    return { message: "The chapter source must be a relative path to a Markdown file." };
  }

  const outside = { message: "The chapter source is outside the configured manuscript source folder." };
  try {
    const { masterDirectory, roots, message } = await sourceRoots(masterPath);
    if (message) return { message };
    const candidate = path.resolve(masterDirectory, sourcePath);
    // Where the file really is decides, so an allowed folder reached through a link still works.
    const file = await files().realPath(candidate).catch((error) => {
      if (roots.some((root) => isWithin(root, candidate))) throw error;
    });
    if (!file || !roots.some((root) => isWithin(root, file)) || path.extname(file).toLowerCase() !== ".md") return outside;
    return { markdown: await readRegularFile(file) };
  } catch (error) {
    return { message: isMissingFile(error) ? "The chapter source file was not found. Check the chapter's file in Project settings or the master JSON."
      : "The chapter source could not be read. Check the file and source folder permissions." };
  }
}

export async function readManuscriptChapter(filename: string, masterPath: string | undefined, chapter: {
  id: string;
  sourcePath?: string;
  sourcePaths?: string[];
}) {
  if (filename === bundledDemo.value) {
    const markdown = Object.hasOwn(demoProse, chapter.id) ? demoProse[chapter.id as keyof typeof demoProse] : undefined;
    return [markdown ? { markdown, label: undefined, message: undefined }
      : { markdown: undefined, label: undefined, message: "No prose is included for this demo chapter." }];
  }
  const paths = [...new Set(chapter.sourcePaths ?? [chapter.sourcePath])];
  return Promise.all(paths.map(async (source) => ({
    ...await readChapterSource(masterPath, source),
    label: paths.length > 1 && source ? path.basename(source) : undefined,
  })));
}
