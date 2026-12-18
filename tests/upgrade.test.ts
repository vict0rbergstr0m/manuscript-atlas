import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readChapterSource } from "../lib/chapter-source";
import { rememberedProjectSource, rememberManuscript, rememberProjectSource, localManuscriptId } from "../lib/local-manuscripts";
import { updateStatus } from "../lib/runs";
import { loadManuscript, openSelectedManuscript } from "../lib/manuscript";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { loadUpgradePreview, upgradeProject } from "../lib/upgrade-project";
import { bookV1, folder } from "./fixtures";

let temporary: string;
let master: string;

beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "atlas-upgrade-"));
  vi.stubEnv("ATLAS_STATE_DIR", path.join(temporary, "state"));
  master = path.join(temporary, "Atlas", "book.json");
  await mkdir(path.join(temporary, "Atlas"));
  await mkdir(path.join(temporary, "Chapters", "Archive"), { recursive: true });
  for (const file of folder.files) await writeFile(path.resolve(temporary, "Atlas", file), "Text.");
  await writeFile(master, JSON.stringify(bookV1()));
  await rememberManuscript(master);
  await rememberProjectSource(master, path.join(temporary, "Chapters"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true, force: true });
});

const json = async (name: string) => JSON.parse(await readFile(path.join(temporary, "Atlas", name), "utf8"));

async function open() {
  const project = await loadManuscript(localManuscriptId(master));
  if ("error" in project) throw new Error(project.error);
  return project;
}

async function upgrade(protect = false, picks: Record<string, string> = {}) {
  const preview = await loadUpgradePreview(master);
  return upgradeProject(master, preview.revision, { picks, protect });
}

describe("upgrade", () => {
  it("previews without writing", async () => {
    const preview = await loadUpgradePreview(master);
    expect(preview.chapterFolder).toBe("../Chapters");
    expect(preview.chapters.filter(({ files }) => !files.length).map(({ id }) => id)).toEqual(["three"]);
    expect(preview.unconfirmed).toEqual(["../Chapters/03 Ebb rewrite.md", "../Chapters/03 Ebb.md"]);
    expect(preview.categories.map(({ id, name }) => [id, name])).toEqual([["main-story", "Main Story"]]);
    expect(await readdir(path.join(temporary, "Atlas"))).toEqual(["book.json"]);
  });

  it("keeps every record and ID and backs up the master", async () => {
    const before = await open();
    const original = await readFile(master, "utf8");
    const { backup } = await upgrade(false, { three: "../Chapters/03 Ebb.md" });
    expect(await readFile(backup, "utf8")).toBe(original);

    const after = await open();
    expect(after.layers?.warnings).toEqual([]);
    const ids = (data: typeof after.data) => [data.chapters, data.scenes, data.characters, data.plotlines,
      data.glossary ?? [], data.acts, data.map?.locations ?? []].map((list) => list.map(({ id }) => id));
    expect(ids(after.data)).toEqual(ids(before.data));
    expect(after.data.plotConnections).toEqual(before.data.plotConnections);
    expect(after.data.map).toEqual(before.data.map);
    expect(after.data.placeDetails).toEqual(before.data.placeDetails);
    expect(after.data.chapters[0].characterLocations).toEqual(before.data.chapters[0].characterLocations);
    expect(after.data.chapters[2].sourcePath).toBe("../Chapters/03 Ebb.md");

    const analysis = await json("book.json");
    expect(analysis).toMatchObject({ schemaVersion: 2, customNote: "kept", analysis: { chapters: {} } });
    expect(analysis).not.toHaveProperty("map");
    expect(analysis).not.toHaveProperty("placeDetails");
    expect(analysis.chapters[0]).not.toHaveProperty("characterLocations");
    expect(analysis.plotlines.map(({ category }: { category: string }) => category)).toEqual(["main-story", "main-story"]);
    expect((await json("book.setup.json")).chapters.map(({ files }: { files: string[] }) => files.length)).toEqual([1, 2, 1]);
    expect((await json("book.author.json")).overrides).toEqual({});
    await expect(upgrade()).rejects.toThrow("cannot be upgraded again");
  });

  it("protects glossary, plot tags and place aliases when asked", async () => {
    await upgrade(true);
    const author = await json("book.author.json");
    expect(author.added.glossary.map(({ id }: { id: string }) => id)).toEqual(["ledger"]);
    expect(Object.keys(author.overrides)).toEqual(["plot:debt", "plot:bond"]);
    expect(author.placeAliases).toEqual({ "The Quay": ["the dock"] });
  });

  it("refuses a stale preview and a file picked twice", async () => {
    const preview = await loadUpgradePreview(master);
    await expect(upgradeProject(master, preview.revision, { picks: { three: "../Chapters/02 Tide.md" }, protect: false }))
      .rejects.toThrow("not a free file");
    await writeFile(master, JSON.stringify({ ...bookV1(), title: "Changed" }));
    await expect(upgradeProject(master, preview.revision, { picks: {}, protect: false })).rejects.toThrow("changed");
    expect(await readdir(path.join(temporary, "Atlas"))).toEqual(["book.json"]);
  });

  it("does not open layer files as masters", async () => {
    await upgrade();
    for (const name of ["book.setup.json", "book.author.json"]) {
      expect(await openSelectedManuscript(path.join(temporary, "Atlas", name))).toHaveProperty("error");
    }
  });
});

