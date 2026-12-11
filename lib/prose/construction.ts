/**
 * How narration sentences are built: what they open with, and how long one shape goes on. There is no
 * grammar parser, only word lists and position, so everything here is an estimate. Pure.
 */
import { properNouns, type ProseChapter } from "./consistency";
import { flagKey, isAdverb, type Flag } from "./stats";
import { splitWords, wordKey, type ProseText, type Sentence, type Word } from "./text";
import { glueWords, titleWords } from "./words";

export const openingTypes = ["pronoun", "name", "determiner", "conjunction", "preposition", "subordinate",
  "participle", "adverb", "other"] as const;
export type Opening = (typeof openingTypes)[number];
export const subjectFirst = new Set<Opening>(["pronoun", "name", "determiner"]);

/** This many subject-first sentences in a row is listed. */
export const runLength = 4;
export const shortNarration = 7;
export const longNarration = 21;

const list = (words: string) => new Set(words.trim().split(/\s+/));

const pronouns = list(`i he she it they we you`);
const indefinite = list(`nobody nothing everyone everything someone something anyone anything none somebody everybody anybody`);
const determiners = list(`the a an his her their my your our its this that these those one another each every some any no
  both all much two three four five six seven eight nine ten twenty several many few most such half neither either other`);
/** After "this", "all" and the like, these show that the word stands alone as the subject. */
const verbsAfter = list(`is are am was were be been had has have did does do would could should might must will shall can
  of meant made seemed felt came went left gave took`);
const auxiliaries = list(`is are was were had has have did does could would should might must will can`);
/** Common past tenses without -ed, which also show that a clause follows. */
const irregularPast = list(`came went rang fell rose saw heard took gave got made stood sat ran began broke woke grew knew
  thought found told said spoke struck shut set sank swung drew threw flew blew burst spread slid crept swept held caught
  brought sang shook wore won led fled met lost slept felt kept lay laid left died`);
const conjunctions = list(`and but or nor yet so then`);
const subordinators = list(`when whenever while whilst if because although though unless whereas where wherever lest`);
/** Prepositions when a thing follows, conjunctions when a clause does. */
const either = list(`before after since until till once`);
const prepositions = list(`in on at from with without into onto by of for to under beneath below above over behind beside
  between beyond through throughout toward towards across along around near outside inside within upon off out down up
  past against among amongst amid amidst during despite like unlike except atop opposite underneath via besides per
  according following alongside`);
/** "Far below", "back at", "out of": a preposition after these makes a place phrase. */
const placeLeads = list(`back far high deep just somewhere half right off away down up out close together all`);
const adverbs = list(`now here there soon still even only just also again instead perhaps maybe however meanwhile later
  afterwards afterward sometimes always never often almost too together somehow somewhere nearby yesterday today tonight
  tomorrow indeed thus therefore otherwise anyway nevertheless nonetheless first second next last back away forward ahead
  down up out off already rather quite once twice somewhat moreover furthermore hence elsewhere everywhere nowhere
  overhead downstairs upstairs outdoors indoors besides consequently accordingly`);
/** Set phrases that act as one adverb. */
const adverbPhrases = new Set(["of course", "at last", "at first", "at least", "at once", "at length", "for once",
  "after all", "in fact", "in truth", "in short", "by now", "as well", "for instance", "for example", "all at",
  "even so", "on balance"]);
const timeNouns = list(`night nights morning mornings evening evenings day days moment moments hour hours week weeks month
  months year years time second seconds minute minutes afternoon instant while winter summer autumn fall spring dawn dusk
  heartbeat heartbeats season seasons century decade fortnight`);
const timeAfter = list(`later earlier ago afterwards after before`);
const nounIng = list(`nothing something anything everything thing king ring sing bring wing string spring sling sting swing
  cling fling morning evening ceiling building darling sibling sterling lightning clothing wedding pudding herring
  shilling farthing viking during`);

/** Capitalised often enough to pass for names, but they are not people. */
const notNames = list(`monday tuesday wednesday thursday friday saturday sunday january february march april may june july
  august september october november december christmas easter english french german russian american british spanish
  italian irish scottish latin greek roman christian god lord yes no oh ah well chapter part mr mrs ms miss dr sir madam
  madame monsieur mademoiselle prof professor captain colonel general sergeant lieutenant major reverend saint st
  master doctor`);
/** Before a name these belong to it: "Mr Hale", "Old Ruth". */
const honorifics = new Set([...titleWords, ...list(`mr mrs ms miss dr st saint prof old young little poor colonel major
  reverend sergeant lieutenant madame monsieur mademoiselle`)]);

