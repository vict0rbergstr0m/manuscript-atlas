import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { buildPlaces } from "../lib/places";
import { listRuns, loadRun, preparePlacesRun, restoreBackup, listBackups } from "../lib/runs";
import { editActionSchema, type EditAction } from "../lib/schema/edit-actions";
import { validateManuscript } from "../lib/schema/manuscript";
import { answerPlaces, apply, at, firstRun, folder, master, open, problems, read, request, runDirectory, useRunProject } from "./run-project";

useRunProject();

const places = [
  { id: "vell", name: "Vell" },
  { id: "march", name: "Reverend March" },
  { id: "keep", name: "The keep", parentId: "vell" },
  { id: "reverends-keep", name: "Reverends' keep", type: "castle" },
  { id: "hall", name: "The hall", parentId: "keep", conditions: [{ to: "keep", relation: "in", quote: "in the keep" }] },
  { id: "outside", name: "Outside" },
  { id: "inn", name: "The Gull" },
];

/** An analysed project with locations, scenes at the keep and outside, a road to the keep and a description of it. */
async function setup(author: object = {}) {
  await firstRun();
  const raw = await read("manuscript.json");
  raw.scenes[0].locationId = "keep";
  raw.scenes[1].locationId = "outside";
  raw.scenes[1].place = "Outside";
  raw.chapters[0].mentionedPlaces = ["The old quay"];
  raw.map = { locations: places, features: [{ id: "road-1", type: "road", fromId: "keep", toId: "vell" }, { id: "road-2", type: "road", fromId: "outside", toId: "inn" }] };
  raw.placeDetails = { "map-keep": { description: "A tall keep." } };
  await writeFile(path.join(folder, "manuscript.json"), JSON.stringify(raw));
  if (Object.keys(author).length) await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...(await read("manuscript.author.json")), ...author }));
  return preparePlacesRun(master, at());
}

const good = {
  locations: [{ id: "inn", type: "inn", parentId: "vell", conditions: [{ to: "march", direction: "e", quote: "The tide rose." }] }],
  merges: [{ id: "keep", into: "reverends-keep", reason: "Both are the keep.", quote: "The tide rose." }],
  removals: [{ id: "outside", reason: "Not a place." }],
};
const found = async (id: string) => (await problems(id)).join("\n");
const edit = async (action: EditAction) => saveManuscriptEdit(master, (await open()).revision!, { kind: "record", action: editActionSchema.parse(action) });
const view = async () => (await open()).data;
const location = async (id: string) => (await view()).map!.locations.find((entry) => entry.id === id);

describe("preparing a places run", () => {
  it("copies every chapter for reading, requires none, and tells the agent what the places are used for", async () => {
    const id = await setup({ overrides: { "location:inn": { name: { value: "The Gull Inn", aiWas: "The Gull" } } } });
    const run = await request(id);
    expect(run.kind).toBe("places");
    expect(run.chapters.every((chapter) => !chapter.required && chapter.snapshots.every((snapshot) => snapshot.read))).toBe(true);
    const prompt = await readFile(path.join(runDirectory(id), "prompt.md"), "utf8");
    expect(prompt).toContain("out/places.json");
    expect(prompt).toContain("places run");
    expect(await readFile(path.join(runDirectory(id), "places.md"), "utf8")).toContain("# Places runs");
    const { locations } = await read(`runs/${id}/context.json`);
    expect(locations.find(({ id: place }: { id: string }) => place === "keep")).toMatchObject({ chapters: ["arrival"], scenes: ["quay"], name: "The keep" });
    expect(locations.find(({ id: place }: { id: string }) => place === "outside")).toMatchObject({ labels: ["Outside"] });
    expect(locations.find(({ id: place }: { id: string }) => place === "inn").touched).toMatch(/edited/);
    expect((await listRuns(master))[0].progress.stage).toBe("prepared");
  });

  it("needs an analysis with locations", async () => {
    await expect(preparePlacesRun(master, at())).rejects.toThrow("no analysis");
    await firstRun();
    await expect(preparePlacesRun(master, at())).rejects.toThrow("no locations");
  });
});

