import { checkConsistency, properNouns, type ProseChapter } from "./consistency";
import { chapterConstruction, narrationNames, openingTypes, shape, shapeMeasures, type Shape } from "./construction";
import { analyzeChapter, flagList, isContentWord, lengthStats, median, stem, type ChapterStats, type WordLists } from "./stats";
import { hashText, parseChapters, wordKey, splitWords, type ProseText } from "./text";
import { glueWords } from "./words";

export type BookInput = {
  /** In reading order, each with the Markdown of its files. */
  chapters: { id: string; markdowns: string[] }[];
  /** Names and aliases of characters and places, and glossary terms. */
  names: string[];
  /** Names and aliases of characters. Without them, names are guessed from the text. */
  characters?: string[];
  watch: string[];
  ignored: string[];
};

export type Phrase = { phrase: string; count: number };
export type Overused = { word: string; count: number; rate: number; elsewhere: number };

/** Three and four word runs used again and again, with at least two words that carry meaning. */
export function repeatedPhrases(texts: ProseText[], names: Set<string>, ignored: Set<string>, minimum: number): Phrase[] {
  const counts = new Map<string, number>();
  for (const { sentences } of texts) {
    for (const { words } of sentences) {
      for (const size of [3, 4]) {
        for (let start = 0; start + size <= words.length; start++) {
          let meaningful = 0;
          let phrase = "";
          for (let index = start; index < start + size; index++) {
            const { key } = words[index];
            if (!glueWords.has(key) && !names.has(key)) meaningful++;
            phrase += index === start ? key : ` ${key}`;
          }
          if (meaningful >= 2) counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
        }
      }
    }
  }
  const repeated = [...counts].filter(([phrase, count]) => count >= minimum && !ignored.has(phrase));
  return repeated
    // A shorter run that only ever appears inside a longer one adds nothing.
    .filter(([phrase, count]) => !repeated.some(([other, otherCount]) =>
      other !== phrase && otherCount >= count && ` ${other} `.includes(` ${phrase} `)))
    .map(([phrase, count]) => ({ phrase, count }))
    .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase))
    .slice(0, 30);
}

/** Words a chapter uses far more often than the rest of the book does. */
export function overusedWords(chapter: ChapterStats, total: Map<string, number>, totalWords: number,
  ignored: Set<string>): Overused[] {
  const rest = totalWords - chapter.words;
  if (rest < chapter.words || !chapter.words) return [];
  return [...chapter.frequency].flatMap(([word, count]) => {
    const rate = count / chapter.words * 1000;
    const elsewhere = ((total.get(word) ?? 0) - count) / rest * 1000;
    return count >= 6 && rate >= 1.5 && rate >= elsewhere * 4 && !ignored.has(word) ? [{ word, count, rate, elsewhere }] : [];
  }).sort((a, b) => b.count - a.count).slice(0, 10);
}

function nameWords(names: string[]) {
  return new Set(names.flatMap((name) => splitWords(name).map(({ text }) => wordKey(text)))
    .flatMap((key) => glueWords.has(key) ? [] : [key, stem(key)]));
}

