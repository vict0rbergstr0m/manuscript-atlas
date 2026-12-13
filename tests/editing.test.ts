import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { buildPlaces } from "../lib/places";
import { loadRun, prepareRun } from "../lib/runs";
import { orphanedDescriptions } from "../lib/record-edits";
import { editActionSchema, type EditAction } from "../lib/schema/edit-actions";
import { authorSchema } from "../lib/schema/layers";
import { validateManuscript } from "../lib/schema/manuscript";
import type { BookOutput, ChapterOutput } from "../lib/schema/run";
import {
  answer, apply, arrivalOutput, at, bookOutput, character, folder, master, open, problems, read, tideOutput, useRunProject,
} from "./run-project";

useRunProject();

async function edit(action: EditAction) {
  const project = await open();
  return saveManuscriptEdit(master, project.revision!, { kind: "record", action: editActionSchema.parse(action) });
}
const set = (key: string, values: Record<string, unknown>) => edit({ type: "set", key, values });

/** The story the AI first reports, with two settings that are only scene labels. */
const book = (extra: Partial<BookOutput> = {}) => bookOutput({
  characters: [
    { ...character("ada", "Ada"), goal: "Find it", turningPoints: [{ sceneId: "quay", description: "Sees the gap." }] },
    character("bo", "Bo"),
  ],
  plotlines: [
    { id: "debt", title: "The debt", category: "main-story", characterIds: ["ada"], beats: [
      { sceneId: "quay", kind: "start", summary: "It is gone." }, { sceneId: "steps", kind: "turn", summary: "Water." }] },
    { id: "kin", title: "Kin", characterIds: ["bo"], beats: [{ sceneId: "steps", kind: "start", summary: "Bo appears." }] },
  ],
  plotConnections: [{ kind: "crossover", sceneId: "steps", plotIds: ["debt", "kin"], summary: "They meet." }],
  acts: [{ id: "act-1", title: "Act One", startChapterId: "arrival", endChapterId: "tide" }],
  glossary: [{ id: "ledger", term: "ledger", definition: "A book." }, { id: "tally", term: "tally", definition: "A count." }],
  ...extra,
});
const chapters = (): ChapterOutput[] => {
  const first = arrivalOutput();
  first.scenes[0] = { ...first.scenes[0], place: "The old quay" };
  first.readingExperience = { tension: { score: 2, reason: "Calm.", sceneIds: ["quay"] }, pace: { score: 2, reason: "Slow." } };
  const second = tideOutput();
  second.scenes[0] = { ...second.scenes[0], place: "Stone steps" };
  return [first, second];
};

async function run(output = book(), written = chapters(), useAi?: Set<string>) {
  const id = await prepareRun(master, "initial", at());
  await answer(id, output, written);
  expect(await problems(id)).toEqual([]);
  const review = (await loadRun(master, id)).review!;
  await apply(id, { useAi });
  const project = await open();
  expect(validateManuscript(project.data).issues).toBeUndefined();
  return { ...project, review };
}

const find = <T extends { id: string }>(list: T[] | undefined, id: string) => list!.find((entry) => entry.id === id)!;
const placeNamed = async (name: string) =>
  [...buildPlaces((await open()).data).places.values()].find((place) => place.name === name)!;
const placeNames = async () => [...buildPlaces((await open()).data).places.values()].map(({ name }) => name).sort();

