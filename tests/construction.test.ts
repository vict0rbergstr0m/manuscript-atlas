import { describe, expect, it } from "vitest";
import { analyzeBook } from "../lib/prose/book";
import { classifyOpening, guessNames, hasIngClause, hasJoin, isUnbroken, narrationNames, type Opening } from "../lib/prose/construction";
import { measureStyle, styleSchema } from "../lib/prose/style";
import { parseProse, quoteStyle } from "../lib/prose/text";

// All text here is made up.
const prose = (paragraphs: string[]) => ({ hash: "", ...parseProse(paragraphs, quoteStyle(paragraphs)) });
const sentence = (text: string) => prose([text]).sentences[0];
const names = new Set(["mara", "ivo", "hale"]);
const book = (text: string, characters: string[] = []) => analyzeBook({
  chapters: [{ id: "c1", markdowns: [text] }], names: characters, characters, watch: [], ignored: [],
});

describe("sentence openings", () => {
  it.each<[Opening, string[]]>([
    ["pronoun", ["She waited.", "He'd gone.", "It was late.", "Nothing moved.", "That’s what he said.", "This was new."]],
    ["name", ["Mara waited.", "Ivo's boat leaked.", "Mr. Hale sat down.", "Old Ivo laughed.", "Mum said no."]],
    ["determiner", ["The door shut.", "A gull cried.", "His hands shook.", "Another lamp went out.", "The night was cold.", "No sound came."]],
    ["conjunction", ["And the tide rose.", "But nobody came.", "Then she left.", "So it began."]],
    ["preposition", ["In the hall a clock ticked.", "Beside the pier, boats knocked.", "That night, he stayed.",
      "Two days later she wrote.", "After the long night, they slept.", "Far below, the river ran.", "Outside, rain fell."]],
    ["subordinate", ["As she turned, the glass fell.", "When the bell rang, they stood.", "If he knew, he hid it.",
      "After the bell rang, they stood.", "Before she could speak, Ivo left.", "Even though it hurt, she smiled."]],
    ["participle", ["Turning the key, she listened.", "Not waiting for an answer, he left.", "Slowly rising, the moon cleared the hill."]],
    ["adverb", ["Slowly the lid opened.", "Suddenly, it stopped.", "Of course he knew.", "Once, the place had been busy.", "Still, nobody spoke."]],
    ["other", ["Rain fell.", "There was nothing left.", "What did it matter?", "Morning came.", "No.", "Walking was hard."]],
  ])("sorts %s openings", (opening, texts) => {
    expect(texts.map((text) => [text, classifyOpening(sentence(text), names)])).toEqual(texts.map((text) => [text, opening]));
  });

  it("finds -ing clauses, joins and sentences with no pause", () => {
    expect(["She left, taking the lamp.", "He sat, quietly watching.", "Taking the lamp, she left.", "She had a ring, nothing more.",
      "After a while, nodding, he left."].map((text) => hasIngClause(sentence(text), names))).toEqual([true, true, false, false, false]);
    expect(["She called, and nobody came.", "He tried, but it stuck.", "They brought salt, rope, and tar.", "Salt and rope.",
      "“No,” she said."].map((text) => hasJoin(sentence(text)))).toEqual([true, true, false, false, false]);
    expect(["The gate was shut…", "Dr. Hale sat down.", "The gate, rusted, was shut.", "It was shut—again."].map(isUnbroken))
      .toEqual([true, true, false, false]);
  });
});

describe("names", () => {
  const text = [
    "The ferry belonged to Corwen and to nobody else. Everyone said Corwen was mad.",
    "On Monday the old man met Corwen again. They agreed that on Monday the man would pay.",
    "Hope was all that the man had, and little hope at that.",
  ];
  const chapters = [{ id: "c1", prose: prose(text) }];

  it("guesses names from recurring capitals in mid sentence, not days", () => {
    expect([...guessNames(chapters)]).toEqual(["corwen"]);
  });

  it("uses the character list, without the ordinary words in a name", () => {
    expect([...narrationNames(chapters, ["The Old Man", "Corwen Ashby", "Hope"])].sort()).toEqual(["ashby", "corwen", "hope"]);
    expect([...narrationNames(chapters, [])]).toEqual(["corwen"]);
  });
});

