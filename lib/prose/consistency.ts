import { flagList, type Flag, type FlagType } from "./stats";
import type { ProseText, Sentence, Word } from "./text";
import { dialectPairs, glueWords, titleWords, variantGroups } from "./words";

export type ProseChapter = { id: string; prose: ProseText };
type Use = { chapterId: string; sentence: Sentence; start: number; end: number };

export type Inconsistency = {
  type: "spelling" | "hyphenation" | "capitalization" | "name";
  /** The forms found, most used first. */
  forms: { form: string; count: number }[];
  /** Extra caution, shown with the item. */
  note?: string;
};

export type Dialect = { verdict: "US" | "UK" | "mixed" | "unclear"; us: number; uk: number };

/** Words written with a capital in the middle of a sentence and (almost) never without: names and places. */
export function properNouns(chapters: ProseChapter[]) {
  const seen = new Map<string, { capital: number; lower: number }>();
  for (const { prose } of chapters) {
    for (const sentence of prose.sentences) {
      for (const [index, word] of sentence.words.entries()) {
        const entry = seen.get(word.key) ?? { capital: 0, lower: 0 };
        if (/^\p{Ll}/u.test(word.text)) entry.lower++;
        else if (index > 0 && isMidSentence(sentence, index)) entry.capital++;
        seen.set(word.key, entry);
      }
    }
  }
  return new Set([...seen].filter(([key, { capital, lower }]) =>
    capital >= 2 && lower <= capital / 10 && !glueWords.has(key) && !/^i'/.test(key)).map(([key]) => key));
}

/** A capital here is not explained by starting a sentence, a quote, or a clause. */
function isMidSentence(sentence: Sentence, index: number) {
  if (index === 0) return false;
  const gap = sentence.text.slice(sentence.words[index - 1].end, sentence.words[index].start);
  return /^,? ?$/.test(gap) && !/[“"‘]/.test(gap);
}

/** One edit apart: a letter changed, added, dropped, or two swapped. */
export function oneEditApart(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (a[start] === b[start]) start++;
  const rest = (word: string, from: number) => word.slice(from);
  if (a.length === b.length) {
    return rest(a, start + 1) === rest(b, start + 1) ||
      (a[start] === b[start + 1] && a[start + 1] === b[start] && rest(a, start + 2) === rest(b, start + 2));
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return rest(long, start + 1) === rest(short, start);
}

const plain = (word: string) => word.normalize("NFKD").replace(/\p{M}|['-]/gu, "");

export function checkConsistency(chapters: ProseChapter[], { names, ignored }: { names: Set<string>; ignored: Set<string> }) {
  const uses = new Map<string, Use[]>();
  const capitals = new Map<string, { upper: Use[]; lower: Use[]; written: string }>();
  const pairs = new Map<string, Use[]>();
  const record = (map: Map<string, Use[]>, key: string, use: Use) => {
    const list = map.get(key);
    if (list) list.push(use);
    else map.set(key, [use]);
  };
  const capitalised = (word?: Word) => word !== undefined && /^\p{Lu}/u.test(word.text) && word.key !== "i";

  for (const { id: chapterId, prose } of chapters) {
    for (const sentence of prose.sentences) {
      for (const [index, word] of sentence.words.entries()) {
        const use = { chapterId, sentence, start: word.start, end: word.end };
        record(uses, word.key, use);
        const next = sentence.words[index + 1];
        if (next && sentence.text.slice(word.end, next.start) === " ") {
          record(pairs, `${word.key} ${next.key}`, { ...use, end: next.end });
        }
        const lower = /^\p{Ll}/u.test(word.text);
        const upper = /^\p{Lu}\p{Ll}/u.test(word.text) && isMidSentence(sentence, index) &&
          // "North Light" is a name, not a stray capital.
          !capitalised(sentence.words[index - 1]) && !capitalised(next);
        if (!lower && !upper) continue;
        const entry = capitals.get(word.key) ?? { upper: [], lower: [], written: word.key };
        (upper ? entry.upper : entry.lower).push(use);
        capitals.set(word.key, entry);
      }
    }
  }

  const items: Inconsistency[] = [];
  const flags = new Map<string, ReturnType<typeof flagList>>();
  const flag = (type: FlagType, term: string, list: Use[]) => {
    for (const { chapterId, sentence, start, end } of list) {
      let chapter = flags.get(chapterId);
      if (!chapter) flags.set(chapterId, chapter = flagList(chapterId));
      chapter.add(type, sentence.text, term, [[start, end]]);
    }
  };
  /** Records an inconsistency between forms, flagging every use of all but the most common. */
  const report = (type: Inconsistency["type"], forms: [string, Use[]][], term: string, note?: string) => {
    forms.sort((a, b) => b[1].length - a[1].length);
    items.push({ type, forms: forms.map(([form, list]) => ({ form, count: list.length })), ...(note ? { note } : {}) });
    for (const [, list] of forms.slice(1)) flag(type, term, list);
  };
  const skip = (...words: string[]) => words.some((word) => names.has(word) || ignored.has(word));

  // US and UK spelling. The less used side is flagged.
  const dialect: Dialect = { verdict: "unclear", us: 0, uk: 0 };
  const dialectUses: [us: string, uk: string][] = [];
  for (const [us, uk] of dialectPairs) {
    if (skip(us, uk)) continue;
    // "toward" is common in both, so it does not tell the dialects apart.
    if (us !== "toward") {
      dialect.us += uses.get(us)?.length ?? 0;
      dialect.uk += uses.get(uk)?.length ?? 0;
    }
    if (uses.has(us) || uses.has(uk)) dialectUses.push([us, uk]);
  }
  const total = dialect.us + dialect.uk;
  if (total >= 4) dialect.verdict = dialect.us / total >= .8 ? "US" : dialect.uk / total >= .8 ? "UK" : "mixed";
  const mostlyUk = dialect.uk > dialect.us;
  for (const [us, uk] of dialectUses) {
    const american = uses.get(us) ?? [];
    const british = uses.get(uk) ?? [];
    const stray = mostlyUk ? american : british;
    const usual = mostlyUk ? british : american;
    const both = american.length > 0 && british.length > 0;
    // A word spelled only one way still stands out against the rest of the book.
    if (!stray.length || (!both && (dialect.verdict === "unclear" || dialect.verdict === "mixed" || us === "toward"))) continue;
    items.push({ type: "spelling", forms: [
      { form: mostlyUk ? uk : us, count: usual.length }, { form: mostlyUk ? us : uk, count: stray.length },
    ], note: both ? undefined : `${mostlyUk ? "US" : "UK"} spelling in a mostly ${mostlyUk ? "UK" : "US"} book` });
    flag("spelling", mostlyUk ? us : uk, stray);
  }

  for (const group of variantGroups) {
    if (skip(...group)) continue;
    const forms = group.map((form): [string, Use[]] => [form, (form.includes(" ") ? pairs : uses).get(form) ?? []])
      .filter(([, list]) => list.length);
    if (forms.length > 1) report("spelling", forms, forms.at(-1)![0]);
  }

  for (const [key, list] of uses) {
    const parts = key.split("-");
    if (parts.length !== 2 || parts.some((part) => part.length < 2)) continue;
    const closed = parts.join("");
    const open = parts.join(" ");
    if (skip(key, closed, ...parts)) continue;
    const forms: [string, Use[]][] = [[key, list]];
    if (uses.has(closed)) forms.push([closed, uses.get(closed)!]);
    // "a well-known man" and "he is well known" are both right, so open forms are only a hint.
    if (pairs.has(open) && parts.every((part) => part.length >= 3 && !glueWords.has(part))) forms.push([open, pairs.get(open)!]);
    if (forms.length > 1) {
      report("hyphenation", forms, key, forms.some(([form]) => form === open) ? "The spaced form may be correct" : undefined);
    }
  }

  for (const [key, { upper, lower }] of capitals) {
    if (!upper.length || !lower.length || upper.length + lower.length < 3 || key.length < 3 || glueWords.has(key) ||
        titleWords.has(key) || skip(key)) continue;
    const title = key[0].toUpperCase() + key.slice(1);
    // A word capitalised once in a hundred uses is worth a look; the common form is not flagged.
    report("capitalization", [[title, upper], [key, lower]], key);
  }

  const candidates = [...capitals].filter(([, entry]) => entry.upper.length && !entry.lower.length);
  const proper = candidates.filter(([key]) => key.length >= 4);
  const reported = new Set<string>();
  for (const [key, entry] of proper) {
    for (const [other, usual] of proper) {
      if (key === other || usual.upper.length < Math.max(3, entry.upper.length * 4) || entry.upper.length > 5) continue;
      if (key[0] !== other[0] && plain(key) !== plain(other)) continue;
      const accent = plain(key) === plain(other);
      // Plurals and adjectives ("Warden", "Wardens", "Elven") are not misspellings.
      const inflected = [key, other].some((word, index) => {
        const base = index ? key : other;
        return word.startsWith(base) && /^(?:s|n|an|es)$/.test(word.slice(base.length));
      });
      if (reported.has(key) || inflected || ignored.has(key) || (names.has(key) && !accent) ||
          !(accent || oneEditApart(key, other))) continue;
      reported.add(key);
      const written = (list: Use[]) => list[0].sentence.text.slice(list[0].start, list[0].end).replace(/[’'](?:s)?$/, "");
      items.push({ type: "name", forms: [
        { form: written(usual.upper), count: usual.upper.length }, { form: written(entry.upper), count: entry.upper.length },
      ] });
      flag("name", key, entry.upper);
    }
  }

  return {
    dialect,
    items,
    flags: [...flags.values()].flatMap((chapter): Flag[] => chapter.all()),
  };
}
