import "server-only";
import { realpath } from "node:fs/promises";
import path from "node:path";
import demoProse from "../examples/lantern-archive.prose.json";
import { rememberedProjectSource } from "./local-manuscripts";
import { bundledDemo } from "./manuscript";
import { isMissingFile, readRegularFile } from "./vault";

function isWithin(directory: string, file: string) {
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
    const masterDirectory = await realpath(path.dirname(masterPath));
    const approved = await rememberedProjectSource(path.join(masterDirectory, path.basename(masterPath)));
    const configuredRoot = process.env.ATLAS_SOURCE_DIR;
    let sourceRoot = masterDirectory;
    if (configuredRoot && !approved) {
      if (!path.isAbsolute(configuredRoot)) return { message: "Set ATLAS_SOURCE_DIR to an absolute folder path." };
      if (isWithin(configuredRoot, masterPath) || isWithin(configuredRoot, masterDirectory)) {
        sourceRoot = await realpath(configuredRoot);
      } else {
        const resolvedRoot = await realpath(configuredRoot).catch(() => undefined);
        if (resolvedRoot && isWithin(resolvedRoot, masterDirectory)) sourceRoot = resolvedRoot;
      }
    }

    const roots = [sourceRoot];
    if (approved && await realpath(approved).catch(() => undefined) === approved) roots.push(approved);
    const candidate = path.resolve(masterDirectory, sourcePath);
    const permitted = roots.filter((root) => isWithin(root, candidate));
    if (!permitted.length) return outside;
    const file = await realpath(candidate);
    if (!permitted.some((root) => isWithin(root, file)) || path.extname(file).toLowerCase() !== ".md") return outside;
    return { markdown: await readRegularFile(file) };
  } catch (error) {
    return { message: isMissingFile(error) ? "The chapter source file was not found. Check its path in the master JSON."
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

export function readerMarkdown(markdown: string) {
  const text = markdown.replace(/^\uFEFF/, "")
    .replace(/^---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m, (block, offset) => offset === 0 ? "" : block);
  const tokens = /^ {0,3}(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)|`+|%%/gm;
  const parts: string[] = [];
  let cursor = 0;

  // Copy code as written. Only editorial comments are removed.
  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    const [token, fence] = match;
    if (token === "%%") {
      const end = text.indexOf("%%", tokens.lastIndex);
      if (end < 0) continue;
      parts.push(text.slice(cursor, match.index), text.slice(match.index, end + 2).replace(/[^\r\n]/g, ""));
      cursor = end + 2;
      tokens.lastIndex = cursor;
    } else if (fence) {
      const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \t\r]*(?:\n|$)`, "gm");
      closing.lastIndex = tokens.lastIndex;
      tokens.lastIndex = closing.exec(text) ? closing.lastIndex : text.length;
    } else {
      const closing = new RegExp("(?<!`)" + token + "(?!`)", "g");
      closing.lastIndex = tokens.lastIndex;
      const end = closing.exec(text);
      if (end && !/\r?\n[ \t]*\r?\n/.test(text.slice(tokens.lastIndex, end.index))) {
        tokens.lastIndex = closing.lastIndex;
      }
    }
  }

  return parts.join("") + text.slice(cursor);
}