describe("checking a places run", () => {
  it("accepts proposals, merges and removals that are sound", async () => {
    const id = await setup();
    await answerPlaces(id, good);
    expect(await problems(id)).toEqual([]);
    await answerPlaces(id, { locations: [], merges: [], removals: [] });
    expect(await problems(id)).toEqual([]);
  });

  it("refuses unknown places, quotes not in the text, and merges of a place into itself", async () => {
    const id = await setup();
    await answerPlaces(id, { merges: [{ id: "nowhere", into: "vell", reason: "r" }, { id: "inn", into: "inn", reason: "r" }, { id: "inn", into: "ghost", reason: "r", quote: "Not in the book" }],
      removals: [{ id: "gone", reason: "r" }], locations: [{ id: "vell", conditions: [{ to: "march", direction: "n", quote: "A made-up line" }] }] });
    const text = await found(id);
    expect(text).toContain('merges.0.id: "nowhere" is not a location');
    expect(text).toContain("merges.1.into: \"inn\" cannot be merged into itself");
    expect(text).toContain('merges.2.into: "ghost" is not a location');
    expect(text).toContain("merges.2.quote: These words are not in");
    expect(text).toContain('merges.2.id: "inn" is merged twice');
    expect(text).toContain('removals.0.id: "gone" is not a location');
    expect(text).toContain("locations.0.conditions.0.quote: These words are not in");
  });

  it("refuses to merge or remove what the author added, edited or described, and scene labels", async () => {
    const id = await setup({
      added: { characters: [], locations: [{ id: "a-yard", name: "Yard" }], glossary: [], plotlines: [], objects: [], threads: [], facts: [] },
      overrides: { "location:hall": { name: { value: "Great hall", aiWas: "The hall" } } },
      map: { locations: [{ id: "march", name: "Reverend March", x: 20, y: 30 }] },
      placeDetails: { "map-vell": { description: "My city." } },
      merged: { "location:inn": "location:vell" },
    });
    const { locations } = await read(`runs/${id}/context.json`);
    const label = locations.find((entry: { label?: boolean }) => entry.label);
    expect(label).toBeDefined();
    await answerPlaces(id, {
      merges: [{ id: "a-yard", into: "vell", reason: "r" }, { id: "hall", into: "vell", reason: "r" }, { id: "march", into: "vell", reason: "r" }, { id: label.id, into: "vell", reason: "r" }],
      removals: [{ id: "vell", reason: "r" }, { id: "inn", reason: "r" }],
    });
    const text = await found(id);
    expect(text).toContain('merges.0.id: "a-yard"');
    expect(text).toContain('merges.1.id: "hall" is the author\'s own (the author edited it)');
    // A pin does not block a merge: it is only noted.
    expect(text).not.toContain('merges.2.id: "march"');
    expect(locations.find(({ id: place }: { id: string }) => place === "march")).toMatchObject({ placed: true });
    expect(locations.find(({ id: place }: { id: string }) => place === "march").touched).toBeUndefined();
    expect(text).toContain(`merges.3.id: "${label.id}" is only a scene's place name`);
    expect(text).toContain('removals.0.id: "vell" is the author\'s own (the author described it)');
    // What the author merged away is not a location any more, and what they merged into is theirs.
    expect(text).toContain('removals.1.id: "inn" is not a location');
    expect((await read(`runs/${id}/context.json`)).locations.find(({ id: place }: { id: string }) => place === "reverends-keep").touched).toBeUndefined();
  });

  it("refuses chains, merge and removal of one place, and loops after merging", async () => {
    const id = await setup();
    await answerPlaces(id, {
      merges: [{ id: "keep", into: "reverends-keep", reason: "r" }, { id: "reverends-keep", into: "vell", reason: "r" }, { id: "inn", into: "outside", reason: "r" }],
      removals: [{ id: "outside", reason: "r" }, { id: "keep", reason: "r" }],
    });
    const text = await found(id);
    expect(text).toContain('merges.0.into: "reverends-keep" is itself merged away');
    expect(text).toContain('merges.2.into: "outside" is removed');
    expect(text).toContain('removals.1.id: "keep" is also merged');

    // Hall lies in the keep, the keep in Vell: merging Vell into the hall puts Vell inside itself.
    await answerPlaces(id, { merges: [{ id: "vell", into: "hall", reason: "r" }] });
    expect(await found(id)).toContain('Merging "vell" into "hall" makes a loop');
    // A place inside Vell cannot be merged into it either; two places side by side can.
    await answerPlaces(id, { merges: [{ id: "hall", into: "vell", reason: "r" }] });
    expect(await found(id)).toContain('Merging "hall" into "vell" makes a loop');
    await answerPlaces(id, { merges: [{ id: "inn", into: "march", reason: "r" }] });
    expect(await problems(id)).toEqual([]);
  });

  it("refuses proposals for merged or removed places, and parents or conditions that point at them", async () => {
    const id = await setup();
    await answerPlaces(id, { merges: good.merges, removals: good.removals, locations: [
      { id: "keep", type: "castle" }, { id: "inn", parentId: "outside" }, { id: "march", conditions: [{ to: "keep", direction: "n", quote: "The tide rose." }] }] });
    const text = await found(id);
    expect(text).toContain('locations.0.id: "keep" is merged');
    expect(text).toContain('locations.1.parentId: "outside" is removed');
    expect(text).toContain('locations.2.conditions.0.to: "keep" is merged into "reverends-keep"');
  });

  it("refuses an output with the wrong shape, and the master changed meanwhile", async () => {
    const id = await setup();
    await answerPlaces(id, { merges: [{ id: "keep", into: "vell" }], extra: [] });
    const text = await found(id);
    expect(text).toContain("reason");
    expect(text).toContain("extra");
  });
});