describe("a chapter folder outside the master's folder", () => {
  beforeEach(async () => {
    await rememberProjectSource(master, await realpath(path.join(temporary, "Atlas")));
  });
  const chapters = () => path.join(temporary, "Chapters");
  const readable = async () => (await readChapterSource(master, "../Chapters/01 Arrival.md")).markdown;

  it("is not listed or readable until the author confirms it", async () => {
    const preview = await loadUpgradePreview(master);
    expect(preview.folderPath).toBe(await realpath(chapters()));
    expect(preview.folderMessage).toContain("not been allowed");
    expect(preview.unconfirmed).toEqual([]);
    await expect(upgradeProject(master, preview.revision, { picks: {}, protect: false })).rejects.toThrow("Confirm the chapter folder");
    expect(await readdir(path.join(temporary, "Atlas"))).toEqual(["book.json"]);
    expect(await readable()).toBeUndefined();

    const confirmed = await loadUpgradePreview(master, preview.folderPath);
    expect(confirmed.folderMessage).toBeUndefined();
    expect(confirmed.outside).toEqual([]);
    expect(confirmed.unconfirmed).toContain("../Chapters/03 Ebb.md");
    // Looking does not grant anything.
    expect(await readable()).toBeUndefined();

    await upgradeProject(master, confirmed.revision, { picks: {}, protect: false, folder: confirmed.folderPath });
    expect(await rememberedProjectSource(await realpath(master))).toBe(await realpath(chapters()));
    expect(await readable()).toBe("Text.");
    expect((await json("book.setup.json")).chapterFolder).toBe("../Chapters");
    expect((await updateStatus(master)).missing).toEqual([]);
  });

  it("works when the folder is reached through a link", async () => {
    await rename(chapters(), path.join(temporary, "Elsewhere"));
    await symlink(path.join(temporary, "Elsewhere"), chapters());
    const preview = await loadUpgradePreview(master);
    expect(preview.folderPath).toBe(await realpath(path.join(temporary, "Elsewhere")));
    await upgradeProject(master, preview.revision, { picks: {}, protect: false, folder: preview.folderPath });
    expect(await readable()).toBe("Text.");
  });

  it("warns when another folder leaves chapter files out", async () => {
    await mkdir(path.join(temporary, "Other"));
    const preview = await loadUpgradePreview(master, path.join(temporary, "Other"));
    expect(preview.chapterFolder).toBe("../Other");
    expect(preview.outside).toHaveLength(3);
    await expect(loadUpgradePreview(master, "Chapters")).rejects.toThrow("full path");
  });
});

describe("edits after upgrading", () => {
  it("go to the author file and leave the master alone", async () => {
    await upgrade();
    const analysis = await readFile(master, "utf8");
    const save = async (change: Parameters<typeof saveManuscriptEdit>[2]) =>
      saveManuscriptEdit(master, (await open()).revision!, change);

    await save({ kind: "plot", id: "debt", category: "Money", characterIds: ["ada"] });
    await save({ kind: "location", id: "quay", x: 50, y: 60 });
    const counting = [...(await import("../lib/places")).buildPlaces((await open()).data).places.values()]
      .find(({ name }) => name === "Counting house")!;
    await save({ kind: "place", id: counting.id, x: 1, y: 2 });
    await save({ kind: "place-description", id: "map-quay", description: "" });

    expect(await readFile(master, "utf8")).toBe(analysis);
    const author = await json("book.author.json");
    // Unchanged tags stay with the AI.
    expect(author.overrides["plot:debt"]).toEqual({ category: { value: "money", aiWas: "main-story" } });
    expect(author.overrides["scene:s2"]).toEqual({ locationId: { value: counting.id, aiWas: null } });
    expect((await json("book.setup.json")).categories.map(({ id }: { id: string }) => id)).toEqual(["main-story", "money"]);

    const { data, layers } = await open();
    expect(layers?.warnings).toEqual([]);
    expect(data.plotlines[0].category).toBe("Money");
    expect(data.map?.locations).toEqual([
      { id: "quay", name: "The Quay", x: 50, y: 60 },
      { id: counting.id, name: "Counting house", x: 1, y: 2 },
    ]);
    expect(data.scenes[1].locationId).toBe(counting.id);
    expect(data.placeDetails).toBeUndefined();
  });

  it("of records need the upgrade", async () => {
    const { revision } = await open();
    const before = await readFile(master, "utf8");
    await expect(saveManuscriptEdit(master, revision!, { kind: "record", action: { type: "remove", key: "character:bo" } }))
      .rejects.toThrow("Upgrade");
    expect(await readFile(master, "utf8")).toBe(before);
  });

  it("are refused when a project file changed in the meantime", async () => {
    await upgrade();
    const { revision } = await open();
    await writeFile(path.join(temporary, "Atlas", "book.author.json"), JSON.stringify({ schemaVersion: 2 }));
    await expect(saveManuscriptEdit(master, revision!, { kind: "location", id: "quay", x: 1, y: 1 })).rejects.toThrow("changed");
  });
});

