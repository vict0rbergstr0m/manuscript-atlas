/** Which flagged sentences a verdict run asks about. Pure. */
import type { BookStats } from "./book";
import type { Flag, FlagType } from "./stats";
import { chapterSections } from "./text";

/** Enough to be worth a run, small enough to stay affordable. */
export const triageCap = 120;

export const triageTypes: { id: FlagType; label: string; means: string }[] = [
  { id: "run", label: "Runs of subject-first sentences", means: "Four or more narration sentences in a row that open with a pronoun, a name, or the, a, his." },
  { id: "echo", label: "Echoes", means: "An uncommon word used again within 40 words, in narration." },
  { id: "adverb", label: "Adverbs", means: "A word ending in -ly." },
  { id: "passive", label: "Passive voice", means: "A form of \"to be\" followed by a past participle, found by pattern." },
  { id: "filler", label: "Filler words", means: "A word such as just, really, very, or began to, in narration." },
  { id: "filter", label: "Filter words", means: "Saw, felt, noticed, wondered and the like, in narration." },
  { id: "watch", label: "Watch words", means: "A word or phrase the author asked to watch." },
  { id: "overused", label: "Words a chapter leans on", means: "A word used far more often in this chapter than in the rest of the book." },
  { id: "sticky", label: "Sticky sentences", means: "A long sentence made mostly of glue words (the, of, was, to)." },
  { id: "long", label: "Very long sentences", means: "A sentence of over 40 words." },
  { id: "tag", label: "Dialogue tags", means: "A tag other than said or asked, or one with an adverb, found by pattern." },
];

export const triageTypeIds = new Set<string>(triageTypes.map(({ id }) => id));

/** The flags of these types in these chapters, one per key, in reading order of chapters. */
export function flagsInScope(book: BookStats, chapterIds: string[], types: string[]) {
  const wanted = new Set(types);
  const chosen = new Set(chapterIds);
  const found = new Map<string, Flag>();
  for (const chapter of book.chapters) {
    if (!chosen.has(chapter.id)) continue;
    for (const flag of chapter.flags) if (wanted.has(flag.type)) found.set(flag.key, flag);
  }
  return [...found.values()];
}

/** At most `cap` flags, taking one from each chapter and type in turn so that none is left out. */
export function withinCap(flags: Flag[], cap = triageCap) {
  if (flags.length <= cap) return flags;
  const groups = new Map<string, Flag[]>();
  for (const flag of flags) {
    const key = `${flag.chapterId}:${flag.type}`;
    const group = groups.get(key);
    if (group) group.push(flag);
    else groups.set(key, [flag]);
  }
  const taken = new Set<Flag>();
  for (let round = 0; taken.size < cap; round++) {
    for (const group of groups.values()) {
      if (taken.size < cap && group[round]) taken.add(group[round]);
    }
  }
  return flags.filter((flag) => taken.has(flag));
}

/** What the agent is given for each flag: the sentence and enough around it to judge. */
export function flagItems(flags: Flag[], markdowns: Map<string, string[]>) {
  const paragraphs = new Map<string, string[]>();
  return flags.map(({ key, type, chapterId, sentence, terms, earlier, later }) => {
    let list = paragraphs.get(chapterId);
    if (!list) paragraphs.set(chapterId, list = chapterSections(markdowns.get(chapterId) ?? []).paragraphs);
    const paragraph = list.find((text) => text.includes(sentence));
    return {
      key, type, chapterId, sentence,
      ...(type === "run" ? {} : { matched: [...new Set(terms)] }),
      ...(paragraph && paragraph !== sentence ? { paragraph } : {}),
      ...(earlier ? { earlier } : {}),
      ...(later ? { later } : {}),
    };
  });
}