function build(input: BookInput, texts: ProseText[]) {
  const chapters: ProseChapter[] = input.chapters.map(({ id }, index) => ({ id, prose: texts[index] }));
  const ignored = new Set(input.ignored.map((word) => word.toLowerCase().replace(/’/g, "'").trim()));
  const names = nameWords(input.names);
  for (const key of properNouns(chapters)) names.add(key);
  const lists: WordLists = { ignored, watch: [...new Set(input.watch)], names };

  const total = new Map<string, number>();
  let totalWords = 0;
  for (const { prose } of chapters) {
    for (const { words } of prose.sentences) {
      totalWords += words.length;
      for (const { key } of words) {
        if (isContentWord(key, names)) total.set(stem(key), (total.get(stem(key)) ?? 0) + 1);
      }
    }
  }
  // Words used more than once in 2,500 are the book's subject matter.
  const topicWords = new Set(totalWords < 10_000 ? [] :
    [...total].filter(([, count]) => count / totalWords > .0004).map(([word]) => word));

  const consistency = checkConsistency(chapters, { names: nameWords(input.names), ignored });
  const openers = narrationNames(chapters, input.characters);
  const stats = chapters.map(({ id, prose }) => {
    const construction = chapterConstruction(id, prose, openers);
    const chapter = analyzeChapter(id, prose, lists, topicWords);
    const overused = overusedWords(chapter, total, totalWords, ignored);
    const wanted = new Set(overused.map(({ word }) => word));
    const flags = flagList(id);
    if (wanted.size) {
      for (const sentence of prose.sentences) {
        for (const word of sentence.words) {
          if (wanted.has(stem(word.key))) flags.add("overused", sentence.text, stem(word.key), [[word.start, word.end]]);
        }
      }
    }
    return {
      ...chapter,
      construction,
      shape: shape([construction]),
      overused,
      phrases: repeatedPhrases([prose], names, ignored, 3),
      flags: [...chapter.flags, ...flags.all(), ...consistency.flags.filter((flag) => flag.chapterId === id), ...construction.runs],
    };
  });

  const written = stats.filter((chapter) => chapter.words);
  const middle = (value: (chapter: (typeof stats)[number]) => number) => median(written.map(value));
  const rates = Object.fromEntries(Object.keys(stats[0]?.rates ?? {}).map((name) =>
    [name, middle((chapter) => chapter.rates[name as keyof ChapterStats["rates"]])])) as ChapterStats["rates"];
  const narrated = stats.filter((chapter) => chapter.construction.narration);
  const middleShape = (value: (shape: Shape) => number) => median(narrated.map((chapter) => value(chapter.shape)));
  const shapeMedians = {
    ...Object.fromEntries(shapeMeasures.map((name) => [name, middleShape((entry) => entry[name])])),
    openings: Object.fromEntries(openingTypes.map((type) => [type, middleShape((entry) => entry.openings[type])])),
  } as Shape;
  const sum = (value: (chapter: ChapterStats) => number) => written.reduce((all, chapter) => all + value(chapter), 0);

  return {
    chapters: stats,
    words: totalWords,
    sentences: lengthStats(stats.flatMap((chapter) => chapter.lengths)),
    medians: {
      rates,
      shape: shapeMedians,
      sentenceMean: middle((chapter) => chapter.sentences.mean),
      sentenceDeviation: middle((chapter) => chapter.sentences.deviation),
      paragraphMean: middle((chapter) => chapter.paragraphs.mean),
      dialogue: middle((chapter) => chapter.dialogue),
      ease: middle((chapter) => chapter.readability.ease),
      grade: middle((chapter) => chapter.readability.grade),
    },
    /** Whole-book rates, not medians. */
    totals: {
      dialogue: totalWords ? sum((chapter) => chapter.dialogue * chapter.words) / totalWords : 0,
      ease: totalWords ? sum((chapter) => chapter.readability.ease * chapter.words) / totalWords : 0,
      grade: totalWords ? sum((chapter) => chapter.readability.grade * chapter.words) / totalWords : 0,
    },
    shape: shape(stats.map((chapter) => chapter.construction)),
    phrases: repeatedPhrases(texts, names, ignored, 5),
    dialect: consistency.dialect,
    inconsistencies: consistency.items,
  };
}

export type BookStats = ReturnType<typeof build>;

const books = new Map<string, BookStats>();

/** Statistics for the whole book, cached in memory by the text and word lists they came from. */
export function analyzeBook(input: BookInput): BookStats {
  const texts = parseChapters(input.chapters.map(({ markdowns }) => markdowns));
  const key = hashText(JSON.stringify([input.chapters.map(({ id }, index) => [id, texts[index].hash]),
    input.names, input.characters, input.watch, input.ignored]));
  let book = books.get(key);
  if (!book) {
    book = build(input, texts);
    books.set(key, book);
    if (books.size > 6) books.delete(books.keys().next().value!);
  }
  return book;
}