describe("editing AI text", () => {
  it("keeps every edited field through a new analysis and leaves the rest to the AI", async () => {
    await run();
    const master1 = JSON.stringify(await read("manuscript.json"));
    await set("character:ada", {
      name: "Adaline", aliases: ["Ada", " Addie ", ""], role: "Clerk", startingSituation: "Broke", goal: "Leave", pressure: "Debt",
      latestState: "Gone", "turningPoints.quay": "Decides to stay.", "turningPoints.steps": "Turns back.",
    });
    await set("chapter:arrival", { summary: "My summary.", "readingExperience.tension": { score: 5, reason: "Dread." }, mentionedPlaces: ["Harbor"] });
    await set("scene:quay", {
      title: "Landing", povId: "bo", characterIds: ["bo"], time: "Dawn", place: "Dock", goal: "G", change: "C",
      readerNote: "R", excerpt: "The ledger",
    });
    await set("plot:debt", { title: "The money", category: "family", "beats.quay": { kind: "start", summary: "Mine." } });
    await set("glossary:ledger", { term: "Ledger", definition: "Mine.", aliases: ["book"], details: "More.", visibleFromChapterId: "tide" });
    await set("act:act-1", { title: "Part I" });
    await set("book:book", { genre: "Thriller", tense: "Present", pov: "First" });
    await set("connection:steps+debt+kin", { summary: "Mine too." });
    // Nothing is written to the analysis.
    expect(JSON.stringify(await read("manuscript.json"))).toBe(master1);

    const next = book({ genre: "Crime", acts: [{ id: "act-1", title: "Beginning", startChapterId: "arrival", endChapterId: "tide" }] });
    next.characters[0] = { ...next.characters[0], goal: "New AI goal", turningPoints: [
      { sceneId: "quay", description: "AI rewrote this." }] };
    next.plotlines[0] = { ...next.plotlines[0], title: "The loan",
      beats: [{ sceneId: "quay", kind: "start", summary: "AI beat." }, { sceneId: "steps", kind: "turn", summary: "Newer water." }] };
    const written = chapters();
    written[0].summary = "AI summary 2.";
    written[0].readingExperience!.pace = { score: 4, reason: "Faster." };
    const { data, layers, review } = await run(next, written);

    expect(find(data.characters, "ada")).toMatchObject({
      name: "Adaline", aliases: ["Ada", "Addie"], role: "Clerk", goal: "Leave", latestState: "Gone",
      turningPoints: [{ sceneId: "quay", description: "Decides to stay." }, { sceneId: "steps", description: "Turns back." }],
    });
    expect(data.chapters[0]).toMatchObject({ summary: "My summary.", mentionedPlaces: ["Harbor"], readingExperience: {
      tension: { score: 5, reason: "Dread.", sceneIds: ["quay"] }, pace: { score: 4, reason: "Faster." } } });
    expect(find(data.scenes, "quay")).toMatchObject({ title: "Landing", povId: "bo", characterIds: ["bo"], place: "Dock", time: "Dawn" });
    expect(find(data.plotlines, "debt")).toMatchObject({ title: "The money", category: "Family",
      beats: [{ sceneId: "quay", kind: "start", summary: "Mine." }, { sceneId: "steps", kind: "turn", summary: "Newer water." }] });
    expect(find(data.glossary, "ledger")).toMatchObject({ term: "Ledger", definition: "Mine.", visibleFromChapterId: "tide" });
    expect(data.acts[0].title).toBe("Part I");
    expect(data.book).toEqual({ genre: "Thriller", tense: "Present", pov: "First" });
    expect(data.plotConnections[0].summary).toBe("Mine too.");

    const conflicts = review.conflicts.map(({ key, field }) => `${key} ${field}`);
    expect(conflicts).toEqual(expect.arrayContaining([
      "character:ada goal", "character:ada turningPoints.quay", "book:book genre", "act:act-1 title", "chapter:arrival summary",
    ]));
    expect(conflicts).not.toContain("character:ada role");
    expect(layers!.provenance.records["character:ada"].fields.role.conflict).toBe(false);
    expect(layers!.provenance.orphans).toEqual([]);
  });

  it("reverts, keeps mine, and takes the AI's later value", async () => {
    await run();
    await set("character:ada", { goal: "Mine", role: "Mine", pressure: "Mine" });
    await edit({ type: "revert", key: "character:ada", field: "role" });
    // Typing the AI's own value back is the same as reverting.
    await set("character:ada", { pressure: "" });
    expect(Object.keys((await read("manuscript.author.json")).overrides["character:ada"])).toEqual(["goal"]);

    const next = book();
    next.characters[0] = { ...next.characters[0], goal: "AI 2", role: "Pilot" };
    const { data } = await run(next);
    expect(find(data.characters, "ada")).toMatchObject({ goal: "Mine", role: "Pilot" });

    const third = book();
    third.characters[0] = { ...third.characters[0], goal: "AI 3" };
    await run(third);
    let project = await open();
    expect(project.layers!.provenance.records["character:ada"].fields.goal).toEqual({ aiValue: "AI 3", conflict: false });
    // A change to the master outside an apply shows as a suggestion until settled.
    const raw = await read("manuscript.json");
    raw.characters[0].goal = "AI 4";
    await writeFile(master, JSON.stringify(raw));
    expect((await open()).layers!.provenance.records["character:ada"].fields.goal.conflict).toBe(true);
    await edit({ type: "keep", key: "character:ada", field: "goal" });
    expect((await open()).layers!.provenance.records["character:ada"].fields.goal.conflict).toBe(false);
    await edit({ type: "revert", key: "character:ada", field: "goal" });
    project = await open();
    expect(find(project.data.characters, "ada").goal).toBe("AI 4");
  });

  it("removes a turning point or a beat for good", async () => {
    await run();
    await set("character:ada", { "turningPoints.quay": null });
    await set("plot:debt", { "beats.steps": null });
    await expect(set("plot:kin", { "beats.steps": null })).rejects.toThrow("at least one beat");
    const { data } = await run(book({ plotConnections: [] }));
    expect(find(data.characters, "ada").turningPoints).toEqual([]);
    expect(find(data.plotlines, "debt").beats.map(({ sceneId }) => sceneId)).toEqual(["quay"]);
  });

  it("refuses values that do not fit", async () => {
    await run();
    await expect(set("character:ada", { name: "  " })).rejects.toThrow("name");
    await expect(set("character:ada", { id: "x" })).rejects.toThrow("cannot be edited");
    await expect(set("scene:quay", { povId: "nobody" })).rejects.toThrow("characters");
    await expect(set("plot:debt", { category: "nothing" })).rejects.toThrow("category");
    await expect(set("chapter:arrival", { "readingExperience.pace": { score: 9, reason: "x" } })).rejects.toThrow();
    await expect(set("character:ghost", { role: "x" })).rejects.toThrow("no longer");
  });
});

