/** Pure chapter-list logic, shared by the setup screen, the server, and tests. */

/** "Chapter 07 - The gate.md" gives number 7 and title "The gate". */
export function parseChapterName(file: string): { number?: number; title: string } {
  const stem = file.split("/").at(-1)!.replace(/\.md$/i, "").normalize("NFC").trim();
  const match = stem.match(/^(?:(?:chapter|chap\.?|ch\.?)[\s_-]*)?(\d+)(?![\p{L}\p{N}])[\s\-–—:._)]*(.*)$/iu);
  if (!match) return { title: stem };
  return { number: Number(match[1]), title: match[2].trim() || stem };
}

/** Chapter numbers that more than one file uses. */
export function duplicateNumbers(files: string[]) {
  const seen = new Set<number>();
  const repeated = new Set<number>();
  for (const file of files) {
    const { number } = parseChapterName(file);
    if (number === undefined) continue;
    if (seen.has(number)) repeated.add(number);
    else seen.add(number);
  }
  return repeated;
}

/** Numbered files in number order, then the others by name. */
export function sortChapterFiles(files: string[]) {
  const rank = (file: string) => parseChapterName(file).number ?? Number.POSITIVE_INFINITY;
  return [...files].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) ||
    a.localeCompare(b, undefined, { numeric: true }));
}

export type ChapterRow = { key: string; id?: string; title: string; files: string[]; included: boolean };

/** The proposed list for a new project. Unnumbered files start unchecked when other files are numbered. */
export function proposedRows(files: string[]): ChapterRow[] {
  const numbered = files.some((file) => parseChapterName(file).number !== undefined);
  return sortChapterFiles(files).map((file) => {
    const { number, title } = parseChapterName(file);
    return { key: file, title, files: [file], included: !numbered || number !== undefined };
  });
}

export type ChapterState = "current" | "changed" | "unrecorded" | "new" | "missing" | "no-file";

export function chapterState({ files, hash, recorded, analysed }: {
  files: string[];
  /** Hash of the current text; undefined when a file cannot be read. */
  hash?: string;
  /** Hash saved with the analysis. */
  recorded?: string;
  /** Whether the analysis has a record of this chapter. */
  analysed: boolean;
}): ChapterState {
  if (!files.length) return "no-file";
  if (hash === undefined) return "missing";
  if (recorded) return recorded === hash ? "current" : "changed";
  return analysed ? "unrecorded" : "new";
}

/** For each missing file, the unlisted files that hold the same text it had. */
export function findRenames(missing: { file: string; hash?: string }[], unlisted: { file: string; hash?: string }[]) {
  return missing.flatMap(({ file, hash }) => {
    const candidates = hash ? unlisted.filter((other) => other.hash === hash).map((other) => other.file) : [];
    return candidates.length ? [{ from: file, candidates }] : [];
  });
}