/** "Mum said": with no "my" before them these are used as names. */
const kin = list(`mom mum dad mama papa grandma grandpa`);

/** Without a character list: words the book keeps capitalising in the middle of sentences. */
export function guessNames(chapters: ProseChapter[]) {
  return new Set([...properNouns(chapters)].filter((key) => {
    const name = key.split("'")[0];
    return /^\p{L}/u.test(name) && !notNames.has(name) && !notNames.has(name.replace(/days$/, "day")) && !titleWords.has(key);
  }));
}

/**
 * The words that open a sentence about a character. From the character list when there is one, leaving
 * out the ordinary words in names such as "the old man"; otherwise guessed from the text.
 */
export function narrationNames(chapters: ProseChapter[], characters: string[] = []) {
  if (!characters.length) return guessNames(chapters);
  const uses = new Map<string, { upper: number; lower: number }>();
  for (const { prose } of chapters) {
    for (const { words } of prose.sentences) {
      for (const word of words) {
        const entry = uses.get(word.key) ?? { upper: 0, lower: 0 };
        if (/^\p{Lu}/u.test(word.text)) entry.upper++;
        else entry.lower++;
        uses.set(word.key, entry);
      }
    }
  }
  const names = new Set<string>();
  for (const character of characters) {
    const words = splitWords(character);
    for (const { text } of words) {
      const key = wordKey(text);
      const use = uses.get(key);
      if (!/^\p{Lu}/u.test(text) || glueWords.has(key) || determiners.has(key)) continue;
      // A one-word name is taken as given, even when it is also a word ("Hope").
      if (words.length > 1 && (honorifics.has(key) || notNames.has(key) || (use && use.lower > use.upper / 10))) continue;
      names.add(key);
    }
  }
  return names;
}

const capital = (word: Word) => /^\p{Lu}/u.test(word.text);
const base = (word?: Word) => word?.key.split("'")[0] ?? "";

function isName(words: Word[], index: number, names: Set<string>) {
  const word = words[index];
  return word !== undefined && capital(word) && (names.has(word.key) || names.has(base(word)));
}

const isIng = (word: Word | undefined) =>
  word !== undefined && word.key.length > 4 && /ing(?:ly)?$/.test(word.key) && !word.key.endsWith("ly") && !nounIng.has(word.key);