describe("runs", () => {
  const four = "She stood. The lamp flickered. Mara reached for it. Her hand shook.";

  it("lists four subject-first sentences in a row with the openings marked and what surrounds them", () => {
    const chapter = book(`Outside, rain fell.\n\n${four} In the dark, nothing moved.`, ["Mara"]).chapters[0];
    const [run, ...rest] = chapter.construction.runs;
    expect(rest).toHaveLength(0);
    expect(run).toMatchObject({ type: "run", sentence: four, earlier: "Outside, rain fell.", later: "In the dark, nothing moved." });
    expect(run.marks.map(([start, end]) => run.sentence.slice(start, end))).toEqual(["She", "The lamp", "Mara", "Her hand"]);
    expect(run.terms).toEqual(["pronoun", "determiner", "name", "determiner"]);
    expect(run.key).toMatch(/^c1:run:[0-9a-f]{16}$/);
    expect(chapter.flags).toContain(run);
    expect(chapter.shape.inRuns).toBeCloseTo(4 / 6 * 100);
    // The key follows the run's own text.
    expect(book(`Later, a new first line.\n\n${four}`, ["Mara"]).chapters[0].construction.runs[0].key).toBe(run.key);
  });

  it("ends a run at speech, a scene break, or another kind of opening", () => {
    const broken = [
      "She stood. The lamp flickered. “Stop,” she said. Mara reached for it. Her hand shook.",
      "She stood. The lamp flickered.\n\n***\n\nMara reached for it. Her hand shook.",
      "She stood. The lamp flickered. Then it died. Her hand shook. He swore.",
    ];
    for (const text of broken) expect(book(text, ["Mara"]).chapters[0].construction.runs).toEqual([]);
    expect(book("She stood. The lamp flickered.\n\nMara reached for it.\n\nHer hand shook.", ["Mara"])
      .chapters[0].construction.runs).toHaveLength(1);
  });

  it.each([
    ["curly", "“We go. We stay,” said Ivo. He left. He ran. He hid."],
    ["straight", '"We go. We stay," said Ivo. He left. He ran. He hid.'],
    ["single", "‘We go. We stay,’ said Ivo. He left. He ran. He hid."],
  ])("counts narration only, with %s quotes", (_name, text) => {
    const chapter = book(text, ["Ivo"]).chapters[0];
    expect(chapter.construction.narration).toBe(3);
    expect(chapter.construction.sameWord).toBe(2);
    expect(chapter.construction.runs).toEqual([]);
  });
});

describe("construction figures", () => {
  it("gives chapter, book and median figures, and measures them for comparisons", () => {
    const result = analyzeBook({
      chapters: [
        { id: "a", markdowns: ["She sat. He stood."] },
        { id: "b", markdowns: ["In the end, nobody who had been there that long winter would say what they saw. It was done."] },
      ],
      names: [], watch: [], ignored: ["she"],
    });
    expect(result.shape.subjectFirst).toBe(75);
    expect(result.chapters[0].shape).toMatchObject({ subjectFirst: 100, short: 100 });
    expect(result.chapters[1].shape).toMatchObject({ subjectFirst: 50, medium: 50, short: 50 });
    expect(result.medians.shape.subjectFirst).toBe(75);

    const numbers = measureStyle([["She sat. He stood. The end came. A bell rang."]]);
    expect(numbers.shape).toMatchObject({ subjectFirst: 100, inRuns: 100, openings: { pronoun: 50, determiner: 50 } });
    // Books added before this was measured stay readable.
    const { shape: _, ...old } = numbers;
    expect(styleSchema.parse(old).shape).toBeUndefined();
  });
});
