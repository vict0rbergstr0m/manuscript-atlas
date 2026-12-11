import { describe, expect, it } from "vitest";
import { analyzeBook, repeatedPhrases, type BookInput } from "../lib/prose/book";
import { oneEditApart } from "../lib/prose/consistency";
import { findPassive, syllables } from "../lib/prose/stats";
import { parseChapters, parseProse, proseParagraphs, quoteStyle, splitSentences, splitWords, wordKey } from "../lib/prose/text";

const book = (texts: string[], extra: Partial<BookInput> = {}) => analyzeBook({
  chapters: texts.map((text, index) => ({ id: `c${index + 1}`, markdowns: [text] })),
  names: [], watch: [], ignored: [], ...extra,
});
const one = (text: string, extra: Partial<BookInput> = {}) => book([text], extra).chapters[0];
const flagged = (chapter: ReturnType<typeof one>, type: string) => chapter.flags.filter((flag) => flag.type === type)
  .flatMap((flag) => flag.marks.map(([start, end]) => flag.sentence.slice(start, end)));
const words = (text: string) => splitWords(text).map((word) => ({ ...word, key: wordKey(word.text), quoted: false }));

describe("text", () => {
  it("keeps Obsidian line breaks and indented lines as paragraphs, and leaves out comments and headings", () => {
    expect(proseParagraphs("# Title\n\nOne line.\nAnother line.\n\tIndented one. %% note %%\n\nHard\nwrapped."))
      .toEqual(["One line.", "Another line.", "Indented one.", "Hard wrapped."]);
  });

  it("does not split after abbreviations or before a lower case continuation", () => {
    const text = "“Run!” she said. Dr. Hale saw J. Reed. “Why?” he asked.";
    expect(splitSentences(text).map(({ start, end }) => text.slice(start, end).trim()))
      .toEqual(["“Run!” she said.", "Dr. Hale saw J. Reed.", "“Why?” he asked."]);
  });

  it("joins hyphenated words and matches both apostrophes", () => {
    expect(splitWords("A well-known man's hat isn’t new.").map(({ text }) => wordKey(text)))
      .toEqual(["a", "well-known", "man", "hat", "isn't", "new"]);
  });

  it.each([
    ["curly", "“Go now,” she said."],
    ["straight", '"Go now," she said.'],
    ["single", "‘Go now,’ she said."],
  ])("finds dialogue in %s quotes", (_name, text) => {
    const prose = parseProse([text], quoteStyle([text]));
    expect(prose.sentences[0].words.map(({ quoted }) => quoted)).toEqual([true, true, false, false]);
  });

  it("does not close single-quoted speech at a possessive", () => {
    const prose = parseProse(["‘The pilots’ hall is shut,’ he said."], "single");
    expect(prose.sentences[0].words.filter(({ quoted }) => quoted)).toHaveLength(5);
  });
});

