import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { showValue, type ValueNames } from "../lib/edit-labels";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { buildPlaces } from "../lib/places";
import { loadRun, prepareRun } from "../lib/runs";
import { conditionProblems, conditionSchema, describeCondition, type Condition } from "../lib/schema/conditions";
import { editActionSchema, type EditAction } from "../lib/schema/edit-actions";
import { analysisSchema, authorSchema, setupSchema, type Author, type Setup } from "../lib/schema/layers";
import { validateManuscript, type Manuscript } from "../lib/schema/manuscript";
import { merge } from "../lib/schema/merge";
import { pruneReferences } from "../lib/schema/prune";
import { requestSchema } from "../lib/schema/run";
import { buildUpgrade } from "../lib/schema/upgrade";
import { answer, apply, arrivalOutput, at, bookOutput, firstRun, folder, master, open, problems, read, request, temporary, tideOutput, useRunProject } from "./run-project";
import { bookV1, folder as fixtureFolder } from "./fixtures";

const horse: Condition = { to: "vell", distance: { min: 2, max: 4, unit: "days", mode: "horse" }, quote: "A few days' ride away" };

describe("condition schema and words", () => {
  it("accepts a distance, a direction or a relation, and refuses an empty or reversed one", () => {
    expect(conditionSchema.safeParse(horse).success).toBe(true);
    expect(conditionSchema.safeParse({ to: "vell", direction: "e" }).success).toBe(true);
    expect(conditionSchema.safeParse({ to: "vell", relation: "across-sea" }).success).toBe(true);
    for (const bad of [{ to: "vell" }, { to: "vell", distance: { unit: "km" } }, { to: "vell", distance: { min: 5, max: 2, unit: "km" } },
      { to: "vell", distance: { min: -1, unit: "km" } }, { to: "vell", direction: "up" }, { to: "vell", relation: "near" }, { to: "vell", extra: 1, direction: "n" }]) {
      expect(conditionSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("finds unknown and own targets", () => {
    const known = new Set(["a", "b"]);
    expect(conditionProblems("a", [{ to: "b", direction: "n" }], known)).toEqual([]);
    expect(conditionProblems("a", [{ to: "a", direction: "n" }], known)).toEqual(["A place cannot be measured from itself."]);
    expect(conditionProblems("a", [{ to: "zed", direction: "n" }], known)).toEqual([`"zed" is not a known place.`]);
    expect(conditionProblems("a", [{ to: "b", distance: { min: 3, max: 1, unit: "km" } }], known)[0]).toMatch(/minimum distance is above/);
  });

  it("writes conditions in plain words, as the diff does", () => {
    expect(describeCondition(horse, "Mediara")).toBe("2–4 days by horse from Mediara");
    expect(describeCondition({ to: "x", distance: { min: 40, unit: "km" }, direction: "w" }, "Vell")).toBe("At least 40 km from Vell; west of Vell");
    const names = { locations: { vell: "Vell" } } as unknown as ValueNames;
    expect(showValue([horse, { to: "vell", relation: "in-sight" }], "conditions", names)).toBe("2–4 days by horse from Vell · In sight of Vell");
  });
});

function layers(change: { author?: object; analysis?: (analysis: Manuscript) => void } = {}) {
  const built = buildUpgrade(bookV1() as Manuscript, fixtureFolder, { picks: {}, protect: false });
  const analysis = analysisSchema.parse(built.analysis);
  change.analysis?.(analysis);
  const author: Author = authorSchema.parse({ ...built.author, ...change.author });
  return merge(setupSchema.parse(built.setup) as Setup, analysis, author);
}
const withMap = (analysis: Manuscript) => {
  analysis.map = { locations: [
    { id: "vell", name: "Vell" }, { id: "collis", name: "Collis Regis", conditions: [{ to: "vell", direction: "e" }] },
    { id: "rivale", name: "Rivale", conditions: [{ to: "vell", direction: "w" }, { to: "collis", relation: "in-sight" }] },
  ] };
};

describe("conditions in the merged project", () => {
  it("keeps the analysis conditions, and lets the author's list replace the whole list", () => {
    const base = layers({ analysis: withMap });
    expect(base.data.map!.locations.find(({ id }) => id === "rivale")!.conditions).toHaveLength(2);
    const own = layers({ analysis: withMap, author: { overrides: { "location:rivale": { conditions: { value: [{ to: "vell", direction: "n" }], aiWas: null } } } } });
    expect(own.data.map!.locations.find(({ id }) => id === "rivale")!.conditions).toEqual([{ to: "vell", direction: "n" }]);
    expect(validateManuscript(own.data).issues).toBeUndefined();
    const cleared = layers({ analysis: withMap, author: { overrides: { "location:rivale": { conditions: { value: null, aiWas: null } } } } });
    expect(cleared.data.map!.locations.find(({ id }) => id === "rivale")!.conditions).toBeUndefined();
  });

  it("drops conditions whose place is gone, with a warning", () => {
    const { data, warnings } = layers({ analysis: withMap, author: { removed: ["location:vell"] } });
    const [collis, rivale] = ["collis", "rivale"].map((id) => data.map!.locations.find((location) => location.id === id)!);
    expect(collis.conditions).toBeUndefined();
    expect(rivale.conditions).toEqual([{ to: "collis", relation: "in-sight" }]);
    expect(warnings.filter((warning) => warning.includes("condition about a missing place"))).toHaveLength(2);
  });

  it("drops a condition about itself when pruning, and the raw file fails validation", () => {
    const raw = layers({ analysis: withMap }).data;
    raw.map!.locations[0].conditions = [{ to: "vell", direction: "n" }, { to: "ghost", direction: "s" }];
    expect(validateManuscript(raw).issues?.map(({ message }) => message)).toEqual([
      'Map location "Vell": A place cannot be measured from itself.', 'Map location "Vell": "ghost" is not a known place.']);
    const warnings: string[] = [];
    pruneReferences(raw, warnings);
    expect(raw.map!.locations[0].conditions).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  it("points other places' conditions at the one that remains after a merge", () => {
    const { data } = layers({ analysis: withMap, author: { merged: { "location:vell": "location:collis" } } });
    const rivale = data.map!.locations.find(({ id }) => id === "rivale")!;
    expect(rivale.conditions!.map(({ to }) => to)).toEqual(["collis", "collis"]);
  });
});

describe("editing conditions", () => {
  useRunProject();
  const edit = async (action: EditAction) => saveManuscriptEdit(master, (await open()).revision!, { kind: "record", action: editActionSchema.parse(action) });
  const set = (key: string, values: Record<string, unknown>) => edit({ type: "set", key, values });
  const place = async (name: string) => [...buildPlaces((await open()).data).places.values()].find((entry) => entry.name === name)!;

  async function start() {
    const id = await prepareRun(master, "initial", at());
    const quay = arrivalOutput(), tide = tideOutput();
    quay.scenes[0] = { ...quay.scenes[0], place: "The old quay" };
    tide.scenes[0] = { ...tide.scenes[0], place: "Stone steps" };
    await answer(id, bookOutput(), [quay, tide]);
    await apply(id);
    await edit({ type: "add", kind: "location", values: { name: "Vell", type: "city" } });
  }

  it("saves a place's conditions, promoting a label place they point at, and clears them", async () => {
    await start();
    const steps = await place("Stone steps"), vell = "map-a-vell";
    await set(`place:${steps.id}`, { conditions: [{ to: vell, distance: { min: "2", max: "4", unit: "days", mode: "horse" }, direction: "e", quote: " A few days' ride " }] });
    const saved = (await open()).data.map!.locations.find(({ id }) => id === steps.id)!;
    expect(saved.conditions).toEqual([{ to: "a-vell", distance: { min: 2, max: 4, unit: "days", mode: "horse" }, direction: "e", quote: "A few days' ride" }]);
    expect(validateManuscript((await open()).data).issues).toBeUndefined();
    await set(`place:${steps.id}`, { conditions: [] });
    expect((await open()).data.map!.locations.find(({ id }) => id === steps.id)!.conditions).toBeUndefined();
    // A scene label can be the target too: it becomes a location.
    const quay = await place("The old quay");
    await set(`place:${steps.id}`, { conditions: [{ to: quay.id, relation: "in-sight" }] });
    expect((await open()).data.map!.locations.find(({ id }) => id === quay.id)).toBeDefined();
  });

  it("refuses itself, an unknown place, bad numbers and a condition with nothing in it", async () => {
    await start();
    const steps = await place("Stone steps");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: steps.id, direction: "e" }] })).rejects.toThrow("cannot be measured from itself");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: "map-gone", direction: "e" }] })).rejects.toThrow("no longer in the project");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: "map-a-vell", distance: { min: "x", unit: "km" } }] })).rejects.toThrow("must be a number");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: "map-a-vell", distance: { min: "-3", unit: "km" } }] })).rejects.toThrow("must be a number");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: "map-a-vell", distance: { min: "5", max: "2", unit: "km" } }] })).rejects.toThrow("minimum distance is above");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: "map-a-vell" }] })).rejects.toThrow("distance, a direction or a relation");
    await expect(set(`place:${steps.id}`, { conditions: [{ to: "map-a-vell", direction: "up" }] })).rejects.toThrow();
    await expect(set(`place:${steps.id}`, { conditions: "east" })).rejects.toThrow("list of conditions");
  });
});

