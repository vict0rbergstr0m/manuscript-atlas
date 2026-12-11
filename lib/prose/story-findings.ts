/** The findings of one kind of story run for the open project, checked against its text. */
import "server-only";
import path from "node:path";
import { readOptionalFile } from "../atomic-json";
import { readManuscriptChapter } from "../chapter-source";
import type { requireManuscript } from "../manuscript";
import { parseLayers, readProjectFiles } from "../project-files";
import { emptyFindings, findingsFileSchema, findingsPath, type StoryKind } from "../schema/findings";
import { viewFindings } from "./findings-view";

export async function loadStoryFindings({ data, filename, sourcePath }: Awaited<ReturnType<typeof requireManuscript>>, wanted: StoryKind) {
  const master = path.resolve(sourcePath!);
  const files = await readProjectFiles(master);
  const { findingStatus } = parseLayers(files, JSON.parse(files.master)).author;
  let stored = emptyFindings();
  let unreadable = false;
  try {
    const contents = await readOptionalFile(findingsPath(master));
    if (contents !== null) stored = findingsFileSchema.parse(JSON.parse(contents));
  } catch {
    unreadable = true;
  }
  const sources = await Promise.all(data.chapters.map(async (chapter) => {
    const parts = await readManuscriptChapter(filename, sourcePath, chapter);
    const readable = parts.length > 0 && parts.every((part) => part.markdown !== undefined);
    return { id: chapter.id, title: chapter.title, markdowns: readable ? parts.map((part) => part.markdown!) : null };
  }));
  const dismissed = Object.fromEntries(Object.entries(findingStatus)
    .filter(([, entry]) => (entry as { kind?: unknown } | undefined)?.kind === wanted));
  return {
    unreadable,
    findings: viewFindings(stored.findings.filter(({ kind }) => kind === wanted), dismissed,
      new Map(sources.map(({ id, markdowns }) => [id, markdowns]))),
    chapters: sources.map(({ id, title, markdowns }, index) =>
      ({ id, title: `${index + 1}. ${title}`, readable: markdowns !== null, counts: {} })),
  };
}
