import { describe, expect, it } from "vitest";
import { analysisSchema, authorSchema, setupSchema, type Author, type Setup } from "../lib/schema/layers";
import { validateManuscript, type Manuscript } from "../lib/schema/manuscript";
import { merge } from "../lib/schema/merge";
import { buildUpgrade } from "../lib/schema/upgrade";
import { bookV1, folder } from "./fixtures";

function layers(change: { author?: object; setup?: (setup: Setup) => void; analysis?: (analysis: Manuscript) => void } = {}) {
  const built = buildUpgrade(bookV1() as Manuscript, folder, { picks: {}, protect: false });
  change.setup?.(built.setup);
  const analysis = analysisSchema.parse(built.analysis);
  change.analysis?.(analysis);
  const author: Author = authorSchema.parse({ ...built.author, ...change.author });
  return merge(setupSchema.parse(built.setup), analysis, author);
}
const edit = (value: unknown, aiWas: unknown = null) => ({ value, aiWas });
const opens = (data: Manuscript) => expect(validateManuscript(data).issues).toBeUndefined();

describe("merge precedence", () => {
  it("shows an untouched upgraded project as before, with category names", () => {
    const { data, warnings, provenance } = layers();
    const before = validateManuscript(bookV1()).data!;
    before.plotlines[1].category = "Main Story";
    expect(data).toEqual(before);
    expect(warnings).toEqual([]);
    expect(provenance.orphans).toEqual([]);
  });

  it("lets author and setup values win and flags AI changes since the edit", () => {
    const { data, provenance } = layers({
      setup: (setup) => {
        setup.title = "My title";
        setup.chapters[0].title = "Landfall";
        setup.chapters[2].files = ["../Chapters/03 Ebb.md"];
      },
      author: {
        overrides: {
          "character:ada": { role: edit("Clerk", ""), goal: edit("Leave", "Old goal") },
          "plot:debt": { category: edit(null, "main-story") },
        },
        placeDetails: { "map-quay": { description: "Dry stones." } },
      },
      analysis: (analysis) => {
        analysis.characters[0].goal = "New AI goal";
        analysis.placeDetails = { "map-quay": { description: "AI words." } };
      },
    });
    expect(data.title).toBe("My title");
    expect(data.chapters[0].title).toBe("Landfall");
    expect(data.chapters[2].sourcePath).toBe("../Chapters/03 Ebb.md");
    expect(data.characters[0]).toMatchObject({ role: "Clerk", goal: "Leave" });
    expect(data.plotlines[0].category).toBeUndefined();
    expect(data.placeDetails?.["map-quay"].description).toBe("Dry stones.");
    expect(provenance.records["character:ada"].fields.role.conflict).toBe(false);
    expect(provenance.records["character:ada"].fields.goal).toEqual({ aiValue: "New AI goal", conflict: true });
    opens(data);
  });

  it("follows setup order and keeps chapters the AI added", () => {
    const { data, warnings } = layers({
      analysis: (analysis) => analysis.chapters.splice(1, 0, { id: "new", title: "New chapter", summary: "" }),
    });
    expect(data.chapters.map(({ id }) => id)).toEqual(["one", "new", "two", "three"]);
    expect(warnings).toContain('Chapter "New chapter" is in the analysis but not in your chapter list.');
    opens(data);
  });

  it("keeps edits whose record is gone and reports them", () => {
    const { data, provenance, warnings } = layers({ author: { overrides: { "character:cy": { role: edit("Pilot") } } } });
    expect(provenance.orphans).toEqual([{ key: "character:cy", fields: ["role"] }]);
    expect(warnings).toHaveLength(1);
    expect(data.characters).toHaveLength(2);
  });

  it("ignores an edit that no longer fits the data", () => {
    const { data, warnings } = layers({ author: { overrides: { "character:ada": { name: edit("") } } } });
    expect(data.characters[0].name).toBe("Ada");
    expect(warnings).toHaveLength(1);
    opens(data);
  });
});

describe("merge records", () => {
  const added = {
    characters: [{ id: "a-cy", name: "Cy" }], locations: [], objects: [], threads: [],
    glossary: [{ id: "ledger", term: "Salt ledger", definition: "My definition." }],
  };

  it("adds author records and replaces an AI record with the same ID", () => {
    const { data, provenance } = layers({ author: { added } });
    expect(data.characters.map(({ id }) => id)).toEqual(["ada", "bo", "a-cy"]);
    expect(data.glossary).toEqual([{ id: "ledger", term: "Salt ledger", definition: "My definition." }]);
    expect(provenance.records["character:a-cy"].source).toBe("author");
    opens(data);
  });

  it("removes records and prunes what pointed at them", () => {
    const { data, warnings } = layers({ author: { removed: ["character:bo", "scene:s1"] } });
    expect(data.characters.map(({ id }) => id)).toEqual(["ada"]);
    expect(data.scenes.map(({ id, characterIds }) => [id, characterIds])).toEqual([["s2", ["ada"]], ["s3", []]]);
    expect(data.chapters[0].characterLocations).toEqual({});
    // The next beat becomes the start.
    expect(data.plotlines[0].beats.map(({ kind }) => kind)).toEqual(["start", "resolution"]);
    expect(warnings.length).toBeGreaterThan(0);
    opens(data);
  });

  it("merges one character into another", () => {
    const { data } = layers({ author: { merged: { "character:bo": "character:ada" } } });
    expect(data.characters).toHaveLength(1);
    expect(data.characters[0].aliases).toEqual(["Bo"]);
    expect(data.scenes[1].characterIds).toEqual(["ada"]);
    expect(data.scenes[2].characterIds).toEqual(["ada"]);
    expect(data.chapters[0].characterLocations).toEqual({ ada: { status: "at", locationId: "quay" } });
    opens(data);
  });

  it("keeps both records when a merge target is missing", () => {
    const { data, warnings } = layers({ author: { merged: { "character:bo": "character:gone" } } });
    expect(data.characters).toHaveLength(2);
    expect(warnings).toHaveLength(1);
  });

  it("opens a project with broken references", () => {
    const { data, warnings } = layers({
      analysis: (analysis) => {
        analysis.scenes[0].povId = "nobody";
        analysis.scenes[1].locationId = "nowhere";
        analysis.glossary![0].visibleFromChapterId = "gone";
        analysis.acts.push({ id: "act-2", title: "Overlap", startChapterId: "two", endChapterId: "two" });
        analysis.characters[0].turningPoints[0].sceneId = "gone";
        analysis.plotlines[1].beats = [{ sceneId: "gone", kind: "start", summary: "Lost." }];
        analysis.plotConnections.push({ kind: "merge", sceneId: "s3", sourcePlotId: "debt", targetPlotId: "ghost", summary: "?" });
      },
    });
    expect(data.glossary![0].visibleFromChapterId).toBe("three");
    expect(data.plotlines.map(({ id }) => id)).toEqual(["debt"]);
    expect(data.plotConnections).toEqual([]);
    expect(warnings.length).toBeGreaterThan(5);
    opens(data);
  });
});