describe("conditions from a run", () => {
  useRunProject();
  const places = [{ id: "vell", name: "Vell" }, { id: "collis", name: "Collis Regis" }, { id: "inn", name: "The Gull" }];

  /** An analysed project whose master has locations and a scene place no location has, with chapter 2 changed so an update can run. */
  async function withPlaces(author: object = {}, options: { places?: boolean; change?: boolean } = {}) {
    await firstRun();
    const raw = await read("manuscript.json");
    raw.scenes[0].place = "The old quay";
    await writeFile(path.join(folder, "manuscript.json"), JSON.stringify({ ...raw, map: { locations: places } }));
    if (Object.keys(author).length) await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...(await read("manuscript.author.json")), ...author }));
    if (options.change ?? true) await writeFile(path.join(temporary, "Chapters", "02 Tide.md"), "The tide rose.\n\nHe ran.");
    return prepareRun(master, "update", at(), { places: options.places });
  }
  const propose = (id: string, locations: object[]) => answer(id, bookOutput({ locations } as never), [tideOutput()]);
  const mediara = { to: "vell", distance: { min: 2, max: 4, unit: "days", mode: "horse" }, direction: "e", quote: "A few days' ride east" };

  it("checks conditions: known other place, a quote, and good numbers", async () => {
    const id = await withPlaces();
    await propose(id, [
      { id: "collis", conditions: [{ to: "nowhere", direction: "e", quote: "q" }] }, { id: "inn", conditions: [{ to: "inn", direction: "e", quote: "q" }] },
      { id: "vell", conditions: [{ to: "collis", direction: "w" }] },
    ]);
    const found = (await problems(id)).join("\n");
    expect(found).toContain('locations.0.conditions.0.to: "nowhere" is not a location or place');
    expect(found).toContain('locations.1.conditions.0.to: "inn" cannot be measured from itself');
    expect(found).toContain("locations.2.conditions.0.quote: Give the words of the text");
  });

  it("refuses bad numbers and conditions with nothing in them", async () => {
    const id = await withPlaces();
    await propose(id, [{ id: "vell", conditions: [{ to: "collis", distance: { min: 9, max: 2, unit: "days" }, quote: "q" }, { to: "collis", quote: "q" }] }]);
    const found = (await problems(id)).join("\n");
    expect(found).toContain("The minimum distance is above the maximum.");
    expect(found).toContain("Give a distance, a direction or a relation.");
  });

  it("shows a proposal in plain words and applies it", async () => {
    const id = await withPlaces();
    await propose(id, [{ id: "collis", conditions: [mediara] }]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    const section = review!.sections.find(({ title }) => title === "Place types, parents, conditions and population")!;
    const [change] = section.changed;
    expect(change.label).toBe("Collis Regis");
    expect(change.fields).toEqual([{ field: "conditions", before: undefined, after: [mediara] }]);
    const names = { locations: { vell: "Vell" } } as unknown as ValueNames;
    expect(showValue(change.fields[0].after, "conditions", names)).toBe("2–4 days by horse from Vell; east of Vell");
    await apply(id);
    expect((await open()).data.map!.locations.find(({ id: place }) => place === "collis")!.conditions).toEqual([mediara]);
  });

  it("never overrides conditions the author set", async () => {
    const own = [{ to: "vell", direction: "n" }];
    const id = await withPlaces({ overrides: { "location:collis": { conditions: { value: own, aiWas: null } } } });
    expect((await read(`runs/${id}/context.json`)).locations).toContainEqual(expect.objectContaining({ id: "collis", authorSet: ["conditions"] }));
    await propose(id, [{ id: "collis", conditions: [mediara] }, { id: "inn", conditions: [mediara] }]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    expect(review!.kept.map(({ label, fields }) => [label, fields.map(({ field, mine, proposed }) => [field, mine, proposed])])).toEqual([["Collis Regis", [["conditions", own, [mediara]]]]]);
    await apply(id);
    const { data } = await open();
    expect(data.map!.locations.find(({ id: place }) => place === "collis")!.conditions).toEqual(own);
    expect(data.map!.locations.find(({ id: place }) => place === "inn")!.conditions).toEqual([mediara]);
  });

  it("lets a run type a place known only from a scene label, which becomes a location with its scenes still linked", async () => {
    const id = await withPlaces();
    const label = (await read(`runs/${id}/context.json`)).locations.find((entry: { label?: boolean }) => entry.label);
    expect(label).toMatchObject({ name: "The old quay", label: true });
    expect(label.id).toMatch(/^name-[a-f0-9]{20}$/);
    await propose(id, [{ id: label.id, type: "port", parentId: "vell", conditions: [{ to: "vell", relation: "coast", quote: "on the quay" }] },
      { id: "inn", parentId: label.id }]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    expect(review!.sections.find(({ title }) => title.startsWith("Place types"))!.added).toEqual([{ id: label.id, label: "The old quay" }]);
    await apply(id);
    const { data } = await open();
    expect(data.map!.locations.find((entry) => entry.id === label.id)).toMatchObject({ name: "The old quay", type: "port", parentId: "vell" });
    expect(data.map!.locations.find((entry) => entry.id === "inn")!.parentId).toBe(label.id);
    const quay = buildPlaces(data).places.get(label.id)!;
    expect(quay.mapLocationId).toBe(label.id);
    expect(quay.scenes.map(({ id: scene }) => scene)).toEqual(["quay"]);
    expect(validateManuscript(data).issues).toBeUndefined();
  });

  it("makes a label place a target of conditions too, and leaves a place the author made as theirs", async () => {
    const id = await withPlaces({ added: { characters: [], locations: [{ id: "a-yard", name: "Yard" }], glossary: [], plotlines: [], objects: [], threads: [], facts: [] } });
    const label = (await read(`runs/${id}/context.json`)).locations.find((entry: { label?: boolean }) => entry.label);
    await propose(id, [{ id: "inn", conditions: [{ to: label.id, direction: "s", quote: "south of the quay" }] }, { id: "a-yard", type: "castle" }]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    expect(review!.kept).toEqual([expect.objectContaining({ label: "Yard", fields: [{ field: "type", mine: undefined, proposed: "castle" }] })]);
    await apply(id);
    const { data } = await open();
    expect(data.map!.locations.find((entry) => entry.id === label.id)).toEqual({ id: label.id, name: "The old quay" });
    expect(data.map!.locations.find((entry) => entry.id === "a-yard")!.type).toBeUndefined();
    expect(JSON.parse(await readFile(master, "utf8")).map.locations.some((entry: { id: string }) => entry.id === "a-yard")).toBe(false);
  });

  it("refuses scenes that point at a label place before it is a location", async () => {
    const id = await withPlaces();
    const label = (await read(`runs/${id}/context.json`)).locations.find((entry: { label?: boolean }) => entry.label);
    const tide = tideOutput();
    tide.scenes[0] = { ...tide.scenes[0], locationId: label.id } as never;
    await answer(id, bookOutput(), [tide]);
    expect((await problems(id)).join("\n")).toContain("is not a location in context.json");
  });

  it("can be started for the places alone, and says so in the request and the prompt", async () => {
    await firstRun();
    const raw = await read("manuscript.json");
    await writeFile(path.join(folder, "manuscript.json"), JSON.stringify({ ...raw, map: { locations: places } }));
    await expect(prepareRun(master, "update", at())).rejects.toThrow("Nothing changed");
    const id = await prepareRun(master, "update", at(), { places: true });
    const run = await request(id);
    expect(requestSchema.parse(run).places).toBe(true);
    expect(run.chapters.every((chapter) => !chapter.required)).toBe(true);
    expect(run.chapters.every((chapter) => chapter.snapshots.every((snapshot) => snapshot.read))).toBe(true);
    const prompt = await readFile(path.join(folder, "runs", id, "prompt.md"), "utf8");
    expect(prompt).toContain("This run covers the places too");
    expect(prompt).toContain("No chapter text changed");
    // The agent writes no chapter: only the book's own records and the proposals.
    await answer(id, bookOutput({ locations: [{ id: "inn", conditions: [{ to: "vell", direction: "s", quote: "south of Vell" }] }] } as never), []);
    expect(await problems(id)).toEqual([]);
    await apply(id);
    expect((await open()).data.map!.locations.find(({ id: place }) => place === "inn")!.conditions).toHaveLength(1);
  });
});
