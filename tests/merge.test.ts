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

describe("nested places", () => {
  const places = (...list: { id: string; name: string; parentId?: string; type?: "city" | "inn" }[]) => ({ added: { locations: list } });
  const parentsOf = (data: Manuscript) => Object.fromEntries(data.map!.locations.map(({ id, parentId }) => [id, parentId]));

  it("drops a parent that is missing and one half of a loop, with warnings", () => {
    const { data, warnings } = layers({ author: places(
      { id: "a-lost", name: "Lost", parentId: "nowhere" },
      { id: "a-one", name: "One", parentId: "a-two" }, { id: "a-two", name: "Two", parentId: "a-one" },
      { id: "a-self", name: "Self", parentId: "a-self" }, { id: "a-ok", name: "Ok", parentId: "a-lost", type: "inn" }) });
    const parents = parentsOf(data);
    expect(parents["a-lost"]).toBeUndefined();
    expect(parents["a-self"]).toBeUndefined();
    // Breaking the loop at one place leaves the other nested inside it.
    expect([parents["a-one"], parents["a-two"]].filter(Boolean)).toHaveLength(1);
    expect(parents["a-ok"]).toBe("a-lost");
    expect(warnings.filter((warning) => warning.includes("inside a missing place"))).toHaveLength(3);
    opens(data);
  });

  it("puts what lay inside a merged location inside the one that remains", () => {
    const { data } = layers({ author: { ...places({ id: "a-city", name: "City", type: "city" }, { id: "a-town", name: "Town" },
      { id: "a-inn", name: "Inn", parentId: "a-town" }, { id: "a-hall", name: "Hall", parentId: "a-city" }),
      merged: { "location:a-town": "location:a-city" } } });
    expect(parentsOf(data)).toEqual({ quay: undefined, "a-city": undefined, "a-inn": "a-city", "a-hall": "a-city" });
    opens(data);
  });

  it("lifts what lay inside a removed location to its own parent", () => {
    const { data } = layers({ author: { ...places({ id: "a-city", name: "City" }, { id: "a-street", name: "Street", parentId: "a-city" },
      { id: "a-inn", name: "Inn", parentId: "a-street" }), removed: ["location:a-street"] } });
    expect(parentsOf(data)["a-inn"]).toBe("a-city");
    const top = layers({ author: { ...places({ id: "a-city", name: "City" }, { id: "a-inn", name: "Inn", parentId: "a-city" }),
      removed: ["location:a-city"] } });
    expect(parentsOf(top.data)["a-inn"]).toBeUndefined();
    opens(data);
  });
});