describe("map edits", () => {
  const saved = async (change: Parameters<typeof saveManuscriptEdit>[2]) => saveManuscriptEdit(master, (await open()).revision!, change);
  const location = async (id: string) => (await open()).data.map?.locations.find((entry) => entry.id === id);

  it("keep the reach, settings and position in the author file of an upgraded project", async () => {
    await upgrade();
    const analysis = await readFile(master, "utf8");
    await saved({ kind: "location", id: "quay", x: 50, y: 60 });
    await saved({ kind: "reach", id: "map-quay", reach: 12 });
    await saved({ kind: "map-settings", seed: 7 });
    await saved({ kind: "map-settings", widthKm: 250 });
    expect(await readFile(master, "utf8")).toBe(analysis);
    expect((await json("book.author.json")).map).toMatchObject({ seed: 7, widthKm: 250, locations: [{ id: "quay", x: 50, y: 60, reach: 12 }] });
    expect((await open()).data.map).toMatchObject({ seed: 7, widthKm: 250 });
    expect(await location("quay")).toMatchObject({ x: 50, y: 60, reach: 12 });

    await saved({ kind: "reach", id: "map-quay", reach: null });
    await saved({ kind: "unplace", id: "map-quay" });
    const quay = await location("quay");
    expect(quay).toEqual({ id: "quay", name: "The Quay", hidden: true });
    // Placing again keeps the place; the map settings stay.
    await saved({ kind: "place", id: "map-quay", x: 5, y: 6 });
    expect(await location("quay")).toMatchObject({ x: 5, y: 6 });
    expect((await open()).data.map).toMatchObject({ seed: 7, widthKm: 250 });
  });

  it("put a place inside another while placing it, and promote a place of scene labels", async () => {
    await upgrade();
    const { buildPlaces } = await import("../lib/places");
    const counting = [...buildPlaces((await open()).data).places.values()].find(({ name }) => name === "Counting house")!;
    expect(counting.mapLocationId).toBeUndefined();
    await saved({ kind: "place", id: counting.id, x: 51, y: 61, parentId: "map-quay" });
    expect(await location(counting.id)).toMatchObject({ x: 51, y: 61, parentId: "quay" });
    expect((await open()).layers?.warnings).toEqual([]);
    await expect(saved({ kind: "place", id: "map-quay", x: 1, y: 1, parentId: counting.id })).rejects.toThrow("inside itself");
  });

  it("refuse reach and removal for a place that is not on the map yet", async () => {
    await upgrade();
    const { buildPlaces } = await import("../lib/places");
    const counting = [...buildPlaces((await open()).data).places.values()].find(({ name }) => name === "Counting house")!;
    await expect(saved({ kind: "reach", id: counting.id, reach: 5 })).rejects.toThrow("not on the map");
    await expect(saved({ kind: "unplace", id: counting.id })).rejects.toThrow("not on the map");
  });

  it("work in a master that is not upgraded, except for parents", async () => {
    await saved({ kind: "location", id: "quay", x: 50, y: 60 });
    await saved({ kind: "reach", id: "map-quay", reach: 9 });
    await saved({ kind: "map-settings", seed: 3, widthKm: 120 });
    expect((await json("book.json")).map).toMatchObject({ seed: 3, widthKm: 120, locations: [{ id: "quay", x: 50, y: 60, reach: 9 }] });
    await saved({ kind: "unplace", id: "map-quay" });
    expect(await location("quay")).toEqual({ id: "quay", name: "The Quay", reach: 9, hidden: true });
    await expect(saved({ kind: "place", id: "map-quay", x: 1, y: 2, parentId: "map-quay" })).rejects.toThrow("Upgrade");
  });

  it.each([false, true])("keeps removed automatic places off both maps until placed again (layered: %s)", async (layered) => {
    const book = { ...bookV1(), map: { locations: [
      { id: "quay", name: "The Quay", type: "city", x: 50, y: 50 },
      { id: "ward", name: "Ward", type: "district", parentId: "quay" },
      { id: "inn", name: "Inn", type: "inn", parentId: "ward" },
      { id: "town", name: "Town", type: "town", conditions: [{ to: "quay", direction: "e" }] },
    ] } };
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const { buildPlaces } = await import("../lib/places");
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildWorld, buildCity, mapInput } = await import("../lib/map-gen");
    const input = async () => {
      const { data } = await open();
      return mapInput(buildMapPlaces(data, buildPlaces(data)), [], 1, 400);
    };
    const before = await input();
    expect(buildWorld(before).autoPlaced["map-town"]).toBeDefined();
    expect(buildCity(before, "map-quay")?.autoPlaced["map-ward"]).toBeDefined();
    await saved({ kind: "batch", changes: [
      { kind: "unplace", id: "map-town" },
      { kind: "unplace", id: "map-ward" },
    ] });
    const removed = await input();
    expect(buildWorld(removed).autoPlaced["map-town"]).toBeUndefined();
    const city = buildCity(removed, "map-quay")!;
    expect(city.autoPlaced["map-ward"]).toBeUndefined();
    expect(city.autoPlaced["map-inn"]).toBeDefined();
    await saved({ kind: "place", id: "map-ward", x: 51, y: 51 });
    await saved({ kind: "place", id: "map-town", x: 60, y: 50 });
    const restored = await input();
    expect(buildCity(restored, "map-quay")?.labels.some(({ id }) => id === "map-ward")).toBe(true);
    expect(buildWorld(restored).markers.some(({ id }) => id === "map-town")).toBe(true);
  });
});

