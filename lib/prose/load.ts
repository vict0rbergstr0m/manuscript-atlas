import "server-only";
import { readManuscriptChapter } from "../chapter-source";
import { requireManuscript } from "../manuscript";
import { readOptionalFile } from "../atomic-json";
import { readProjectFiles, parseLayers } from "../project-files";
import { emptyFindings, findingsFileSchema, findingsPath, isStoryKind, type FindingsFile } from "../schema/findings";
import { projectBook } from "./book-input";
import { viewFindings } from "./findings-view";
import { measureStyle, type StyleNumbers } from "./style";
import { chapterSections, hashText } from "./text";
import { fullName } from "../schema/titles";

const styles = new Map<string, StyleNumbers>();

/** The numbers the book is compared with other authors by, cached by its text. */
export function bookStyle(chapters: string[][]) {
  const key = hashText(JSON.stringify(chapters));
  let style = styles.get(key);
  if (!style) {
    const sections = chapters.map(chapterSections);
    styles.set(key, style = measureStyle(sections.map(({ paragraphs }) => paragraphs), sections.map(({ breaks }) => breaks)));
    if (styles.size > 6) styles.delete(styles.keys().next().value!);
  }
  return style;
}

/** The open project's statistics. Chapters without readable text are left out and named. */
export async function loadProse() {
  const manuscript = await requireManuscript();
  const { data, filename, sourcePath, revision, layers } = manuscript;

  // Word lists live in the author file, so only layered projects have them.
  let watch: string[] = [];
  let ignored: string[] = [];
  let status: Record<string, unknown> = {};
  let stored: FindingsFile = emptyFindings();
  let findingsError = false;
  if (layers && sourcePath) {
    const files = await readProjectFiles(sourcePath);
    ({ watchWords: watch, ignoredWords: ignored, findingStatus: status } = parseLayers(files, JSON.parse(files.master)).author);
    try {
      const contents = await readOptionalFile(findingsPath(sourcePath));
      if (contents !== null) stored = findingsFileSchema.parse(JSON.parse(contents));
    } catch {
      findingsError = true;
    }
  }

  const sources = await Promise.all(data.chapters.map(async (chapter) => {
    const parts = await readManuscriptChapter(filename, sourcePath, chapter);
    const readable = parts.every((part) => part.markdown !== undefined);
    return { id: chapter.id, markdowns: readable ? parts.map((part) => part.markdown!) : null,
      message: parts.find((part) => part.message)?.message };
  }));

  const readable = sources.flatMap(({ id, markdowns }) => markdowns ? [{ id, markdowns }] : []);
  const book = projectBook(data, readable, watch, ignored);
  return {
    book,
    markdowns: readable.map(({ markdowns }) => markdowns),
    chapters: data.chapters.map(({ id, title }, index) => ({ id, title, number: index + 1 })),
    unreadable: sources.flatMap(({ id, markdowns, message }) => markdowns ? [] : [{ id, message }]),
    watch,
    ignored,
    editing: layers && revision ? { manuscript: filename, revision } : undefined,
    demo: !sourcePath,
    /** AI opinions, for projects that can have AI runs. */
    ai: layers && sourcePath ? {
      // Notes about the story (continuity, plot logic) are shown on the Story page.
      findings: viewFindings(stored.findings, status, new Map(sources.map(({ id, markdowns }) => [id, markdowns])))
        .filter(({ kind }) => !isStoryKind(kind)),
      unreadable: findingsError,
    } : undefined,
    characterNames: new Map(data.characters.map((character) => [character.id, fullName(character)])),
  };
}
