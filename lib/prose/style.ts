/**
 * The few numbers a whole book is compared by. The author's manuscript and published books go through
 * the same counting, so ignored and watched words play no part.
 */
import { z } from "zod";
import { properNouns } from "./consistency";
import { chapterConstruction, guessNames, openingTypes, shape, shapeMeasures } from "./construction";
import { analyzeChapter, deviation, mean, readability } from "./stats";
import { parseProse, quoteStyle } from "./text";

const count = z.number().finite().nonnegative();

/** Percentages of narration sentences; see `construction.ts`. */
const shapeSchema = z.object({
  ...Object.fromEntries(shapeMeasures.map((name) => [name, count])) as Record<(typeof shapeMeasures)[number], typeof count>,
  openings: z.object(Object.fromEntries(openingTypes.map((type) => [type, count])) as Record<(typeof openingTypes)[number], typeof count>),
});

export const styleSchema = z.object({
  words: count,
  /** Mean words in a sentence, and the standard deviation. */
  sentence: count,
  variety: count,
  /** Mean words in a paragraph. */
  paragraph: count,
  /** Percent of words inside quotes. */
  dialogue: count,
  /** Per 1,000 words. */
  adverb: count,
  passive: count,
  filler: count,
  filter: count,
  /** Percent of sentences. */
  sticky: count,
  /** Flesch-Kincaid grade. */
  grade: count,
  /** Absent for books added before sentence construction was measured. */
  shape: shapeSchema.optional(),
});
export type StyleNumbers = z.infer<typeof styleSchema>;

/** `chapters` holds each chapter's paragraphs; a whole book may be one chapter. */
export function measureStyle(chapters: string[][], breaks: number[][] = []): StyleNumbers {
  const style = quoteStyle(chapters.flat());
  const parsed = chapters.map((paragraphs, index) => ({ id: String(index), prose: { hash: "", breaks: breaks[index], ...parseProse(paragraphs, style) } }));
  const lists = { ignored: new Set<string>(), watch: [], names: properNouns(parsed) };
  const total = { words: 0, quoted: 0, adverb: 0, passive: 0, filler: 0, filter: 0, sticky: 0 };
  for (const { id, prose } of parsed) {
    const stats = analyzeChapter(id, prose, lists);
    total.words += stats.words;
    total.quoted += stats.dialogue / 100 * stats.words;
    for (const name of ["adverb", "passive", "filler", "filter", "sticky"] as const) total[name] += stats.counts[name];
  }
  const names = guessNames(parsed);
  const built = shape(parsed.map(({ id, prose }) => chapterConstruction(id, prose, names)));
  const sentences = parsed.flatMap(({ prose }) => prose.sentences);
  const lengths = sentences.map(({ words }) => words.length);
  const rate = (value: number) => total.words ? value / total.words * 1000 : 0;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    words: total.words,
    sentence: round(mean(lengths)),
    variety: round(deviation(lengths)),
    paragraph: round(mean(parsed.flatMap(({ prose }) => prose.paragraphs.map(({ words }) => words)))),
    dialogue: round(total.words ? total.quoted / total.words * 100 : 0),
    adverb: round(rate(total.adverb)),
    passive: round(rate(total.passive)),
    filler: round(rate(total.filler)),
    filter: round(rate(total.filter)),
    sticky: round(lengths.length ? total.sticky / lengths.length * 100 : 0),
    grade: round(readability(sentences).grade),
    shape: {
      ...Object.fromEntries(shapeMeasures.map((name) => [name, round(built[name])])) as Record<(typeof shapeMeasures)[number], number>,
      openings: Object.fromEntries(openingTypes.map((type) => [type, round(built.openings[type])])) as typeof built.openings,
    },
  };
}