describe("added records", () => {
  async function addAll() {
    await run();
    expect(await edit({ type: "add", kind: "character", values: { name: "Cy Vell", role: "Pilot" } })).toBe("a-cy-vell");
    expect(await edit({ type: "add", kind: "location", values: { name: "Light house", description: "Tall." } })).toBe("map-a-light-house");
    expect(await edit({ type: "add", kind: "glossary", values: { term: "wrack", definition: "Weed." } })).toBe("a-wrack");
    expect(await edit({ type: "add", kind: "plot", values: { title: "Pilot", category: "family", characterIds: ["a-cy-vell"], sceneId: "steps" } }))
      .toBe("a-pilot");
  }

  it("survive a new analysis that refers to them", async () => {
    await addAll();
    const id = await prepareRun(master, "initial", at());
    const context = await read(`runs/${id}/context.json`);
    expect(context.locations).toContainEqual({ id: "a-light-house", name: "Light house", authorSet: ["type", "parentId", "conditions", "population"] });
    expect(context.authorEdits.added.plotlines[0].id).toBe("a-pilot");
    const written = chapters();
    written[0].scenes[0] = { ...written[0].scenes[0], povId: "a-cy-vell", characterIds: ["ada", "a-cy-vell"], locationId: "a-light-house" };
    const output = book();
    output.plotlines[1] = { ...output.plotlines[1], characterIds: ["bo", "a-cy-vell"] };
    output.plotConnections.push({ kind: "crossover", sceneId: "steps", plotIds: ["debt", "a-pilot"], summary: "Joins yours." });
    await answer(id, output, written);
    expect(await problems(id)).toEqual([]);
    await apply(id);

    const { data, layers } = await open();
    expect(find(data.characters, "a-cy-vell")).toMatchObject({ name: "Cy Vell", role: "Pilot", turningPoints: [] });
    expect(find(data.scenes, "quay")).toMatchObject({ povId: "a-cy-vell", locationId: "a-light-house" });
    expect(find(data.plotlines, "a-pilot")).toMatchObject({ category: "Family", beats: [{ sceneId: "steps", kind: "start", summary: "Pilot" }] });
    expect(data.plotConnections).toHaveLength(2);
    expect(find(data.glossary, "a-wrack").definition).toBe("Weed.");
    // A location needs no pin.
    expect(find(data.map!.locations, "a-light-house")).toEqual({ id: "a-light-house", name: "Light house" });
    expect(data.placeDetails!["map-a-light-house"].description).toBe("Tall.");
    expect((await placeNamed("Light house")).scenes.map(({ id: sceneId }) => sceneId)).toEqual(["quay"]);
    expect(layers!.warnings).toEqual([]);
    expect((await read("manuscript.json")).characters.map((entry: { id: string }) => entry.id)).toEqual(["ada", "bo"]);

    // Edits of your own records change the record itself.
    await set("character:a-cy-vell", { role: "Captain" });
    await set("plot:a-pilot", { title: "The pilot", "beats.quay": { kind: "start", summary: "Earlier." } });
    const author = await read("manuscript.author.json");
    expect(author.overrides).toEqual({});
    expect(author.added.characters[0].role).toBe("Captain");
    expect(find((await open()).data.plotlines, "a-pilot").beats.map(({ kind }) => kind).sort()).toEqual(["development", "start"]);
  });

  it("may not be defined by the AI", async () => {
    await addAll();
    const id = await prepareRun(master, "initial", at());
    const output = book();
    output.characters.push(character("a-cy-vell", "Cy Vell"), character("cy", "cy vell"));
    output.glossary.push({ id: "weed", term: "Wrack", definition: "x" });
    await answer(id, output, chapters());
    const found = (await problems(id)).join("\n");
    expect(found).toContain(`characters.2.id: IDs starting "a-" are the author's`);
    expect(found).toContain('characters.3: The author already added "cy vell" as "a-cy-vell"');
    expect(found).toContain('glossary.2: The author already added "Wrack" as "a-wrack"');
  });

  it("refuses a second location with the same name", async () => {
    await run();
    await expect(edit({ type: "add", kind: "location", values: { name: "stone STEPS" } })).rejects.toThrow("Merge");
    await expect(edit({ type: "add", kind: "glossary", values: { term: "x" } })).rejects.toThrow("definition");
  });
});