/** Whether a comma (or other break) follows this word. */
function commaAfter(text: string, words: Word[], index: number) {
  return /^["”’']?\s*[,;:—–]/.test(text.slice(words[index].end, words[index + 1]?.start));
}

function startsSubject(words: Word[], index: number, names: Set<string>) {
  const key = base(words[index]);
  return pronouns.has(key) || key === "there" || isName(words, index, names);
}

/** "After the bell rang" has a clause; "after the long night" does not. */
function clauseFollows(text: string, words: Word[], names: Set<string>) {
  if (words.length < 2) return false;
  if (startsSubject(words, 1, names)) return true;
  if (!determiners.has(words[1].key)) return false;
  for (let index = 2; index < Math.min(words.length, 8); index++) {
    if (commaAfter(text, words, index - 1)) return false;
    const { key } = words[index];
    if (auxiliaries.has(key) || irregularPast.has(key) || (key.length > 3 && key.endsWith("ed"))) return true;
  }
  return false;
}

/** "That night, he…" and "Two days later she…" set the time; "The night was cold" is about the night. */
function isTimePhrase(text: string, words: Word[], names: Set<string>) {
  for (let index = 0; index < Math.min(words.length, 4); index++) {
    if (!timeNouns.has(words[index].key)) continue;
    if (index > 0 && commaAfter(text, words, index - 1)) return false;
    if (timeAfter.has(words[index + 1]?.key)) return true;
    // "A while ago" aside, the first word alone ("Time, he knew") is not a phrase.
    if (index === 0) return false;
    return (index < words.length - 1 && commaAfter(text, words, index)) || startsSubject(words, index + 1, names);
  }
  return false;
}

export function classifyOpening({ text, words }: Pick<Sentence, "text" | "words">, names: Set<string>): Opening {
  const first = words[0];
  if (!first) return "other";
  const key = base(first);
  const next = words[1];
  const second = base(next);
  const comma = words.length > 1 && commaAfter(text, words, 0);
  const pair = `${key} ${second}`;

  if (pronouns.has(key)) return "pronoun";
  if (isName(words, 0, names) || (capital(first) && kin.has(key))) return "name";
  if (honorifics.has(key) && capital(first) && next && (isName(words, 1, names) ||
    (/^(?:mr|mrs|ms|miss|dr)$/.test(key) && capital(next)))) return "name";
  if (indefinite.has(key) || (key === "no" && second === "one")) return "pronoun";
  if (adverbPhrases.has(pair)) return "adverb";

  if (conjunctions.has(key)) return "conjunction";
  if (key === "for" && pronouns.has(second)) return "conjunction";

  if (subordinators.has(key)) return comma && /though|although/.test(key) ? "adverb" : "subordinate";
  if (key === "as") return /^(?:for|to)$/.test(second) ? "preposition" : "subordinate";
  if (/^(?:even|just|only)$/.test(key) && /^(?:if|though|when|as|after|before|while|because)$/.test(second)) return "subordinate";
  if (pair === "now that") return "subordinate";
  if (either.has(key)) {
    if (!comma && clauseFollows(text, words, names)) return "subordinate";
    return comma || key === "once" ? "adverb" : "preposition";
  }

  if (placeLeads.has(key) && next && !comma && prepositions.has(next.key)) return "preposition";
  if (prepositions.has(key)) {
    // "Outside, the rain…" is a place; "Down he went" is not.
    if (/^(?:down|up|out|off)$/.test(key) && (pronouns.has(second) || /^(?:came|went)$/.test(second))) return "adverb";
    return "preposition";
  }

  if ((determiners.has(key) || /^(?:next|last)$/.test(key) || timeNouns.has(key)) && isTimePhrase(text, words, names)) {
    return "preposition";
  }
  if (determiners.has(key)) {
    // "No." and "No, …" are answers.
    if (key === "no" && (comma || !next)) return "other";
    // "That's what…" stands alone, like "This was…".
    if ((key === "that" || key === "this") && /[’']s$/i.test(first.text)) return "pronoun";
    return /^(?:this|that|these|those|all|both|some|many|much|most|each|neither|either|one)$/.test(key) &&
      next && verbsAfter.has(next.key) ? "pronoun" : "determiner";
  }

  // "Walking was hard" is about walking.
  const participle = key === "not" || isAdverb(first.key) ? 1 : 0;
  if (isIng(words[participle]) && !auxiliaries.has(words[participle + 1]?.key)) return "participle";

  if (key === "there") return comma || !verbsAfter.has(next?.key ?? "") ? "adverb" : "other";
  if (adverbs.has(key) || isAdverb(first.key)) return "adverb";
  return "other";
}

/** Narration after a comma that adds an -ing clause: "She left, taking the lamp." */
export function hasIngClause({ text, words }: Pick<Sentence, "text" | "words">, names: Set<string>) {
  const afterComma = (index: number) => text.slice(words[index - 1].end, words[index].start).includes(",");
  for (let index = 2; index < words.length; index++) {
    if (words[index].quoted || !afterComma(index)) continue;
    const at = isAdverb(words[index].key) || words[index].key === "not" ? index + 1 : index;
    if (!isIng(words[at]) || isName(words, at, names)) continue;
    // A subject after a later comma means the -ing words led into the main clause.
    let leads = false;
    for (let later = at + 1; later < words.length; later++) {
      if (afterComma(later) && startsSubject(words, later, names)) leads = true;
    }
    if (!leads) return true;
  }
  return false;
}

/** ", and" or ", but" outside dialogue. The last item of a short list ("salt, rope, and tar") is left out. */
export function hasJoin({ text, words }: Pick<Sentence, "text" | "words">) {
  const commas: number[] = [];
  for (let index = 1; index < words.length; index++) {
    if (!text.slice(words[index - 1].end, words[index].start).includes(",")) continue;
    commas.push(index);
    const { key, quoted } = words[index];
    if (quoted || (key !== "and" && key !== "but")) continue;
    const previous = commas.at(-2);
    if (key === "and" && previous !== undefined && index - previous <= 3) continue;
    return true;
  }
  return false;
}

/** Nothing between the first word and the end to pause on. */
export function isUnbroken(text: string) {
  return !/[,;:()—–]|…(?=.*\p{L})|\s-{1,2}\s/u.test(text.replace(/[\s.!?…—–"”’')\]]+$/u, ""));
}

export type Construction = {
  /** Sentences that do not open inside a quote. */
  narration: number;
  openings: Record<Opening, number>;
  /** Sentences inside runs of four or more subject-first sentences. */
  inRuns: number;
  /** Sentences that open with the same word as the one just before. */
  sameWord: number;
  ing: number;
  joins: number;
  unbroken: number;
  short: number;
  medium: number;
  long: number;
  /** How often each opening word repeats the one before it. */
  repeated: Record<string, number>;
  /** One flag per run: the sentences, with the openings marked, and what stands before and after. */
  runs: Flag[];
};

/** Words of the opening to highlight: "She", "The lamp", "Mr Hale". */
function openingMark(words: Word[], opening: Opening, names: Set<string>): [number, number] {
  let last = 0;
  if (opening === "determiner" && words.length > 1) last = 1;
  if (opening === "name") while (last < 2 && isName(words, last + 1, names)) last++;
  return [words[0].start, words[last].end];
}

export function chapterConstruction(chapterId: string, prose: ProseText, names: Set<string>): Construction {
  const result: Construction = {
    narration: 0, inRuns: 0, sameWord: 0, ing: 0, joins: 0, unbroken: 0, short: 0, medium: 0, long: 0,
    openings: Object.fromEntries(openingTypes.map((type) => [type, 0])) as Record<Opening, number>,
    repeated: {}, runs: [],
  };
  const { sentences } = prose;
  const sections = new Set(prose.breaks);
  const newSection = (index: number) => index > 0 && sentences[index].paragraph !== sentences[index - 1].paragraph &&
    sections.has(sentences[index].paragraph);
  let run: { index: number; opening: Opening }[] = [];
  let previous: string | undefined;

  const close = () => {
    if (run.length >= runLength) {
      result.inRuns += run.length;
      let text = "";
      const marks: Flag["marks"] = [];
      for (const [position, { index, opening }] of run.entries()) {
        const sentence = sentences[index];
        if (position) text += sentence.paragraph === sentences[index - 1].paragraph ? " " : "\n";
        const [start, end] = openingMark(sentence.words, opening, names);
        marks.push([text.length + start, text.length + end]);
        text += sentence.text;
      }
      const first = run[0].index;
      const after = run.at(-1)!.index + 1;
      result.runs.push({
        key: flagKey(chapterId, "run", text), chapterId, type: "run", sentence: text, marks,
        terms: run.map(({ opening }) => opening),
        ...(first > 0 && !newSection(first) ? { earlier: sentences[first - 1].text } : {}),
        ...(after < sentences.length && !newSection(after) ? { later: sentences[after].text } : {}),
      });
    }
    run = [];
  };

  for (const [index, sentence] of sentences.entries()) {
    if (newSection(index)) {
      close();
      previous = undefined;
    }
    // Speech breaks the sequence: what follows it does not read as "again".
    if (!sentence.words.length || sentence.words[0].quoted) {
      close();
      previous = undefined;
      continue;
    }
    result.narration++;
    const opening = classifyOpening(sentence, names);
    result.openings[opening]++;
    const word = sentence.words[0].key;
    if (word === previous) {
      result.sameWord++;
      result.repeated[word] = (result.repeated[word] ?? 0) + 1;
    }
    previous = word;
    if (hasIngClause(sentence, names)) result.ing++;
    if (hasJoin(sentence)) result.joins++;
    if (isUnbroken(sentence.text)) result.unbroken++;
    const length = sentence.words.length;
    result[length <= shortNarration ? "short" : length < longNarration ? "medium" : "long"]++;
    if (subjectFirst.has(opening)) run.push({ index, opening });
    else close();
  }
  close();
  return result;
}

export const shapeMeasures = ["subjectFirst", "inRuns", "sameWord", "ing", "joins", "unbroken", "short", "medium", "long"] as const;
export type ShapeMeasure = (typeof shapeMeasures)[number];
/** Percentages of narration sentences. */
export type Shape = Record<ShapeMeasure, number> & { openings: Record<Opening, number> };

export function shape(parts: Construction[]): Shape {
  const sum = (value: (part: Construction) => number) => parts.reduce((total, part) => total + value(part), 0);
  const narration = sum((part) => part.narration);
  const share = (value: (part: Construction) => number) => narration ? sum(value) / narration * 100 : 0;
  const openings = Object.fromEntries(openingTypes.map((type) => [type, share((part) => part.openings[type])])) as Shape["openings"];
  return {
    openings,
    subjectFirst: openings.pronoun + openings.name + openings.determiner,
    inRuns: share((part) => part.inRuns),
    sameWord: share((part) => part.sameWord),
    ing: share((part) => part.ing),
    joins: share((part) => part.joins),
    unbroken: share((part) => part.unbroken),
    short: share((part) => part.short),
    medium: share((part) => part.medium),
    long: share((part) => part.long),
  };
}