describe("statistics", () => {
  it("measures sentence and paragraph length variety", () => {
    const chapter = one("One two three. One two three four five six seven eight nine ten eleven.\n\nOne two three.");
    expect(chapter.lengths).toEqual([3, 11, 3]);
    expect(chapter.sentences).toMatchObject({ count: 3, median: 3, longest: 11 });
    expect(chapter.sentences.deviation).toBeCloseTo(3.77, 1);
    expect(chapter.paragraphs).toMatchObject({ count: 2, mean: 8.5 });
  });

  it("measures dialogue share and tags", () => {
    const chapter = one("“Stop there,” she said.\n\n“Why should I,” he muttered darkly.\n\n“Fine,” said Tom.\n\nThe so-called “truth” was out.");
    expect(chapter.dialogue).toBeCloseTo(6 / chapter.words * 100 + 1 / chapter.words * 100, 1);
    expect(chapter.tags).toMatchObject({ quotes: 3, tagged: 3, withAdverb: 1, verbs: { said: 2, muttered: 1 } });
    expect(flagged(chapter, "tag")).toEqual(["muttered", "darkly"]);
  });

  it("counts adverbs but not other -ly words", () => {
    const chapter = one("The family slowly ate the jelly quietly.");
    expect(flagged(chapter, "adverb")).toEqual(["slowly", "quietly"]);
    expect(chapter.rates.adverb).toBeCloseTo(2 / 7 * 1000);
  });

  it("estimates passive voice", () => {
    const found = (text: string) => findPassive(words(text)).map(({ first, last }) => last - first);
    expect(found("The door was quietly opened.")).toEqual([2]);
    expect(found("It had been taken.")).toEqual([1]);
    expect(found("She was tired and he was running.")).toEqual([]);
  });

  it("finds filler and filter words in narration only", () => {
    const chapter = one("She just kind of saw the boat. “I just saw it,” he said. What kind of man could see that? The thought was new.");
    expect(flagged(chapter, "filler")).toEqual(["just", "kind of"]);
    expect(flagged(chapter, "filter")).toEqual(["saw", "could see"]);
  });

  it("counts sensory words by sense", () => {
    const chapter = one("The cold hall smelled of salt. A bell chimed in the dark.");
    expect(chapter.sensoryExamples.flatMap(({ terms }) => terms)).toEqual(["cold", "smelled", "salt", "chimed", "dark"]);
    expect(chapter.sensory.smell).toBeCloseTo(1000 / chapter.words);
  });

  it("finds echoes, skipping names and ignored words", () => {
    const text = "The lantern swung. Mara raised the lantern toward Mara's ledger. The ledger closed.";
    const chapter = one(text, { names: ["Mara Venn"] });
    expect(chapter.flags.filter(({ type }) => type === "echo").map(({ terms, earlier }) => [terms[0], earlier]))
      .toEqual([["lantern", "The lantern swung."], ["ledger", "Mara raised the lantern toward Mara's ledger."]]);
    expect(one(text, { names: ["Mara", "ledger"], ignored: ["lantern"] }).counts.echo).toBe(0);
  });

  it("lists repeated phrases without their shorter parts", () => {
    const texts = parseChapters([["He shook his head. She shook his head. Then he shook his head."]]);
    expect(repeatedPhrases(texts, new Set(), new Set(), 3)).toEqual([{ phrase: "shook his head", count: 3 }]);
  });

  it("finds watch words and phrases, with either apostrophe", () => {
    const chapter = one("Suddenly it can’t be. A beat passed.", { watch: ["suddenly", "can't", "a beat", "beats"] });
    expect(flagged(chapter, "watch")).toEqual(["Suddenly", "can’t", "A beat"]);
    expect(chapter.counts.watch).toBe(3);
  });

  it("finds words a chapter uses far more than the rest of the book", () => {
    const filler = "The boat crossed the harbor under a grey sky while people waited. ".repeat(20);
    const result = book([`${filler}${"A moose stood. ".repeat(8)}`, filler, filler]);
    expect(result.chapters[0].overused.map(({ word }) => word)).toEqual(["moose"]);
    expect(result.chapters[1].overused).toEqual([]);
  });

  it("marks sticky and very long sentences", () => {
    const chapter = one(`It was all that he could do to get out of it. Waves hammered granite pilings, drenching nets, crates, barrels, sailors, gulls and ropes. ${"stone ".repeat(41)}.`);
    expect(chapter.counts).toMatchObject({ sticky: 1, long: 1 });
  });

  it("estimates readability from syllables", () => {
    expect(["cat", "table", "reading", "yesterday"].map(syllables)).toEqual([1, 2, 2, 3]);
    expect(one("The cat sat. The dog ran.").readability.ease).toBeGreaterThan(90);
    expect(one("Institutional considerations necessitated comprehensive administrative reorganization.").readability.grade).toBeGreaterThan(15);
  });

  it("compares each chapter with the book median", () => {
    const result = book(["He ran slowly.", "He ran.", "She quickly, quietly left."]);
    expect(result.medians.rates.adverb).toBeCloseTo(1000 / 3);
  });
});

describe("consistency", () => {
  const items = (text: string, extra: Partial<BookInput> = {}) => book([text], extra).inconsistencies
    .map(({ type, forms }) => [type, forms.map(({ form }) => form)]);

  it("detects US or UK spelling and flags the strays", () => {
    const us = book(["The color of the harbor was gray. The neighbor knew the colour."]);
    expect(us.dialect.verdict).toBe("US");
    expect(us.inconsistencies).toMatchObject([{ type: "spelling", forms: [{ form: "color" }, { form: "colour" }] }]);
    expect(us.chapters[0].flags.filter(({ type }) => type === "spelling")).toHaveLength(1);
    expect(book(["The colour of the harbour was grey. The neighbour waved."]).dialect.verdict).toBe("UK");
  });

  it("finds variant spellings and hyphenation", () => {
    expect(items("Okay, okay. It was ok. They met to-night, and again tonight."))
      .toEqual([["spelling", ["okay", "ok"]], ["hyphenation", ["to-night", "tonight"]]]);
  });

  it("finds mixed capitals, except for names and ignored words", () => {
    const text = "They saw the Tower. He left the tower. We climbed the tower.";
    expect(items(text)).toEqual([["capitalization", ["tower", "Tower"]]]);
    expect(items(text, { names: ["Tower"] })).toEqual([]);
    expect(items(text, { ignored: ["tower"] })).toEqual([]);
  });

  it("finds a misspelled name even without an analysis", () => {
    expect(oneEditApart("gabriel", "garbeil")).toBe(false);
    expect(oneEditApart("gabriel", "gabirel")).toBe(true);
    const text = `${"We met Gabriel there. ".repeat(5)}We lost Gabirel. The Wardens saw a Warden near the Warden and the Warden.`;
    expect(items(text)).toEqual([["name", ["Gabriel", "Gabirel"]]]);
    expect(items(text, { names: ["Gabirel"] })).toEqual([]);
  });
});

describe("flags", () => {
  it("keys a flag by chapter, type and sentence, so edits elsewhere keep it", () => {
    const before = one("He ran slowly. The end.");
    const after = one("A new opening line.\n\nHe ran slowly. The end.");
    expect(after.flags[0].key).toBe(before.flags[0].key);
    expect(before.flags[0].key).toMatch(/^c1:adverb:[0-9a-f]{16}$/);
    expect(one("He walked slowly.").flags[0].key).not.toBe(before.flags[0].key);
  });

  it("reuses the cached result until the text or word lists change", () => {
    const first = book(["He ran slowly."]);
    expect(book(["He ran slowly."])).toBe(first);
    expect(book(["He ran slowly."], { ignored: ["slowly"] })).not.toBe(first);
    expect(book(["He ran slowly."], { ignored: ["slowly"] }).chapters[0].counts.adverb).toBe(0);
  });
});