describe("blob edits", () => {
  const saved = async (change: Parameters<typeof saveManuscriptEdit>[2]) => saveManuscriptEdit(master, (await open()).revision!, change);
  const blobs = async () => (await open()).data.map?.locations.find((entry) => entry.id === "quay")?.blobs;
  const feature = async (edit: Parameters<typeof saveManuscriptEdit>[2] extends infer C ? C extends { kind: "feature"; edit: infer E } ? E : never : never) => (await saved({ kind: "feature", edit }))!;
  const walk = async () => {
    await saved({ kind: "blob", id: "map-quay", edit: { action: "add", x: 10, y: 20, reach: 5 } });
    await saved({ kind: "blob", id: "map-quay", edit: { action: "add", x: 30, y: 40, reach: 6 } });
    await saved({ kind: "blob", id: "map-quay", edit: { action: "move", index: 0, x: 11, y: 21 } });
    await saved({ kind: "blob", id: "map-quay", edit: { action: "reach", index: 1, reach: 8 } });
    expect(await blobs()).toEqual([{ x: 11, y: 21, reach: 5 }, { x: 30, y: 40, reach: 8 }]);
    await expect(saved({ kind: "blob", id: "map-quay", edit: { action: "move", index: 2, x: 1, y: 1 } })).rejects.toThrow("no longer");
    await saved({ kind: "blob", id: "map-quay", edit: { action: "remove", index: 0 } });
    expect(await blobs()).toEqual([{ x: 30, y: 40, reach: 8 }]);
    await saved({ kind: "blob", id: "map-quay", edit: { action: "remove", index: 0 } });
    expect(await blobs()).toBeUndefined();
  };

  it("add, move, resize and remove the blobs of a place in the author file", async () => {
    await upgrade();
    const analysis = await readFile(master, "utf8");
    await walk();
    expect(await readFile(master, "utf8")).toBe(analysis);
    expect((await json("book.author.json")).map.locations[0].blobs).toBeUndefined();
  });

  it("keep the blobs of the analysis until the author's list replaces them", async () => {
    await upgrade();
    const book = await json("book.json");
    book.map = { locations: [{ id: "quay", name: "The Quay", blobs: [{ x: 5, y: 5, reach: 4 }] }] };
    await writeFile(master, JSON.stringify(book));
    expect(await blobs()).toEqual([{ x: 5, y: 5, reach: 4 }]);
    await saved({ kind: "blob", id: "map-quay", edit: { action: "add", x: 9, y: 9, reach: 3 } });
    expect(await blobs()).toEqual([{ x: 5, y: 5, reach: 4 }, { x: 9, y: 9, reach: 3 }]);
    await saved({ kind: "blob", id: "map-quay", edit: { action: "remove", index: 0 } });
    await saved({ kind: "blob", id: "map-quay", edit: { action: "remove", index: 0 } });
    expect(await blobs()).toEqual([]);
    expect((await json("book.json")).map.locations[0].blobs).toEqual([{ x: 5, y: 5, reach: 4 }]);
  });

  it("work in a master that is not upgraded", async () => {
    await walk();
    expect((await json("book.json")).map.locations[0]).not.toHaveProperty("blobs");
    await expect(saved({ kind: "blob", id: "nowhere", edit: { action: "add", x: 1, y: 1, reach: 2 } })).rejects.toThrow("not on the map");
  });

  it("edit the blobs of an unnamed feature, in both kinds of project", async () => {
    for (const layered of [true, false]) {
      if (layered) await upgrade();
      const id = await feature({ action: "add", type: "sea", x: 20, y: 30 });
      await feature({ action: "blob", id, blob: { action: "add", x: 30, y: 30, reach: 6 } });
      await feature({ action: "blob", id, blob: { action: "add", x: 40, y: 30, reach: 7 } });
      await feature({ action: "blob", id, blob: { action: "move", index: 1, x: 41, y: 31 } });
      await feature({ action: "blob", id, blob: { action: "reach", index: 0, reach: 9 } });
      const own = async () => ((await open()).data.map?.features ?? []).find((entry) => entry.id === id);
      expect(await own()).toEqual({ id, type: "sea", x: 20, y: 30, blobs: [{ x: 30, y: 30, reach: 9 }, { x: 41, y: 31, reach: 7 }] });
      await expect(saved({ kind: "feature", edit: { action: "blob", id, blob: { action: "remove", index: 5 } } })).rejects.toThrow("no longer");
      await feature({ action: "blob", id, blob: { action: "remove", index: 0 } });
      await feature({ action: "blob", id, blob: { action: "remove", index: 0 } });
      expect(await own()).toEqual({ id, type: "sea", x: 20, y: 30 });
      await feature({ action: "remove", id });
    }
  });
});

