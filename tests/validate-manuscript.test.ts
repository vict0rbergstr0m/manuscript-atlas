import { describe, expect, it } from "vitest";
import demo from "../examples/lantern-archive.json";
import { validateManuscript } from "../lib/schema/manuscript";
import { notesSchema } from "../lib/schema/notes";

const chapter = (id: string) => ({ id, title: `Chapter ${id}`, summary: "" });
const scene = (id: string, chapterId: string) =>
  ({ id, chapterId, title: `Scene ${id}`, characterIds: ["ada"], goal: "", change: "", readerNote: "" });
const character = {
  id: "ada", name: "Ada", role: "", startingSituation: "", goal: "", pressure: "", latestState: "", turningPoints: [],
};
const fixture = () => ({
  title: "Made-up book",
  chapters: [chapter("one"), chapter("two")],
  scenes: [scene("s1", "one"), scene("s2", "two")],
  characters: [character],
});
const messages = (input: unknown) => (validateManuscript(input).issues ?? []).map(({ message }) => message);
const beat = (sceneId: string, kind: string) => ({ sceneId, kind, summary: "Something happens." });

describe("validateManuscript", () => {
  it("accepts the landmark types of a city in a master", () => {
    const map = { locations: [{ id: "vell", name: "Vell", type: "city" }, ...["castle", "temple", "market", "harbour", "park", "gate"].map((type) => ({ id: `in-${type}`, name: type, type, parentId: "vell", reach: 6 }))] };
    expect(validateManuscript({ ...fixture(), map }).issues).toBeUndefined();
    expect(validateManuscript({ ...fixture(), map: { locations: [{ id: "x", name: "X", type: "fort" }] } }).issues).toBeDefined();
  });

  it("accepts a valid manuscript and the bundled demo", () => {
    expect(validateManuscript(fixture()).data?.plotlines).toEqual([]);
    expect(validateManuscript(demo).issues).toBeUndefined();
  });

  it("reports every shape issue with its path", () => {
    const input = { ...fixture(), title: "", chapters: [{ id: "bad id", title: "One", summary: 3 }] };
    expect(validateManuscript(input).issues?.map(({ path }) => path))
      .toEqual(["title", "chapters.0.id", "chapters.0.summary"]);
  });

  it("reports every broken reference, in the order the app shows them", () => {
    const input = {
      ...fixture(),
      acts: [{ id: "a1", title: "Act", startChapterId: "two", endChapterId: "one" },
        { id: "a2", title: "Other", startChapterId: "one", endChapterId: "missing" }],
      scenes: [{ ...scene("s1", "one"), povId: "nobody" }, { ...scene("s2", "gone"), locationId: "nowhere" }],
      characters: [{ ...character, turningPoints: [{ sceneId: "s9", description: "" }] }],
    };
    expect(messages(input)).toEqual([
      'Act "Act" ends before it starts.',
      'Act "Other" references an unknown chapter.',
      'Scene "Scene s1" references an unknown character.',
      'Scene "Scene s2" references an unknown map location.',
      'Scene "Scene s2" references an unknown chapter.',
      'A turning point for "Ada" references an unknown scene.',
    ]);
  });

  it("reports an act overlap once", () => {
    const act = (id: string, title: string) => ({ id, title, startChapterId: "one", endChapterId: "two" });
    expect(messages({ ...fixture(), acts: [act("a1", "First"), act("a2", "Second")] }))
      .toEqual(['Acts "First" and "Second" overlap.']);
  });

  it("reports problems across several plotlines and connections without crashing", () => {
    const input = {
      ...fixture(),
      plotlines: [
        { id: "p1", title: "Lost", beats: [beat("s9", "start")] },
        { id: "p2", title: "Late", beats: [beat("s1", "development")] },
      ],
      plotConnections: [
        { kind: "merge", sceneId: "s1", sourcePlotId: "ghost", targetPlotId: "phantom", summary: "Join." },
        { kind: "crossover", sceneId: "s9", plotIds: ["p1", "p2"], summary: "Meet." },
      ],
    };
    expect(messages(input)).toEqual([
      '"Lost" references an unknown scene.',
      '"Late" must have one start beat at its first scene.',
      'A plot connection references an unknown plotline "ghost".',
      'A plot connection references an unknown plotline "phantom".',
      "A plot connection references an unknown scene.",
    ]);
  });
});

describe("notesSchema", () => {
  it("reports every invalid note field", () => {
    const result = notesSchema.safeParse([{ id: "", targetType: "chapter", targetId: "one", title: "", body: "", status: "later", revision: "r" }]);
    expect(result.error?.issues.map(({ path }) => path.join("."))).toEqual(["0.id", "0.status"]);
  });
});