describe("generated map fields", () => {
  const map = (extra: object) => ({ map: { locations: [{ id: "quay", name: "The Quay", x: 10, y: 20, reach: 14 }], ...extra } });

  it("carries the author's seed, width and reach into the view", () => {
    const { data, warnings } = layers({ author: map({ seed: 42, widthKm: 90 }) });
    expect(data.map).toMatchObject({ seed: 42, widthKm: 90 });
    expect(data.map?.locations.find(({ id }) => id === "quay")).toMatchObject({ x: 10, y: 20, reach: 14 });
    expect(warnings).toEqual([]);
    opens(data);
  });

  it("lets the author's values win over the master's and keeps the master's when the author has none", () => {
    const own = layers({ author: map({ seed: 42 }), analysis: (analysis) => { analysis.map = { locations: [], seed: 5, widthKm: 300 }; } });
    expect(own.data.map).toMatchObject({ seed: 42, widthKm: 300 });
    const none = layers({ analysis: (analysis) => { analysis.map = { locations: [], seed: 5 }; } });
    expect(none.data.map?.seed).toBe(5);
  });

  it("keeps the reach of an added location and rejects a reach outside 0 to 100", () => {
    const { data } = layers({ author: { added: { locations: [{ id: "a-wood", name: "Wood", type: "forest", reach: 8 }] } } });
    expect(data.map?.locations.find(({ id }) => id === "a-wood")).toMatchObject({ type: "forest", reach: 8 });
    expect(authorSchema.safeParse({ schemaVersion: 2, map: { locations: [{ id: "quay", name: "Q", reach: 101 }] } }).success).toBe(false);
    expect(authorSchema.safeParse({ schemaVersion: 2, map: { widthKm: 0, locations: [] } }).success).toBe(false);
  });

  it("carries blobs like other location fields: the author's list replaces the analysis one whole", () => {
    const analysis = (data: Manuscript) => { data.map = { locations: [{ id: "quay", name: "The Quay", type: "sea", x: 1, y: 2, blobs: [{ x: 5, y: 5, reach: 4 }, { x: 8, y: 8, reach: 4 }] }] }; };
    const own = layers({ analysis, author: map({ locations: [{ id: "quay", name: "The Quay", x: 10, y: 20, blobs: [{ x: 30, y: 30, reach: 6 }] }] }) });
    expect(own.data.map?.locations[0].blobs).toEqual([{ x: 30, y: 30, reach: 6 }]);
    expect(own.warnings).toEqual([]);
    expect(layers({ analysis }).data.map?.locations[0].blobs).toHaveLength(2);
    // An emptied list hides the analysis blobs.
    expect(layers({ analysis, author: map({ locations: [{ id: "quay", name: "The Quay", x: 10, y: 20, blobs: [] }] }) }).data.map?.locations[0].blobs).toEqual([]);
    const feature = { id: "f-sea", type: "sea" as const, x: 10, y: 10, blobs: [{ x: 20, y: 20, reach: 5 }] };
    expect(layers({ author: map({ features: [feature] }) }).data.map?.features).toEqual([feature]);
    for (const blobs of [[{ x: 1, y: 1, reach: 25 }], [{ x: 101, y: 1, reach: 5 }]]) {
      expect(authorSchema.safeParse({ schemaVersion: 2, map: { locations: [{ id: "quay", name: "Q", blobs }] } }).success).toBe(false);
    }
  });

  it("layers the author's map entry over the analysis location field by field", () => {
    const analysis = (data: Manuscript) => { data.map = { locations: [{ id: "quay", name: "The Quay", aliases: ["the docks"], formerNames: ["Old Quay"], type: "port", x: 1, y: 2 }] }; };
    const placed = layers({ analysis, author: map({}) }).data.map?.locations.find(({ id }) => id === "quay");
    expect(placed).toMatchObject({ aliases: ["the docks"], formerNames: ["Old Quay"], type: "port", x: 10, y: 20, reach: 14 });
    // An entry without a position still takes the position away.
    const taken = layers({ analysis, author: { map: { locations: [{ id: "quay", name: "The Quay" }] } } }).data.map?.locations.find(({ id }) => id === "quay");
    expect(taken).toMatchObject({ aliases: ["the docks"], type: "port" });
    expect(taken?.x).toBeUndefined();
    expect(taken?.y).toBeUndefined();
  });
});