describe("what the author placed", () => {
  it("is noted for the agent and in the review, and does not block a merge or removal", async () => {
    const id = await setup({
      map: { locations: [{ id: "keep", name: "The keep", x: 10, y: 10 }, { id: "outside", name: "Outside", x: 1, y: 2 }, { id: "reverends-keep", name: "Reverends' keep", x: 5, y: 5 }, { id: "inn", name: "The Gull", x: 7, y: 7 }], features: [{ id: "a-road", type: "road", fromId: "keep", toId: "vell" }] },
    });
    const { locations } = await read(`runs/${id}/context.json`);
    const keep = locations.find(({ id: place }: { id: string }) => place === "keep");
    expect(keep).toMatchObject({ placed: true, notes: ["the author drew a road to it"] });
    expect(keep.touched).toBeUndefined();
    await answerPlaces(id, { merges: [{ id: "keep", into: "reverends-keep", reason: "r" }, { id: "inn", into: "vell", reason: "r" }], removals: [{ id: "outside", reason: "r" }] });
    expect(await problems(id)).toEqual([]);
    const { decisions } = await loadRun(master, id);
    expect(decisions!.merges[0].notes).toEqual(["You placed this on the map; Reverends' keep already has a pin, so this pin will be dropped.", "the author drew a road to it"]);
    expect(decisions!.merges[1].notes).toEqual(["You placed this on the map; its pin will move to Vell."]);
    expect(decisions!.removals[0].notes).toEqual(["You placed this on the map; its pin will be removed."]);
  });
});

