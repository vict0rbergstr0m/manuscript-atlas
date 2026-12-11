import { hashText, type ProseText, type Sentence, type Word } from "./text";
import {
  actionVerbs, beForms, betweenPassive, commonWords, fillerPhrases, fillerWords, filterPhrases, filterWords, glueWords,
  irregularParticiples, notAdverbs, senses, speechVerbs, stateAdjectives,
} from "./words";

export type FlagType = "watch" | "adverb" | "passive" | "filler" | "filter" | "echo" | "overused" | "sticky" | "long" |
  "tag" | "sensory" | "spelling" | "hyphenation" | "capitalization" | "name" | "run";

export type Flag = {
  /** Stable while the sentence is unchanged: chapter, type, and sentence text. */
  key: string;
  chapterId: string;
  type: FlagType;
  sentence: string;
  /** Offsets into `sentence` to highlight. */
  marks: [start: number, end: number][];
  /** The words or phrases matched, as they are counted and ignored. */
  terms: string[];
  /** The earlier sentence an echo repeats, when it is a different one; the sentence before a run. */
  earlier?: string;
  /** The sentence after a run. */
  later?: string;
};

export function flagKey(chapterId: string, type: FlagType, sentence: string) {
  return `${chapterId}:${type}:${hashText(sentence).slice(0, 16)}`;
}

/** Collects one flag per type and sentence. */
export function flagList(chapterId: string) {
  const flags = new Map<string, Flag>();
  return {
    add(type: FlagType, sentence: string, term: string, marks: Flag["marks"], earlier?: string) {
      const key = flagKey(chapterId, type, sentence);
      let flag = flags.get(key);
      if (!flag) flags.set(key, flag = { key, chapterId, type, sentence, marks: [], terms: [], ...(earlier ? { earlier } : {}) });
      for (const [start, end] of marks) {
        if (!flag.marks.some(([other]) => other === start)) flag.marks.push([start, end]);
      }
      flag.marks.sort((a, b) => a[0] - b[0]);
      flag.terms.push(term);
    },
    all: () => [...flags.values()],
  };
}

export type WordLists = {
  /** Words and phrases the author asked not to be flagged. */
  ignored: Set<string>;
  /** The author's own crutch words and phrases. */
  watch: string[];
  /** Character names, glossary terms and other proper nouns. */
  names: Set<string>;
};