describe("removing and merging", () => {
  it("keeps removed records hidden through a new analysis, until restored", async () => {
    await run();
    await edit({ type: "remove", key: "character:bo" });
    await edit({ type: "remove", key: "glossary:tally" });
    await edit({ type: "remove", key: `place:${(await placeNamed("Stone steps")).id}` });
    const { data, layers } = await run();
    expect(data.characters.map(({ id }) => id)).toEqual(["ada"]);
    expect(data.glossary!.map(({ id }) => id)).toEqual(["ledger"]);
    expect(find(data.scenes, "steps").characterIds).toEqual(["ada"]);
    expect(await placeNames()).toEqual(["The old quay"]);
    expect(layers!.warnings).toEqual([]);

    for (const key of (await read("manuscript.author.json")).removed) await edit({ type: "restore", key });
    expect((await open()).data.characters).toHaveLength(2);
    expect(await placeNames()).toEqual(["Stone steps", "The old quay"]);
  });

  it("keeps merges through a new analysis, and undoes them", async () => {
    await run();
    await edit({ type: "merge", key: "character:bo", into: "character:ada" });
    await edit({ type: "merge", key: "glossary:tally", into: "glossary:ledger" });
    const { data, layers } = await run();
    expect(data.characters).toHaveLength(1);
    expect(data.characters[0].aliases).toEqual(["Bo"]);
    expect(find(data.scenes, "steps").characterIds).toEqual(["ada"]);
    expect(find(data.plotlines, "kin").characterIds).toEqual(["ada"]);
    expect(data.glossary).toEqual([{ id: "ledger", term: "ledger", definition: "A book.", aliases: ["tally"] }]);
    expect(layers!.warnings).toEqual([]);

    // An edit of what remains is exactly what you typed.
    await set("character:ada", { aliases: [] });
    expect((await open()).data.characters[0].aliases).toBeUndefined();
    await edit({ type: "unmerge", key: "character:bo" });
    await edit({ type: "unmerge", key: "glossary:tally" });
    const after = (await open()).data;
    expect(after.characters).toHaveLength(2);
    expect(after.glossary).toHaveLength(2);
  });
});