describe("unnamed features and roads", () => {
  const pond = { id: "f-pond", type: "lake", x: 30, y: 40 } as const;
  const hamlet = { id: "f-hamlet", type: "village", x: 60, y: 50 } as const;
  const quay = { id: "quay", name: "The Quay" };

  it("carries the author's features over the master's by ID, and keeps height", () => {
    const { data, warnings } = layers({
      analysis: (analysis) => { analysis.map = { locations: [], features: [pond, hamlet] }; },
      author: { map: { locations: [quay], heightKm: 250, features: [{ ...pond, x: 35, y: 45, reach: 9 }, { id: "f-wood", type: "forest", x: 5, y: 6 }] } },
    });
    expect(data.map?.heightKm).toBe(250);
    expect(data.map?.features).toEqual([{ ...pond, x: 35, y: 45, reach: 9 }, hamlet, { id: "f-wood", type: "forest", x: 5, y: 6 }]);
    expect(warnings).toEqual([]);
    opens(data);
  });

  it("leaves out a road with a missing end, and one whose location was removed", () => {
    const road = (id: string, fromId: string, toId: string) => ({ id, type: "road", fromId, toId });
    const { data, warnings } = layers({ author: { map: { locations: [quay], features: [hamlet, road("r-ok", "f-hamlet", "quay"), road("r-lost", "f-hamlet", "f-gone")] } } });
    expect(data.map?.features?.map(({ id }) => id)).toEqual(["f-hamlet", "r-ok"]);
    expect(warnings).toContain("A road on the map lost one of its ends and is not shown.");
    const removed = layers({ author: { removed: ["location:quay"], map: { locations: [quay], features: [hamlet, road("r-ok", "f-hamlet", "quay")] } } });
    expect(removed.data.map?.features?.map(({ id }) => id)).toEqual(["f-hamlet"]);
  });

  it("leaves out a master feature the author took off", () => {
    const { data } = layers({
      analysis: (analysis) => { analysis.map = { locations: [], features: [pond, hamlet] }; },
      author: { removed: ["feature:f-pond"] },
    });
    expect(data.map?.features?.map(({ id }) => id)).toEqual(["f-hamlet"]);
  });

  it("accepts only unnamed types and a road with two ends", () => {
    const at = (features: object[]) => authorSchema.safeParse({ schemaVersion: 2, map: { locations: [], features } }).success;
    expect(at([pond, { id: "r1", type: "road", fromId: "a", toId: "b" }])).toBe(true);
    expect(at([{ id: "f-x", type: "district", x: 1, y: 1 }])).toBe(false);
    expect(at([{ id: "f-x", type: "inn", x: 1, y: 1 }])).toBe(false);
    expect(at([{ id: "r1", type: "road", fromId: "a" }])).toBe(false);
    expect(at([{ id: "f-x", type: "city", x: 101, y: 1 }])).toBe(false);
  });
});

describe("re-pointed and removed chapters", () => {
  it("keeps a chapter's scenes when its file is re-pointed", () => {
    const { data, warnings, provenance } = layers({
      setup: (setup) => { setup.chapters[0].files = ["../Chapters/01 Landfall.md"]; },
      author: { overrides: { "scene:s1": { title: edit("Mine") } } },
    });
    expect(data.chapters[0]).toMatchObject({ id: "one", sourcePath: "../Chapters/01 Landfall.md" });
    expect(data.scenes.find(({ id }) => id === "s1")).toMatchObject({ chapterId: "one", title: "Mine" });
    expect(warnings).toEqual([]);
    expect(provenance.orphans).toEqual([]);
    opens(data);
  });

  it("does not bring a removed chapter back, even from another file name, and says nothing about it", () => {
    const { data, warnings, provenance } = layers({
      setup: (setup) => {
        const [gone] = setup.chapters.splice(0, 1);
        setup.removedChapters = [{ id: gone.id, title: gone.title, files: gone.files }];
        setup.excluded = [...setup.excluded, ...gone.files];
      },
      analysis: (analysis) => { analysis.chapters[0].sourcePath = "../Chapters/01 Renamed since the run.md"; },
      author: { overrides: { "scene:s1": { title: edit("Mine") }, "chapter:one": { summary: edit("Mine") } } },
    });
    expect(data.chapters.map(({ id }) => id)).toEqual(["two", "three"]);
    expect(data.scenes.map(({ id }) => id)).toEqual(["s2", "s3"]);
    expect(provenance.orphans).toEqual([]);
    // Only what pointed at the removed chapter speaks up; nothing says the chapter or its scenes are hidden.
    expect(warnings).toEqual([
      'Act "Act One" is hidden because its chapter range no longer exists.',
      'Plotline "The debt" had beats for missing or repeated scenes.',
      'Plotline "The debt" had its start or resolution beat adjusted.',
    ]);
    opens(data);
  });
});