describe("feature edits", () => {
  const saved = async (change: Parameters<typeof saveManuscriptEdit>[2]) => saveManuscriptEdit(master, (await open()).revision!, change);
  const feature = async (edit: Parameters<typeof saveManuscriptEdit>[2] extends infer C ? C extends { kind: "feature"; edit: infer E } ? E : never : never) => (await saved({ kind: "feature", edit }))!;
  const features = async () => (await open()).data.map?.features ?? [];

  it.each([false, true])("persists road controls and editable crossroads without changing analysis (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    Object.assign(book.map, { features: [{ id: "f-old", type: "village", x: 35, y: 50 }] });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const original = await readFile(master, "utf8"), pin = (await open()).data.map!.locations[0];
    await saved({ kind: "auto-roads", id: "map-quay", autoRoads: false });
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")).toMatchObject({ x: pin.x, y: pin.y, autoRoads: false });
    await feature({ action: "auto-roads", id: "f-old", autoRoads: false });
    expect(await features()).toContainEqual({ id: "f-old", type: "village", x: 35, y: 50, autoRoads: false });
    const project = await open();
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildPlaces } = await import("../lib/places");
    const { mapInput } = await import("../lib/map-gen");
    expect(mapInput(buildMapPlaces(project.data, buildPlaces(project.data)), await features(), 5, 400).places
      .filter(({ id }) => id === "map-quay" || id === "f-old").map(({ autoRoads }) => autoRoads)).toEqual([false, false]);
    if (layered) {
      expect(await readFile(master, "utf8")).toBe(original);
      await feature({ action: "promote", id: "f-old", name: "Reedham" });
      expect((await open()).data.map!.locations.find(({ name }) => name === "Reedham")!.autoRoads).toBe(false);
    }
    const id = await feature({ action: "add", type: "crossroads", x: 50, y: 55 });
    await feature({ action: "move", id, x: 51, y: 45 });
    expect(await features()).toContainEqual({ id, type: "crossroads", x: 51, y: 45 });
    await expect(feature({ action: "auto-roads", id, autoRoads: false })).rejects.toThrow("Choose a settlement");
    await feature({ action: "remove", id });
    expect((await features()).some((entry) => entry.id === id)).toBe(false);
    await saved({ kind: "auto-roads", id: "map-quay", autoRoads: true });
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")!.autoRoads).toBe(true);
  });

  it.each([false, true])("persists a district wall and refuses other places (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "district" });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const original = await readFile(master, "utf8"), pin = (await open()).data.map!.locations[0];
    await saved({ kind: "district-wall", id: "map-quay", walled: true });
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")).toMatchObject({ x: pin.x, y: pin.y, walled: true });
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildPlaces } = await import("../lib/places");
    const { mapInput } = await import("../lib/map-gen");
    const project = await open();
    expect(mapInput(buildMapPlaces(project.data, buildPlaces(project.data)), [], 5, 400).places.find(({ id }) => id === "map-quay")!.walled).toBe(true);
    if (layered) expect(await readFile(master, "utf8")).toBe(original);
    await saved({ kind: "district-wall", id: "map-quay", walled: false });
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")!.walled).toBe(false);
  });

  it.each([false, true])("persists a wall shape and a place on the wall, and undoes both (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "district" });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const original = await readFile(master, "utf8");
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildPlaces } = await import("../lib/places");
    const { mapInput } = await import("../lib/map-gen");
    const input = async () => { const project = await open(); return mapInput(buildMapPlaces(project.data, buildPlaces(project.data)), [], 5, 400).places.find(({ id }) => id === "map-quay")!; };
    await saved({ kind: "wall-shape", id: "map-quay", shape: 60 });
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")!.wallShape).toBe(60);
    expect((await input()).wallShape).toBe(60);
    if (layered) expect(await readFile(master, "utf8")).toBe(original);
    await saved({ kind: "wall-shape", id: "map-quay", shape: null });
    expect((await input()).wallShape).toBeUndefined();
    await expect(saved({ kind: "wall-shape", id: "map-quay", shape: 101 })).rejects.toThrow("Choose a wall shape");
  });

  it.each([false, true])("puts an inn on the wall and takes it off, but not a district (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "inn" });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const original = await readFile(master, "utf8");
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildPlaces } = await import("../lib/places");
    const { mapInput } = await import("../lib/map-gen");
    const onWall = async () => { const project = await open(); return mapInput(buildMapPlaces(project.data, buildPlaces(project.data)), [], 5, 400).places.find(({ id }) => id === "map-quay")!.onWall; };
    await saved({ kind: "on-wall", id: "map-quay", onWall: true });
    expect(await onWall()).toBe(true);
    if (layered) expect(await readFile(master, "utf8")).toBe(original);
    await saved({ kind: "on-wall", id: "map-quay", onWall: false });
    expect(await onWall()).toBeUndefined();
    await expect(saved({ kind: "wall-shape", id: "map-quay", shape: 20 })).rejects.toThrow("Choose a district");
  });

  it.each([false, true])("persists a district tint and undoes it (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "district" });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const original = await readFile(master, "utf8");
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildPlaces } = await import("../lib/places");
    const { mapInput } = await import("../lib/map-gen");
    const tint = async () => { const project = await open(); return mapInput(buildMapPlaces(project.data, buildPlaces(project.data)), [], 5, 400).places.find(({ id }) => id === "map-quay")!.tint; };
    await saved({ kind: "district-tint", id: "map-quay", tint: "plum" });
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")!.tint).toBe("plum");
    expect(await tint()).toBe("plum");
    if (layered) expect(await readFile(master, "utf8")).toBe(original);
    await saved({ kind: "district-tint", id: "map-quay", tint: null });
    expect(await tint()).toBeUndefined();
    expect((await open()).data.map!.locations.find(({ id }) => id === "quay")!.tint).toBeUndefined();
  });

  it("refuses to tint a place that is not a district", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    await writeFile(master, JSON.stringify(book));
    await expect(saved({ kind: "district-tint", id: "map-quay", tint: "plum" })).rejects.toThrow("Choose a district");
  });

  it("refuses to put a district on a wall", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "district" });
    await writeFile(master, JSON.stringify(book));
    await expect(saved({ kind: "on-wall", id: "map-quay", onWall: true })).rejects.toThrow("Choose a place inside");
  });

  it("refuses a wall for a place that is not a district", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    await writeFile(master, JSON.stringify(book));
    await expect(saved({ kind: "district-wall", id: "map-quay", walled: true })).rejects.toThrow("Choose a district");
  });

  it.each([false, true])("persists named and unnamed populations, density and promotion (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "town" });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const analysis = await readFile(master, "utf8");
    const settings = { population: 12000, density: 6000 };
    await saved({ kind: "settlement", id: "map-quay", settings });
    expect((await open()).data.map?.locations.find(({ id }) => id === "quay")).toMatchObject(settings);
    if (layered) {
      expect(await readFile(master, "utf8")).toBe(analysis);
      expect((await json("book.author.json")).overrides["location:quay"].population.value).toBe(12000);
    }
    await saved({ kind: "settlement", id: "map-quay", settings: { density: 8000 } });
    expect((await open()).data.map?.locations.find(({ id }) => id === "quay")).toMatchObject({ population: 12000, density: 8000 });
    const id = await feature({ action: "add", type: "village", x: 50, y: 50 });
    await feature({ action: "settlement", id, settings });
    await feature({ action: "blob", id, blob: { action: "add", x: 50.1, y: 50, reach: 0.1 } });
    expect(await features()).toContainEqual({ id, type: "village", x: 50, y: 50, ...settings, blobs: [{ x: 50.1, y: 50, reach: 0.1 }] });
    if (layered) {
      await feature({ action: "promote", id, name: "Reedham" });
      expect((await open()).data.map?.locations.find(({ name }) => name === "Reedham")).toMatchObject({ ...settings, blobs: [{ x: 50.1, y: 50, reach: 0.1 }] });
    } else {
      await feature({ action: "settlement", id, settings: { population: null, density: null } });
      expect((await features()).find((entry) => entry.id === id)).toMatchObject({ population: null, density: null });
    }
    const water = await feature({ action: "add", type: "sea", x: 20, y: 30 });
    await expect(feature({ action: "settlement", id: water, settings })).rejects.toThrow("Choose a city");
  });

  it.each([false, true])("persists a city's layout choices and clears them with null (layered: %s)", async (layered) => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "town" });
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const analysis = await readFile(master, "utf8");
    const stored = async () => (await open()).data.map?.locations.find(({ id }) => id === "quay");
    await saved({ kind: "settlement", id: "map-quay", settings: { streets: "radial", mainStreets: 6, wall: "double", gates: 5, outskirts: "many", water: "coast", waterSide: "se" } });
    expect(await stored()).toMatchObject({ streets: "radial", mainStreets: 6, wall: "double", gates: 5, outskirts: "many", water: "coast", waterSide: "se" });
    // A layout edit leaves the size alone, and an edit of the size leaves the layout.
    await saved({ kind: "settlement", id: "map-quay", settings: { population: 9000 } });
    expect(await stored()).toMatchObject({ population: 9000, streets: "radial", wall: "double" });
    // Automatic and organic are what nothing stored means; null puts one back.
    await saved({ kind: "settlement", id: "map-quay", settings: { wall: "auto", streets: "organic", gates: null, water: "auto" } });
    const after = await stored();
    expect(after).toMatchObject({ mainStreets: 6, outskirts: "many" });
    expect(after).not.toHaveProperty("wall");
    expect(after).not.toHaveProperty("streets");
    expect(after).not.toHaveProperty("gates");
    // Automatic water stores nothing; the side the author chose stays until it is cleared.
    expect(after).not.toHaveProperty("water");
    expect(after).toMatchObject({ waterSide: "se" });
    await saved({ kind: "settlement", id: "map-quay", settings: { mainStreets: null, outskirts: null, waterSide: null } });
    const cleared = await stored();
    for (const key of ["streets", "mainStreets", "wall", "gates", "outskirts", "water", "waterSide"]) expect(cleared).not.toHaveProperty(key);
    if (layered) expect(await readFile(master, "utf8")).toBe(analysis);
    await expect(saved({ kind: "settlement", id: "map-quay", settings: { mainStreets: 9 } })).rejects.toThrow();
    await expect(saved({ kind: "settlement", id: "map-quay", settings: { water: "moat" } as never })).rejects.toThrow();
    // The engine's input carries the choices.
    await saved({ kind: "settlement", id: "map-quay", settings: { streets: "grid", wall: "none", water: "river" } });
    const { buildMapPlaces } = await import("../lib/map-list");
    const { buildPlaces } = await import("../lib/places");
    const { mapInput } = await import("../lib/map-gen");
    const project = await open();
    expect(mapInput(buildMapPlaces(project.data, buildPlaces(project.data)), [], 5, 400).places.find(({ id }) => id === "map-quay")).toMatchObject({ streets: "grid", wall: "none", water: "river" });
    // Unnamed settlements keep them through an edit, and a promotion carries them over (layered only).
    const id = await feature({ action: "add", type: "village", x: 50, y: 50 });
    await feature({ action: "settlement", id, settings: { streets: "mixed", outskirts: "none", gates: 3, water: "lake", waterSide: "nw" } });
    expect((await features()).find((entry) => entry.id === id)).toMatchObject({ streets: "mixed", outskirts: "none", gates: 3, water: "lake", waterSide: "nw" });
    await feature({ action: "settlement", id, settings: { gates: null } });
    expect((await features()).find((entry) => entry.id === id)).not.toHaveProperty("gates");
    if (layered) {
      await feature({ action: "promote", id, name: "Reedham" });
      expect((await open()).data.map?.locations.find(({ name }) => name === "Reedham")).toMatchObject({ streets: "mixed", outskirts: "none", water: "lake", waterSide: "nw" });
    }
  });

  it.each([false, true])("saves editable land blobs and restores water when removed (layered: %s)", async (layered) => {
    if (layered) await upgrade();
    const analysis = await readFile(master, "utf8");
    const { buildWorld, featureInput } = await import("../lib/map-gen");
    const world = async () => buildWorld({ seed: 5, widthKm: 400, ...featureInput(await features()) });
    await feature({ action: "add", type: "sea", x: 50, y: 50 });
    const before = await world();
    const id = await feature({ action: "add", type: "land", x: 50, y: 50 });
    await feature({ action: "reach", id, reach: 10 });
    await feature({ action: "blob", id, blob: { action: "add", x: 57, y: 50, reach: 8 } });
    await feature({ action: "move", id, x: 51, y: 50 });
    expect(await features()).toContainEqual({ id, type: "land", x: 51, y: 50, reach: 10, blobs: [{ x: 57, y: 50, reach: 8 }] });
    expect((await world()).areas.water).not.toEqual(before.areas.water);
    if (layered) expect(await readFile(master, "utf8")).toBe(analysis);
    await feature({ action: "remove", id });
    expect((await world()).areas.water).toEqual(before.areas.water);
  });

  it("add, move, resize and remove an unnamed feature in the author file", async () => {
    await upgrade();
    const analysis = await readFile(master, "utf8");
    const id = await feature({ action: "add", type: "village", x: 20, y: 30 });
    expect(id).toMatch(/^f-/);
    await feature({ action: "move", id, x: 25, y: 35 });
    await feature({ action: "reach", id, reach: 7 });
    expect(await features()).toEqual([{ id, type: "village", x: 25, y: 35, reach: 7 }]);
    expect(await readFile(master, "utf8")).toBe(analysis);
    expect((await json("book.author.json")).map.features).toHaveLength(1);
    await feature({ action: "reach", id, reach: null });
    expect(await features()).toEqual([{ id, type: "village", x: 25, y: 35 }]);
    await feature({ action: "remove", id });
    expect(await features()).toEqual([]);
    // They never become locations.
    expect((await open()).data.map?.locations.map(({ id: location }) => location)).toEqual(["quay"]);
  });

  it("add and remove a road, and drop the roads of a removed feature", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    await writeFile(master, JSON.stringify(book));
    await upgrade();
    const a = await feature({ action: "add", type: "town", x: 10, y: 10 });
    const b = await feature({ action: "add", type: "village", x: 50, y: 50 });
    const road = await feature({ action: "road", fromId: a, toId: b });
    await feature({ action: "road", fromId: b, toId: "quay" });
    await expect(saved({ kind: "feature", edit: { action: "road", fromId: b, toId: a } })).rejects.toThrow("already joined");
    await expect(saved({ kind: "feature", edit: { action: "road", fromId: a, toId: a } })).rejects.toThrow("two different");
    await expect(saved({ kind: "feature", edit: { action: "road", fromId: a, toId: "nowhere" } })).rejects.toThrow("two different");
    expect((await features()).filter(({ type }) => type === "road")).toHaveLength(2);
    await feature({ action: "unroad", id: road });
    expect((await features()).filter(({ type }) => type === "road")).toHaveLength(1);
    await feature({ action: "remove", id: b });
    expect((await features()).map(({ id }) => id)).toEqual([a]);
  });

  it("sets and clears the size of a road, and keeps one that came with the road", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    await writeFile(master, JSON.stringify(book));
    await upgrade();
    const a = await feature({ action: "add", type: "town", x: 10, y: 10 });
    const sized = await feature({ action: "road", fromId: a, toId: "quay", roadClass: "track" });
    const road = () => features().then((list) => list.find(({ id }) => id === sized));
    expect(await road()).toMatchObject({ type: "road", roadClass: "track" });
    await feature({ action: "roadclass", id: sized, roadClass: "king" });
    expect(await road()).toMatchObject({ roadClass: "king" });
    await feature({ action: "roadclass", id: sized, roadClass: null });
    expect(await road()).not.toHaveProperty("roadClass");
    await expect(saved({ kind: "feature", edit: { action: "roadclass", id: a, roadClass: "path" } })).rejects.toThrow("no longer");
    await expect(saved({ kind: "feature", edit: { action: "roadclass", id: "r-gone", roadClass: "path" } })).rejects.toThrow("no longer");
    expect((await features()).filter(({ type }) => type === "road")).toHaveLength(1);
  });

  it("adds a road when the author file leaves out empty sections", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    await writeFile(master, JSON.stringify(book));
    await upgrade();
    const a = await feature({ action: "add", type: "town", x: 10, y: 10 });
    const authorPath = path.join(path.dirname(master), "book.author.json");
    const { looks, placeDetails, ...trimmed } = await json("book.author.json");
    await writeFile(authorPath, JSON.stringify(trimmed));
    expect([looks, placeDetails]).toBeDefined();
    await feature({ action: "road", fromId: a, toId: "quay" });
    expect((await features()).filter(({ type }) => type === "road")).toHaveLength(1);
  });

  it("make a feature a location in one save, keeping its roads", async () => {
    const book = bookV1();
    Object.assign(book.map.locations[0], { type: "village" });
    await writeFile(master, JSON.stringify(book));
    await upgrade();
    const id = await feature({ action: "add", type: "forest", x: 40, y: 60 });
    await feature({ action: "reach", id, reach: 12 });
    await feature({ action: "road", fromId: id, toId: "quay" });
    const placeId = await feature({ action: "promote", id, name: "The Ashwood" });
    const data = (await open()).data;
    const made = data.map!.locations.find(({ name }) => name === "The Ashwood")!;
    expect(made).toMatchObject({ type: "forest", x: 40, y: 60, reach: 12 });
    expect(placeId).toContain(made.id);
    expect(data.map!.features).toEqual([expect.objectContaining({ type: "road", fromId: made.id, toId: "quay" })]);
    await expect(saved({ kind: "feature", edit: { action: "promote", id, name: "Again" } })).rejects.toThrow("no longer");
  });

  it.each([false, true])("rejects unroutable road edits without saving (layered: %s)", async (layered) => {
    if (layered) await upgrade();
    const sea = await feature({ action: "add", type: "sea", x: 50, y: 50 });
    const village = await feature({ action: "add", type: "village", x: 90, y: 50 });
    const before = await open();
    for (const [fromId, toId] of [[sea, village], [village, sea]]) {
      await expect(saved({ kind: "feature", edit: { action: "road", fromId, toId } })).rejects.toThrow("No land route");
    }
    await expect(saved({ kind: "batch", changes: [
      { kind: "feature", edit: { action: "road", fromId: sea, toId: village } },
    ] })).rejects.toThrow("No land route");
    expect((await open()).revision).toBe(before.revision);
    expect((await features()).filter(({ type }) => type === "road")).toEqual([]);
  });

  it("move and remove a feature that was in the master before the upgrade", async () => {
    const book = bookV1() as Record<string, any>;
    book.map = { ...book.map, features: [{ id: "f-old", type: "hills", x: 1, y: 2 }] };
    await writeFile(master, JSON.stringify(book));
    await upgrade();
    await feature({ action: "move", id: "f-old", x: 3, y: 4 });
    expect(await features()).toEqual([{ id: "f-old", type: "hills", x: 3, y: 4 }]);
    await feature({ action: "remove", id: "f-old" });
    expect(await features()).toEqual([]);
  });

  it("work in a master that is not upgraded, and keep the map height", async () => {
    const id = await feature({ action: "add", type: "lake", x: 5, y: 5 });
    await saved({ kind: "map-settings", heightKm: 90 });
    expect((await json("book.json")).map).toMatchObject({ heightKm: 90, features: [{ id, type: "lake", x: 5, y: 5 }] });
    await expect(saved({ kind: "feature", edit: { action: "promote", id, name: "Mere" } })).rejects.toThrow("Upgrade");
    await feature({ action: "remove", id });
    expect((await json("book.json")).map.features).toEqual([]);
  });
});

