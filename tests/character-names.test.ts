import { describe, expect, it } from "vitest";
import { characterNames } from "../lib/character-names";
import { nameMatcher } from "../lib/name-matches";
import type { Manuscript } from "../lib/schema/manuscript";

const book = (names: (string | [string, string[]])[], extra: Partial<Manuscript> = {}): Manuscript => ({
  title: "T", plotlines: [], plotConnections: [], acts: [], chapters: [], scenes: [],
  characters: names.map((entry, index) => {
    const [name, aliases] = typeof entry === "string" ? [entry, undefined] : entry;
    return { id: `c${index}`, name, aliases, role: "", startingSituation: "", goal: "", pressure: "", latestState: "", turningPoints: [] };
  }),
  ...extra,
});
const added = (data: Manuscript) => data.characters.map(({ name, aliases }, index) =>
  characterNames(data).get(`c${index}`)!.slice(1 + (aliases?.length ?? 0)).join() || `${name}: -`);
const first = (name: string, extra?: Partial<Manuscript>) => characterNames(book([name], extra)).get("c0")![1];

describe("implicit first names", () => {
  it("takes the first name, or the name after titles", () => {
    expect([first("Ada Vell"), first("Sir Rolf"), first("Reverend Guard Piet"), first("Old Man Jenkins"), first("Dr. Mira Holt"),
      first("Nils van Aar"), first("Tamsin (the child)")]).toEqual(["Ada", "Rolf", "Piet", "Jenkins", "Mira", "Nils", "Tamsin"]);
  });

  it("never makes a name from titles, descriptions or possessives", () => {
    for (const name of ["The Burned Man", "A stranger", "Tobi's father", "Silas’ widow", "Village elder", "Lady Queen", "Head Nurse", "Valmont"]) {
      expect(first(name), name).toBeUndefined();
    }
  });

  it("skips the book’s own titles from the glossary", () => {
    const glossary = [{ id: "g", term: "Warden", definition: "d" }];
    expect(characterNames(book(["Grand Warden Osric", "Warden Ilse Brandt"], { glossary })).get("c0")).toContain("Osric");
    expect(first("Warden Ilse Brandt", { glossary })).toBe("Ilse");
  });

  it("only when one character could mean it", () => {
    expect(added(book(["Ada Vell", "Ada Moss"]))).toEqual(["Ada Vell: -", "Ada Moss: -"]);
    // Another character's name or alias wins, and so does a surname that is the same word.
    expect(added(book(["Bo Lark", ["Rosa", ["Bo"]]]))).toEqual(["Bo Lark: -", "Rosa: -"]);
    expect(added(book(["Reed Hollis", "Tom Reed"]))).toEqual(["Reed Hollis: -", "Tom"]);
    expect(added(book(["Tamsin", "Tamsin (the child)"]))).toEqual(["Tamsin: -", "Tamsin (the child): -"]);
    expect(added(book(["Ada Vell", "Ada's mother"]))[0]).toBe("Ada");
    expect(added(book([["Ada Vell", ["Ada"]]]))).toEqual(["Ada Vell: -"]);
  });

  it("leaves place names alone and matches the rest in prose", () => {
    const map = { locations: [{ id: "l", name: "Avalon", x: 1, y: 1 }] };
    expect(first("Avalon Gray", { map })).toBeUndefined();
    const data = book(["Ada Vell", "Sir Rolf"]);
    const matcher = nameMatcher([...characterNames(data)].map(([target, names]) => ({ target, names })));
    expect([...matcher.tokens("Ada met Rolf’s dog. Sir Rolf left Ada Vell.")].map(({ label, target }) => [label, target]))
      .toEqual([["Ada", "c0"], ["Rolf", "c1"], ["Sir Rolf", "c1"], ["Ada Vell", "c0"]]);
  });
});
