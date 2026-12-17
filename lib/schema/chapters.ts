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

export type RenameConfidence = "exact-text" | "exact-title" | "similar-title" | "number";
export type RenameSuggestion = {
  from: string;
  to: string;
  chapterId: string;
  confidence: RenameConfidence;
  /** 0..1; 1 for exact matches, the similarity for similar titles. */
  score: number;
  /** Safe to apply in bulk: exact text or exact title, with no competing candidate. */
  sure: boolean;
};

/** Accents, case and punctuation do not make two titles different. */
export function normalizeTitle(title: string) {
  return title.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}

function distance(a: string[], b: string[]) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** 0..1 on normalized titles: the better of word overlap (Dice) and edit distance. */
export function titleSimilarity(a: string, b: string) {
  const left = normalizeTitle(a);
  const right = normalizeTitle(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const words = new Set(left.split(" "));
  const others = new Set(right.split(" "));
  const shared = [...words].filter((word) => others.has(word)).length;
  const dice = (2 * shared) / (words.size + others.size);
  const longest = Math.max(left.length, right.length);
  return Math.max(dice, 1 - distance([...left], [...right]) / longest);
}

const genericTitle = /^(?:(?:chapter|chap|ch)\s*)?\d+$/;

/** The normalized title a file name really carries, if any. "Chapter 07.md" has none. */
function realTitle(file: string) {
  const { number, title } = parseChapterName(file);
  const stem = file.split("/").at(-1)!.replace(/\.md$/i, "").normalize("NFC").trim();
  if (number !== undefined && title === stem) return undefined;
  const normalized = normalizeTitle(title);
  return !normalized || genericTitle.test(normalized) ? undefined : normalized;
}

function chapterTitleKey(title: string) {
  const normalized = normalizeTitle(title);
  return !normalized || genericTitle.test(normalized) ? undefined : normalized;
}

type Pair = { from: string; to: string; chapterId: string; tier: number; score: number; order: number };
const tierNames: RenameConfidence[] = ["exact-text", "exact-title", "similar-title", "number"];

/**
 * Guesses which unlisted file each missing file became: by text, then by title, then by chapter number
 * only where no title matches. Every file is used at most once.
 */
export function matchRenames(
  missing: { file: string; hash?: string; chapterId: string; chapterTitle: string }[],
  unlisted: { file: string; hash?: string }[],
  { threshold = 0.8 } = {},
): RenameSuggestion[] {
  const pairs: Pair[] = [];
  const strong = { from: new Set<string>(), to: new Set<string>() };
  missing.forEach((old, order) => {
    const oldTitles = [realTitle(old.file), chapterTitleKey(old.chapterTitle)].filter((title) => title !== undefined);
    for (const next of unlisted) {
      const title = realTitle(next.file);
      let tier: number | undefined;
      let score = 1;
      if (old.hash && next.hash && old.hash === next.hash) tier = 0;
      else if (title && oldTitles.includes(title)) tier = 1;
      else if (title) {
        score = Math.max(0, ...oldTitles.map((other) => titleSimilarity(title, other)));
        if (score >= threshold) tier = 2;
      }
      if (tier === undefined) continue;
      strong.from.add(old.file);
      strong.to.add(next.file);
      pairs.push({ from: old.file, to: next.file, chapterId: old.chapterId, tier, score, order });
    }
  });
  missing.forEach((old, order) => {
    const number = parseChapterName(old.file).number;
    if (number === undefined || strong.from.has(old.file)) return;
    for (const next of unlisted) {
      if (strong.to.has(next.file) || parseChapterName(next.file).number !== number) continue;
      pairs.push({ from: old.file, to: next.file, chapterId: old.chapterId, tier: 3, score: 0.5, order });
    }
  });

  const ranked = [...pairs].sort((a, b) => a.tier - b.tier || b.score - a.score ||
    a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const fromTaken = new Set<string>();
  const toTaken = new Set<string>();
  const chosen: Pair[] = [];
  for (const pair of ranked) {
    if (fromTaken.has(pair.from) || toTaken.has(pair.to)) continue;
    fromTaken.add(pair.from);
    toTaken.add(pair.to);
    chosen.push(pair);
  }
  return chosen.sort((a, b) => a.order - b.order || a.to.localeCompare(b.to)).map((pair) => ({
    from: pair.from,
    to: pair.to,
    chapterId: pair.chapterId,
    confidence: tierNames[pair.tier],
    score: pair.score,
    sure: pair.tier <= 1 && !pairs.some((other) => other !== pair && other.tier <= pair.tier &&
      (other.from === pair.from || other.to === pair.to)),
  }));
}

/** Why the app thinks a file is the renamed one. */
export function renameReason({ confidence, score }: Pick<RenameSuggestion, "confidence" | "score">) {
  switch (confidence) {
    case "exact-text": return "same text";
    case "exact-title": return "same title";
    case "similar-title": return `title ${Math.round(score * 100)}% similar`;
    case "number": return "same chapter number, different title";
  }
}