describe("edits that put the map back", () => {
  const saved = async (change: Parameters<typeof saveManuscriptEdit>[2]) => saveManuscriptEdit(master, (await open()).revision!, change);
  const feature = async (edit: Parameters<typeof saveManuscriptEdit>[2] extends infer C ? C extends { kind: "feature"; edit: infer E } ? E : never : never) => (await saved({ kind: "feature", edit }))!;
  const features = async () => (await open()).data.map?.features ?? [];
  const location = async (id: string) => (await open()).data.map?.locations.find((entry) => entry.id === id);
  const counting = async () => [...(await import("../lib/places")).buildPlaces((await open()).data).places.values()].find(({ name }) => name === "Counting house")!;

  it.each([false, true])("unplace a place that was never placed without marking it removed (layered: %s)", async (layered) => {
    const book = { ...bookV1(), map: { locations: [{ id: "quay", name: "The Quay", type: "city", x: 50, y: 50 }, { id: "town", name: "Town", type: "town" }] } };
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const original = await readFile(path.join(temporary, "Atlas", layered ? "book.author.json" : "book.json"), "utf8");
    await saved({ kind: "place", id: "map-town", x: 20, y: 30 });
    expect(await location("town")).toMatchObject({ x: 20, y: 30 });
    await saved({ kind: "unplace", id: "map-town", hidden: false });
    const town = await location("town");
    expect(town).toMatchObject({ id: "town" });
    expect(town).not.toHaveProperty("x");
    expect(town).not.toHaveProperty("hidden");
    // The place is suggested again, as before; the author's file has no pin left over.
    if (layered) expect(await readFile(path.join(temporary, "Atlas", "book.author.json"), "utf8")).toBe(original);
    await saved({ kind: "unplace", id: "map-quay" });
    expect(await location("quay")).toMatchObject({ hidden: true });
    await saved({ kind: "unplace", id: "map-quay", hidden: false });
    expect(await location("quay")).not.toHaveProperty("hidden");
  });

  it("puts a place back outside its parent, and leaves the author's overrides as they were", async () => {
    await upgrade();
    const original = await json("book.author.json");
    const place = await counting();
    await saved({ kind: "place", id: place.id, x: 51, y: 61, parentId: "map-quay" });
    expect(await location(place.id)).toMatchObject({ parentId: "quay" });
    await saved({ kind: "parent", id: place.id, parentId: null });
    expect(await location(place.id)).not.toHaveProperty("parentId");
    await saved({ kind: "unplace", id: place.id, hidden: false });
    const author = await json("book.author.json");
    // Only the scene's label is left, which the placing wrote and which says the same as before.
    expect(Object.keys(author.overrides ?? {}).filter((key) => key.startsWith("location:"))).toEqual(Object.keys(original.overrides ?? {}).filter((key) => key.startsWith("location:")));
    expect(author.map?.locations ?? []).toEqual(original.map?.locations ?? []);
    await saved({ kind: "parent", id: place.id, parentId: "map-quay" });
    expect(await location(place.id)).toMatchObject({ parentId: "quay" });
  });

  it("do not set parents in a master that is not upgraded", async () => {
    await expect(saved({ kind: "parent", id: "map-quay", parentId: null })).rejects.toThrow("Upgrade");
  });

  it.each([false, true])("replace all the blobs of a place and of a feature (layered: %s)", async (layered) => {
    if (layered) await upgrade();
    const first = [{ x: 10, y: 20, reach: 5 }, { x: 30, y: 40, reach: 6 }];
    await saved({ kind: "blobs", id: "map-quay", blobs: first });
    expect((await location("quay"))?.blobs).toEqual(first);
    await saved({ kind: "blobs", id: "map-quay", blobs: [] });
    expect(await location("quay")).not.toHaveProperty("blobs");
    await expect(saved({ kind: "blobs", id: "map-quay", blobs: Array.from({ length: 17 }, () => ({ x: 1, y: 1, reach: 1 })) })).rejects.toThrow("at most");
    const id = await feature({ action: "add", type: "sea", x: 20, y: 30 });
    await feature({ action: "blobs", id, blobs: first });
    expect((await features()).find((entry) => entry.id === id)).toEqual({ id, type: "sea", x: 20, y: 30, blobs: first });
    await feature({ action: "blobs", id, blobs: [] });
    expect((await features()).find((entry) => entry.id === id)).toEqual({ id, type: "sea", x: 20, y: 30 });
  });

  it.each([false, true])("restore a removed feature and its roads under their own IDs (layered: %s)", async (layered) => {
    const book = { ...bookV1(), map: { ...bookV1().map, features: [{ id: "f-old", type: "village", x: 35, y: 50 }, { id: "r-old", type: "road", fromId: "f-old", toId: "quay" }] } };
    await writeFile(master, JSON.stringify(book));
    if (layered) await upgrade();
    const id = await feature({ action: "add", type: "village", x: 60, y: 50 });
    const road = await feature({ action: "road", fromId: id, toId: "f-old" });
    const before = await features();
    const stored = before.filter((entry) => entry.id === id || entry.id === road);
    await saved({ kind: "batch", changes: [{ kind: "feature", edit: { action: "remove", id } }, { kind: "feature", edit: { action: "remove", id: "f-old" } }] });
    expect(await features()).toEqual([]);
    // The feature first, then the roads that end at it, in one save.
    await saved({ kind: "batch", changes: [
      ...before.filter(({ type }) => type !== "road").map((entry) => ({ kind: "feature" as const, edit: { action: "restore" as const, feature: entry } })),
      ...before.filter(({ type }) => type === "road").map((entry) => ({ kind: "feature" as const, edit: { action: "restore" as const, feature: entry } })),
    ] });
    expect(await features()).toEqual(expect.arrayContaining(before));
    expect(await features()).toHaveLength(before.length);
    expect((await features()).filter((entry) => stored.some(({ id: other }) => other === entry.id))).toEqual(stored);
    await expect(feature({ action: "restore", feature: stored[0] })).rejects.toThrow("already");
    await feature({ action: "remove", id });
    await expect(feature({ action: "restore", feature: { id: "r-gone", type: "road", fromId: id, toId: "f-old" } })).rejects.toThrow("no longer");
  });

  it("brings back an unnamed feature of the analysis that was removed, without leaving it noted as removed", async () => {
    await upgrade();
    const book = await json("book.json");
    book.map = { locations: [], features: [{ id: "f-old", type: "village", x: 35, y: 50 }] };
    await writeFile(master, JSON.stringify(book));
    await feature({ action: "move", id: "f-old", x: 36, y: 51 });
    await feature({ action: "remove", id: "f-old" });
    expect(await features()).toEqual([]);
    expect((await json("book.author.json")).removed).toContain("feature:f-old");
    await feature({ action: "restore", feature: { id: "f-old", type: "village", x: 36, y: 51 } });
    expect(await features()).toEqual([{ id: "f-old", type: "village", x: 36, y: 51 }]);
    expect((await json("book.author.json")).removed).not.toContain("feature:f-old");
  });

  it.each([false, true])("go back to the default map settings with null (layered: %s)", async (layered) => {
    if (layered) await upgrade();
    await saved({ kind: "map-settings", seed: 9, widthKm: 120, heightKm: 80 });
    expect((await open()).data.map).toMatchObject({ seed: 9, widthKm: 120, heightKm: 80 });
    await saved({ kind: "map-settings", seed: null, widthKm: null, heightKm: null });
    const map = (await open()).data.map!;
    for (const key of ["seed", "widthKm", "heightKm"]) expect(map).not.toHaveProperty(key);
  });
});