describe("places", () => {
  it("renames a place without losing its description or its scenes", async () => {
    await run(book({ placeAliases: { "Stone steps": ["the stairs"] } }));
    const steps = await placeNamed("Stone steps");
    await set(`place:${steps.id}`, { description: "Slippery." });
    await set(`place:${steps.id}`, { name: "Water Stair" });
    const { data, layers } = await run(book({ placeAliases: { "Stone steps": ["the stairs"] } }));
    const renamed = await placeNamed("Water Stair");
    expect(renamed.id).toBe(steps.id);
    expect(renamed.aliases).toEqual(["the stairs"]);
    expect(renamed.names).toContain("Stone steps");
    expect(renamed.scenes.map(({ id }) => id)).toEqual(["steps"]);
    expect(data.placeDetails![renamed.id].description).toBe("Slippery.");
    expect(await placeNames()).toEqual(["The old quay", "Water Stair"]);
    expect(layers!.warnings).toEqual([]);

    await edit({ type: "revert", key: `place:${steps.id}`, field: "name" });
    expect(await placeNames()).toEqual(["Stone steps", "The old quay"]);
  });

  it("keeps an added location's description when it is renamed", async () => {
    await run();
    await edit({ type: "add", kind: "location", values: { name: "Loft", description: "Dry." } });
    await set("place:map-a-loft", { name: "Attic", aliases: ["the loft room"] });
    await run();
    expect((await placeNamed("Attic")).id).toBe("map-a-loft");
    expect((await open()).data.placeDetails!["map-a-loft"].description).toBe("Dry.");
  });

  it("merges two places and keeps both descriptions", async () => {
    await run();
    const quay = await placeNamed("The old quay");
    const steps = await placeNamed("Stone steps");
    await set(`place:${quay.id}`, { description: "Wet." });
    await set(`place:${steps.id}`, { description: "Slippery." });
    await edit({ type: "merge", key: `place:${steps.id}`, into: `place:${quay.id}` });
    const { data, layers } = await run();
    expect(await placeNames()).toEqual(["The old quay"]);
    expect((await placeNamed("The old quay")).scenes.map(({ id }) => id)).toEqual(["quay", "steps"]);
    expect(data.placeDetails![quay.id].description).toBe("Wet.\n\nSlippery.");
    expect(layers!.warnings).toEqual([]);
    const author = authorSchema.parse(await read("manuscript.author.json"));
    expect(orphanedDescriptions(data, author)).toEqual([]);

    await edit({ type: "unmerge", key: Object.keys(author.merged)[0] });
    expect(await placeNames()).toEqual(["Stone steps", "The old quay"]);
  });

  it("nests a label-only place inside another, promoting both, and clears it again", async () => {
    await run();
    const quay = await placeNamed("The old quay");
    const steps = await placeNamed("Stone steps");
    await set(`place:${steps.id}`, { type: "room", parentId: quay.id });
    const { data } = await open();
    expect(data.map!.locations).toEqual(expect.arrayContaining([{ id: quay.id, name: "The old quay" },
      { id: steps.id, name: "Stone steps", type: "room", parentId: quay.id }]));
    expect(buildPlaces(data).places.get(steps.id)!.mapLocationId).toBe(steps.id);
    expect(validateManuscript(data).issues).toBeUndefined();

    await set(`place:${steps.id}`, { type: "", parentId: "" });
    expect(find((await open()).data.map!.locations, steps.id)).toEqual({ id: steps.id, name: "Stone steps" });
  });

  it("refuses a loop, a missing parent and a type that is not listed", async () => {
    await run();
    await edit({ type: "add", kind: "location", values: { name: "Vell", type: "city" } });
    await edit({ type: "add", kind: "location", values: { name: "Slum", parentId: "map-a-vell" } });
    expect(find((await open()).data.map!.locations, "a-slum").parentId).toBe("a-vell");
    const loop = "A place cannot lie inside itself or inside a place within it.";
    await expect(set("place:map-a-vell", { parentId: "map-a-slum" })).rejects.toThrow(loop);
    await expect(set("place:map-a-vell", { parentId: "map-a-vell" })).rejects.toThrow(loop);
    await expect(set("place:map-a-slum", { parentId: "map-gone" })).rejects.toThrow("no longer in the project");
    await expect(set("place:map-a-slum", { type: "castle in the air" })).rejects.toThrow("Choose a type from the list.");
    expect(find((await open()).data.map!.locations, "a-vell").parentId).toBeUndefined();
  });

  it("takes the landmark types, a castle inside a city and a size, in the layered project", async () => {
    await run();
    await edit({ type: "add", kind: "location", values: { name: "Vell", type: "city" } });
    for (const [name, type] of [["Square", "market"], ["Docks", "harbour"], ["Green", "park"], ["North gate", "gate"], ["Keep", "castle"]]) {
      await edit({ type: "add", kind: "location", values: { name, type, parentId: "map-a-vell" } });
    }
    const locations = (await open()).data.map!.locations;
    expect(["a-square", "a-docks", "a-green", "a-north-gate", "a-keep"].map((id) => find(locations, id).type)).toEqual(["market", "harbour", "park", "gate", "castle"]);
    expect(find(locations, "a-keep").parentId).toBe("a-vell");
    await set("place:map-a-green", { type: "market" });
    expect(find((await open()).data.map!.locations, "a-green").type).toBe("market");
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "location", id: "a-keep", x: 3, y: 4 });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "reach", id: "map-a-keep", reach: 8 });
    expect(find((await open()).data.map!.locations, "a-keep")).toMatchObject({ type: "castle", x: 3, y: 4, reach: 8 });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "reach", id: "map-a-keep", reach: null });
    expect(find((await open()).data.map!.locations, "a-keep").reach).toBeUndefined();
  });

  it("keeps a district's size and blobs, and puts them back", async () => {
    await run();
    await edit({ type: "add", kind: "location", values: { name: "Vell", type: "city" } });
    await edit({ type: "add", kind: "location", values: { name: "Slum", type: "district", parentId: "map-a-vell" } });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "location", id: "a-slum", x: 3, y: 4 });
    const slum = async () => find((await open()).data.map!.locations, "a-slum");
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "reach", id: "map-a-slum", reach: 0.08 });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "blobs", id: "map-a-slum", blobs: [{ x: 3.1, y: 4.2, reach: 0.05 }] });
    expect(await slum()).toMatchObject({ type: "district", parentId: "a-vell", reach: 0.08, blobs: [{ x: 3.1, y: 4.2, reach: 0.05 }] });
    // what the editor's undo sends
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "blobs", id: "map-a-slum", blobs: [] });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "reach", id: "map-a-slum", reach: null });
    const back = await slum();
    expect(back.reach).toBeUndefined();
    expect(back.blobs).toBeUndefined();
  });

  it("can pin an added location later", async () => {
    await run();
    await edit({ type: "add", kind: "location", values: { name: "Loft" } });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "location", id: "a-loft", x: 3, y: 4 });
    expect(find((await open()).data.map!.locations, "a-loft")).toEqual({ id: "a-loft", name: "Loft", x: 3, y: 4 });
  });

  it("lists descriptions whose place is gone, to move or discard", async () => {
    await run();
    const author = await read("manuscript.author.json");
    await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...author,
      placeDetails: { "name-00000000000000000000": { description: "Lost words." }, "map-gone": { description: "Other." } } }));
    const orphans = async () => orphanedDescriptions((await open()).data, authorSchema.parse(await read("manuscript.author.json")));
    expect((await orphans()).map(({ id }) => id)).toEqual(["name-00000000000000000000", "map-gone"]);
    const quay = await placeNamed("The old quay");
    await edit({ type: "reassign", key: "description:name-00000000000000000000", to: `place:${quay.id}` });
    await edit({ type: "discard", key: "description:map-gone" });
    expect(await orphans()).toEqual([]);
    expect((await open()).data.placeDetails![quay.id].description).toBe("Lost words.");
  });
});