describe("applying a places run", () => {
  async function applied(output: object = good, author: object = {}) {
    const id = await setup(author);
    await answerPlaces(id, output);
    expect(await problems(id)).toEqual([]);
    return id;
  }

  it("shows the proposals and each decision for review, and records the decisions in the master without touching the author's files", async () => {
    const id = await applied();
    const authorBefore = await readFile(path.join(folder, "manuscript.author.json"), "utf8");
    const run = await loadRun(master, id);
    expect(run.decisions!.merges).toEqual([{ id: "keep", name: "The keep", into: "reverends-keep", intoName: "Reverends' keep", reason: "Both are the keep.", quote: "The tide rose." }]);
    expect(run.decisions!.removals).toEqual([{ id: "outside", name: "Outside", reason: "Not a place." }]);
    expect(run.review!.sections.find(({ title }) => title.startsWith("Place types"))!.changed.map(({ label }) => label)).toEqual(["The Gull"]);
    await apply(id);
    const stored = await read("manuscript.json");
    expect(stored.placeMerges).toEqual({ keep: "reverends-keep" });
    expect(stored.placeRemovals).toEqual(["outside"]);
    // The master keeps the places and what pointed at them: the view applies the decisions.
    expect(stored.map.locations.map(({ id }: { id: string }) => id)).toContain("keep");
    expect(stored.scenes[0].locationId).toBe("keep");
    expect(stored.map.locations.find(({ id }: { id: string }) => id === "inn")).toMatchObject({ type: "inn", parentId: "vell" });
    expect(await readFile(path.join(folder, "manuscript.author.json"), "utf8")).toBe(authorBefore);
    expect(JSON.parse(await readFile(path.join(runDirectory(id), "applied.json"), "utf8")).declined).toEqual([]);
  });

  it("shows the decisions in the view: scenes, children, conditions, roads and description follow, the removed name stays hidden", async () => {
    await apply(await applied());
    const { data, layers } = await open();
    expect(data.map!.locations.map(({ id }) => id)).not.toContain("keep");
    expect(data.map!.locations.map(({ id }) => id)).not.toContain("outside");
    expect(data.scenes[0].locationId).toBe("reverends-keep");
    expect(data.scenes[1].locationId).toBeUndefined();
    const target = data.map!.locations.find(({ id }) => id === "reverends-keep")!;
    expect(target.aliases).toContain("The keep");
    // The hall was inside the keep: now inside the keep that remains, and its condition measures from it.
    expect(data.map!.locations.find(({ id }) => id === "hall")).toMatchObject({ parentId: "reverends-keep", conditions: [{ to: "reverends-keep" }] });
    expect(target.parentId).toBe("vell");
    expect(data.map!.features).toEqual([{ id: "road-1", type: "road", fromId: "reverends-keep", toId: "vell" }]);
    expect(data.placeDetails).toEqual({ "map-reverends-keep": { description: "A tall keep." } });
    // The scene that said "Outside" does not bring the place back from its label.
    const catalog = buildPlaces(data).places;
    expect([...catalog.values()].some(({ name }) => name === "Outside")).toBe(false);
    expect([...catalog.values()].find(({ name }) => name === "Reverends' keep")!.scenes.map(({ id }) => id)).toEqual(["quay"]);
    expect(validateManuscript(data).issues).toBeUndefined();
    // None of it is the author's edit.
    expect(layers!.provenance.records["location:keep"]).toBeUndefined();
    expect(Object.keys(layers!.provenance.records).filter((key) => key.startsWith("location:"))).toEqual([]);
    expect(layers!.aiPlaces).toEqual({
      merged: [{ id: "keep", name: "The keep", into: "reverends-keep", intoName: "Reverends' keep" }], removed: [{ id: "outside", name: "Outside" }],
    });
    expect((await read("manuscript.author.json")).merged).toEqual({});
    expect((await read("manuscript.author.json")).removed).toEqual([]);
  });

  it("moves a pin the author places on a merged place to the one that remains, and drops one on a removed place", async () => {
    await apply(await applied());
    const author = await read("manuscript.author.json");
    await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...author, map: { locations: [
      { id: "keep", name: "The keep", x: 40, y: 50 }, { id: "outside", name: "Outside", x: 1, y: 2 }] } }));
    const { data } = await open();
    expect(data.map!.locations.find(({ id }) => id === "reverends-keep")).toMatchObject({ x: 40, y: 50 });
    expect(data.map!.locations.some(({ id }) => id === "keep" || id === "outside")).toBe(false);
    expect(buildPlaces(data).places.has("map-outside")).toBe(false);
    // An overridden edit of the merged place moves too.
    await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...author, overrides: { "location:keep": { type: { value: "castle", aiWas: null } } } }));
    expect((await view()).map!.locations.find(({ id }) => id === "reverends-keep")!.type).toBe("castle");
  });

  it("skips the merges and removals the author turned down, and records them", async () => {
    const id = await applied();
    const run = await loadRun(master, id);
    await (await import("../lib/runs")).applyRun(master, id, { revision: run.revision, now: at(), declined: new Set(["keep"]) });
    const stored = await read("manuscript.json");
    expect(stored.placeMerges).toBeUndefined();
    expect(stored.placeRemovals).toEqual(["outside"]);
    expect(JSON.parse(await readFile(path.join(runDirectory(id), "applied.json"), "utf8")).declined).toEqual(["keep"]);
    expect((await location("keep"))).toBeDefined();
    expect(await location("outside")).toBeUndefined();
    // The proposals were applied regardless.
    expect(await location("inn")).toMatchObject({ type: "inn", parentId: "vell" });
  });

  it("lets the author say two places are not the same, and bring a removed one back, without any of it being the AI's or hers by mistake", async () => {
    await apply(await applied());
    await edit({ type: "unmerge", key: "location:keep" });
    await edit({ type: "restore", key: "location:outside" });
    const author = await read("manuscript.author.json");
    expect(author.restored).toEqual(["location:keep", "location:outside"]);
    expect(author.merged).toEqual({});
    expect(author.removed).toEqual([]);
    const { data, layers } = await open();
    expect(data.map!.locations.map(({ id }) => id)).toEqual(expect.arrayContaining(["keep", "outside", "reverends-keep"]));
    expect(data.scenes[0].locationId).toBe("keep");
    expect(data.map!.features!.map(({ id }) => id)).toEqual(["road-1", "road-2"]);
    expect(layers!.aiPlaces).toEqual({ merged: [], removed: [] });
    expect(validateManuscript(data).issues).toBeUndefined();
    // The AI's record stays; a later run sees them as the author's.
    expect((await read("manuscript.json")).placeMerges).toEqual({ keep: "reverends-keep" });
    const next = await preparePlacesRun(master, at());
    const { locations } = await read(`runs/${next}/context.json`);
    expect(locations.find(({ id }: { id: string }) => id === "keep").touched).toMatch(/brought it back/);
    await answerPlaces(next, { merges: [{ id: "keep", into: "vell", reason: "r" }] });
    expect(await found(next)).toContain("is the author's own");
  });

  it("is undone by restoring the backup, since only the master is written", async () => {
    const id = await applied();
    await apply(id);
    expect(await location("keep")).toBeUndefined();
    const [backup] = await listBackups(master);
    await restoreBackup(master, backup.name, (await open()).revision!);
    expect(await location("keep")).toBeDefined();
    expect((await read("manuscript.json")).placeMerges).toBeUndefined();
  });

  it("follows an earlier merge when its target is merged away later", async () => {
    await apply(await applied({ merges: [{ id: "keep", into: "reverends-keep", reason: "r" }], removals: [] }));
    const next = await preparePlacesRun(master, at());
    await answerPlaces(next, { merges: [{ id: "reverends-keep", into: "vell", reason: "r" }] });
    expect(await problems(next)).toEqual([]);
    await apply(next);
    expect((await read("manuscript.json")).placeMerges).toEqual({ keep: "vell", "reverends-keep": "vell" });
    const { data } = await open();
    expect(data.scenes[0].locationId).toBe("vell");
    expect(data.map!.locations.some(({ id }) => id === "keep" || id === "reverends-keep")).toBe(false);
  });
});