export function mean(values: number[]) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
}
export function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
export function deviation(values: number[]) {
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

export function lengthStats(lengths: number[]) {
  const share = (test: (length: number) => boolean) => lengths.length ? lengths.filter(test).length / lengths.length * 100 : 0;
  return {
    count: lengths.length,
    mean: mean(lengths),
    median: median(lengths),
    deviation: deviation(lengths),
    longest: lengths.reduce((most, length) => Math.max(most, length), 0),
    short: share((length) => length <= 8),
    medium: share((length) => length > 8 && length <= 20),
    long: share((length) => length > 20),
  };
}

/** Estimated from vowel groups. */
export function syllables(word: string) {
  const letters = word.toLowerCase().replace(/[^a-z]/g, "");
  if (letters.length <= 3) return 1;
  const trimmed = letters.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  return Math.max(1, trimmed.match(/[aeiouy]{1,2}/g)?.length ?? 1);
}

export function readability(sentences: Sentence[]) {
  let words = 0;
  let parts = 0;
  for (const sentence of sentences) {
    words += sentence.words.length;
    for (const word of sentence.words) parts += syllables(word.text);
  }
  if (!words) return { ease: 0, grade: 0 };
  const length = words / sentences.length;
  const density = parts / words;
  return {
    ease: 206.835 - 1.015 * length - 84.6 * density,
    grade: Math.max(0, .39 * length + 11.8 * density - 15.59),
  };
}

export function isAdverb(key: string) {
  return key.length > 4 && key.endsWith("ly") && !notAdverbs.has(key) && !key.includes("-");
}

function isParticiple(key: string) {
  if (stateAdjectives.has(key)) return false;
  return irregularParticiples.has(key) || (key.length > 3 && key.endsWith("ed") && !key.endsWith("eed"));
}

/** A form of "to be", maybe an adverb or two, then a past participle. An estimate. */
export function findPassive(words: Word[]) {
  const found: { first: number; last: number }[] = [];
  for (let index = 0; index < words.length; index++) {
    if (!beForms.has(words[index].key)) continue;
    let next = index + 1;
    while (next < index + 4 && words[next] && (betweenPassive.has(words[next].key) || isAdverb(words[next].key))) next++;
    if (words[next] && isParticiple(words[next].key)) {
      found.push({ first: index, last: next });
      index = next;
    }
  }
  return found;
}

/** Word positions where the phrase (space separated, already lower case) starts. */
export function phraseStarts(words: Word[], phrase: string[]) {
  const starts: number[] = [];
  for (let index = 0; index + phrase.length <= words.length; index++) {
    if (phrase.every((part, offset) => words[index + offset].key === part)) starts.push(index);
  }
  return starts;
}

const span = (words: Word[], first: number, last = first): [number, number] => [words[first].start, words[last].end];
const kindOfNotFiller = new Set(["a", "an", "the", "this", "that", "what", "which", "some", "any", "same", "every", "no", "one"]);

export type Tags = {
  quotes: number;
  tagged: number;
  verbs: Record<string, number>;
  withAdverb: number;
};

const pronouns = new Set(["i", "he", "she", "they", "we", "you", "it"]);
const determiners = new Set(["the", "a", "an", "his", "her", "their", "my", "your", "our", "its", "one", "another"]);

/** Finds "she said" beside a quote. Without grammar this is an estimate. */
export function findTag(words: Word[], side: "after" | "before", comma: boolean) {
  const near = side === "after" ? words.slice(0, 6) : words.slice(-5);
  for (let index = 0; index < near.length; index++) {
    const word = near[index];
    const verb = speechVerbs.get(word.key) ?? (side === "after" && comma ? actionVerbs.get(word.key) : undefined);
    if (!verb) continue;
    // Before a quote the verb leads straight into it. After one, only a speaker and adverbs come first.
    if (side === "before" && index < near.length - 3) continue;
    const lead = near.slice(0, index);
    // "his father had said": after a determiner, a short description of the speaker may follow.
    if (side === "after" && !(determiners.has(lead[0]?.key) && index <= 4) &&
      !lead.every((other) => pronouns.has(other.key) || isAdverb(other.key) || other.key === "had" ||
        /^\p{Lu}/u.test(other.text))) continue;
    const adverb = [near[index - 1], near[index + 1], near[index + 2]].find((other) => other && isAdverb(other.key));
    return { verb, index: words.indexOf(word), adverb };
  }
}

function dialogueTags(prose: ProseText, add: (sentence: Sentence, verb: string, marks: Flag["marks"]) => void): Tags {
  const tags: Tags = { quotes: 0, tagged: 0, verbs: {}, withAdverb: 0 };
  const byParagraph = new Map<number, Sentence[]>();
  for (const sentence of prose.sentences) {
    const list = byParagraph.get(sentence.paragraph);
    if (list) list.push(sentence);
    else byParagraph.set(sentence.paragraph, [sentence]);
  }
  for (const quote of prose.quotes) {
    const text = prose.paragraphs[quote.paragraph].text;
    // Quoted single words in narration ("the so-called “truth”") are not speech.
    const inner = text.slice(quote.start + 1, quote.end - 1);
    if (!/[,.!?…—–-]\s*$/.test(inner) && quote.end < text.length) continue;
    tags.quotes++;
    const sentences = byParagraph.get(quote.paragraph) ?? [];
    let from = 0;
    const located = sentences.map((sentence) => {
      const start = text.indexOf(sentence.text, from);
      from = start + sentence.text.length;
      return { sentence, start };
    });
    for (const side of ["after", "before"] as const) {
      const at = located.find(({ sentence, start }) => side === "after"
        ? start < quote.end && start + sentence.text.length >= quote.end
        : start <= quote.start && start + sentence.text.length > quote.start);
      if (!at) continue;
      const words = at.sentence.words.filter((word) => !word.quoted && (side === "after"
        ? at.start + word.start >= quote.end : at.start + word.end <= quote.start));
      const tag = findTag(words, side, /,\s*$/.test(inner));
      if (!tag) continue;
      tags.tagged++;
      tags.verbs[tag.verb] = (tags.verbs[tag.verb] ?? 0) + 1;
      if (tag.adverb) tags.withAdverb++;
      if (tag.adverb || (tag.verb !== "said" && tag.verb !== "asked")) {
        const verbWord = words[tag.index];
        add(at.sentence, tag.verb, [[verbWord.start, verbWord.end],
          ...(tag.adverb ? [[tag.adverb.start, tag.adverb.end] as [number, number]] : [])]);
      }
      break;
    }
  }
  return tags;
}

/** Plurals count as the same word. */
export function stem(key: string) {
  if (key.length <= 4 || !key.endsWith("s") || /(?:ss|us|is)$/.test(key)) return key;
  if (key.endsWith("ies")) return `${key.slice(0, -3)}y`;
  return key.slice(0, /(?:oes|ches|shes|xes|sses)$/.test(key) ? -2 : -1);
}

export function isContentWord(key: string, names: Set<string>) {
  return key.length >= 4 && !glueWords.has(key) && !commonWords.has(key) && !commonWords.has(stem(key)) &&
    !names.has(key) && !names.has(stem(key)) && !speechVerbs.has(key) && !/\d|'/.test(key);
}

export const echoWindow = 40;
export const longSentence = 40;
export const stickyShare = .6;
export const stickyLength = 12;

export type ChapterStats = ReturnType<typeof analyzeChapter>;

/**
 * Everything about one chapter that does not depend on the other chapters, except `topicWords`: words
 * the whole book uses so often that their repetition is the subject, not an echo.
 */
export function analyzeChapter(chapterId: string, prose: ProseText, lists: WordLists, topicWords = new Set<string>()) {
  const { ignored, names } = lists;
  const flags = flagList(chapterId);
  const counts = { adverb: 0, passive: 0, filler: 0, filter: 0, echo: 0, watch: 0, sticky: 0, long: 0 };
  const terms: Record<string, Record<string, number>> = {};
  const sensory = { sight: 0, sound: 0, touch: 0, smell: 0, taste: 0 };
  // Not flags to act on, only the sentences behind the sensory counts.
  const sensoryExamples = flagList(chapterId);
  const frequency = new Map<string, number>();
  let words = 0;
  let quoted = 0;

  const count = (type: keyof typeof counts | "tag", term: string) => {
    if (type !== "tag") counts[type]++;
    const list = terms[type] ??= {};
    list[term] = (list[term] ?? 0) + 1;
  };
  const found = (type: keyof typeof counts, sentence: Sentence, term: string, marks: Flag["marks"], earlier?: string) => {
    count(type, term);
    flags.add(type, sentence.text, term, marks, earlier);
  };
  const watch = lists.watch.map((entry) => entry.toLowerCase().replace(/’/g, "'").trim().split(/\s+/))
    .filter((parts) => parts[0] && !ignored.has(parts.join(" ")));

  let recent: { key: string; position: number; sentence: Sentence; word: Word }[] = [];
  for (const sentence of prose.sentences) {
    const list = sentence.words;
    let glue = 0;
    for (const [index, word] of list.entries()) {
      const { key } = word;
      const position = words++;
      if (word.quoted) quoted++;
      if (glueWords.has(key)) glue++;
      if (isContentWord(key, names)) frequency.set(stem(key), (frequency.get(stem(key)) ?? 0) + 1);

      for (const [sense, set] of Object.entries(senses)) {
        if (!set.has(key) || names.has(key) || ignored.has(key)) continue;
        sensory[sense as keyof typeof sensory]++;
        const list = terms[sense] ??= {};
        list[key] = (list[key] ?? 0) + 1;
        sensoryExamples.add("sensory", sentence.text, key, [[word.start, word.end]]);
      }
      if (isAdverb(key) && !ignored.has(key) && !names.has(key)) found("adverb", sentence, key, [span(list, index)]);
      if (word.quoted) continue;

      if (fillerWords.has(key) && !ignored.has(key)) found("filler", sentence, key, [span(list, index)]);
      // "the thought" is a thing, not a character thinking.
      if (filterWords.has(key) && !ignored.has(key) && !(key === "thought" && determiners.has(list[index - 1]?.key))) {
        found("filter", sentence, key, [span(list, index)]);
      }

      if (isContentWord(key, names) && !ignored.has(key) && !ignored.has(stem(key)) && !topicWords.has(stem(key))) {
        const root = stem(key);
        const before = recent.findLast((other) => other.key === root && position - other.position <= echoWindow);
        if (before) {
          const same = before.sentence === sentence;
          found("echo", sentence, root, [...(same ? [[before.word.start, before.word.end] as [number, number]] : []),
            span(list, index)], same || before.sentence.text === sentence.text ? undefined : before.sentence.text);
        }
        recent.push({ key: root, position, sentence, word });
      }
    }
    recent = recent.filter((other) => words - other.position <= echoWindow);

    for (const phrase of [...fillerPhrases, ...filterPhrases]) {
      if (ignored.has(phrase)) continue;
      const type = fillerPhrases.includes(phrase) ? "filler" : "filter";
      const parts = phrase.split(" ");
      for (const start of phraseStarts(list, parts)) {
        if (list[start].quoted) continue;
        // "what kind of" and "a sort of" name a type of thing.
        if ((phrase === "kind of" || phrase === "sort of") && kindOfNotFiller.has(list[start - 1]?.key)) continue;
        found(type, sentence, phrase, [span(list, start, start + parts.length - 1)]);
      }
    }
    for (const parts of watch) {
      for (const start of phraseStarts(list, parts)) {
        found("watch", sentence, parts.join(" "), [span(list, start, start + parts.length - 1)]);
      }
    }
    for (const { first, last } of findPassive(list)) {
      const participle = list[last].key;
      const phrase = list.slice(first, last + 1).map((word) => word.key).join(" ");
      if (!ignored.has(participle) && !ignored.has(phrase)) found("passive", sentence, participle, [span(list, first, last)]);
    }
    if (list.length >= stickyLength && glue / list.length >= stickyShare) {
      found("sticky", sentence, "sticky", list.filter((word) => glueWords.has(word.key)).map((word) => [word.start, word.end]));
    }
    if (list.length > longSentence) found("long", sentence, "long", []);
  }

  const tags = dialogueTags(prose, (sentence, verb, marks) => {
    if (ignored.has(verb)) return;
    count("tag", verb);
    flags.add("tag", sentence.text, verb, marks);
  });

  const lengths = prose.sentences.map((sentence) => sentence.words.length);
  const rate = (value: number) => words ? value / words * 1000 : 0;
  const share = (value: number) => lengths.length ? value / lengths.length * 100 : 0;
  return {
    id: chapterId,
    words,
    lengths,
    sentences: lengthStats(lengths),
    paragraphs: lengthStats(prose.paragraphs.map((paragraph) => paragraph.words)),
    dialogue: words ? quoted / words * 100 : 0,
    tags,
    readability: readability(prose.sentences),
    counts,
    rates: {
      adverb: rate(counts.adverb), passive: rate(counts.passive), filler: rate(counts.filler),
      filter: rate(counts.filter), echo: rate(counts.echo), watch: rate(counts.watch),
      sensory: rate(Object.values(sensory).reduce((a, b) => a + b, 0)),
      sticky: share(counts.sticky), long: share(counts.long),
    },
    sensory: Object.fromEntries(Object.entries(sensory).map(([sense, value]) => [sense, rate(value)])) as typeof sensory,
    sensoryExamples: sensoryExamples.all(),
    terms,
    frequency,
    flags: flags.all(),
  };
}