describe("edits whose record is gone", () => {
  it("are listed after a run retires it, and can be moved or discarded", async () => {
    await run();
    await set("character:bo", { role: "Sailor" });
    await set("glossary:tally", { definition: "Mine." });
    const next = book({
      characters: [book().characters[0], character("robert", "Robert")],
      glossary: [{ id: "ledger", term: "ledger", definition: "A book." }],
      retired: [{ id: "bo", reason: "Renamed.", replacedBy: "robert" }, { id: "tally", reason: "Gone." }],
    });
    next.plotlines[1] = { ...next.plotlines[1], characterIds: ["robert"] };
    const written = chapters();
    written[1].scenes[0] = { ...written[1].scenes[0], characterIds: ["ada", "robert"] };
    const { layers } = await run(next, written);
    expect(layers!.provenance.orphans.map(({ key }) => key)).toEqual(["character:bo", "glossary:tally"]);

    await expect(edit({ type: "reassign", key: "character:bo", to: "glossary:ledger" })).rejects.toThrow("same kind");
    await edit({ type: "reassign", key: "character:bo", to: "character:robert" });
    await edit({ type: "discard", key: "glossary:tally" });
    const project = await open();
    expect(project.layers!.provenance.orphans).toEqual([]);
    expect(find(project.data.characters, "robert").role).toBe("Sailor");
  });
});

describe("protected records", () => {
  it("can be edited and handed back to the AI", async () => {
    await run();
    const author = await read("manuscript.author.json");
    await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...author,
      added: { glossary: [{ id: "ledger", term: "ledger", definition: "Protected." }] } }));
    await set("glossary:ledger", { definition: "Mine." });
    expect(find((await run()).data.glossary, "ledger").definition).toBe("Mine.");
    expect((await open()).layers!.provenance.records["glossary:ledger"]).toMatchObject({ source: "author", replaces: true });
    await edit({ type: "useAi", key: "glossary:ledger" });
    expect(find((await open()).data.glossary, "ledger").definition).toBe("A book.");
    await expect(edit({ type: "useAi", key: "glossary:nothing" })).rejects.toThrow("no version");
  });
});
