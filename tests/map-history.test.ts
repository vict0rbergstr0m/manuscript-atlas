import { afterEach, describe, expect, it, vi } from "vitest";
import * as editRequest from "../lib/edit-request";
import { PATCH } from "../app/map-places/route";
import {
  asRequest, autoRoadsEntry, blobsEntry, combine, emptyHistory, featureAddEntry, featureRemoveEntry, historyLimit, moveFeatureEntry, placeEntry, reachEntry,
  record, redone, removalEntry, removeManyEntry, roadAddEntry, roadClassEntry, roadRemoveEntry, roadSizeEntry, settingsEntry, settlementEntry, undone, wallEntry, wallShapeEntry, onWallEntry, tintEntry, type Entry,
} from "../app/map/history";

const entry = (label: string): Entry => ({ label, undo: [{ placeId: label, unplace: true }], redo: [{ placeId: label, x: 1, y: 2 }] });
const village = { id: "f-1", type: "village" as const, x: 10, y: 20, population: 800 };
const road = { id: "r-1", type: "road" as const, fromId: "f-1", toId: "quay" };
const other = { id: "r-2", type: "road" as const, fromId: "f-1", toId: "f-2" };

describe("map history", () => {
  it("makes the newest edit the one to undo, and an undone edit the one to redo", () => {
    let history = record(record(emptyHistory, entry("a")), entry("b"));
    expect(history.past.map(({ label }) => label)).toEqual(["a", "b"]);
    history = undone(history);
    expect([history.past.at(-1)?.label, history.future.at(-1)?.label]).toEqual(["a", "b"]);
    history = redone(history);
    expect([history.past.at(-1)?.label, history.future.length]).toEqual(["b", 0]);
    expect(undone(emptyHistory)).toBe(emptyHistory);
    expect(redone(emptyHistory)).toBe(emptyHistory);
  });

  it("forgets what could be redone when something new is done", () => {
    const history = record(undone(record(record(emptyHistory, entry("a")), entry("b"))), entry("c"));
    expect(history.past.map(({ label }) => label)).toEqual(["a", "c"]);
    expect(history.future).toEqual([]);
  });

  it("keeps the newest hundred", () => {
    let history = emptyHistory;
    for (let at = 0; at < historyLimit + 20; at++) history = record(history, entry(`e${at}`));
    expect(history.past).toHaveLength(historyLimit);
    expect(history.past[0].label).toBe("e20");
    expect(history.past.at(-1)?.label).toBe(`e${historyLimit + 19}`);
  });

  it("sends one change as itself and several as a batch", () => {
    expect(asRequest([{ placeId: "a", reach: 1 }])).toEqual({ placeId: "a", reach: 1 });
    expect(asRequest([{ placeId: "a", reach: 1 }, { placeId: "b", reach: 2 }])).toEqual({ batch: [{ placeId: "a", reach: 1 }, { placeId: "b", reach: 2 }] });
  });
});

describe("what takes an edit back", () => {
  it("moves a place back to where it was", () => {
    const moved = placeEntry("map-a", "Cindir", { x: 10, y: 20 }, { x: 30, y: 40 });
    expect(moved.label).toBe("move of Cindir");
    expect(moved.undo).toEqual([{ placeId: "map-a", x: 10, y: 20 }]);
    expect(moved.redo).toEqual([{ placeId: "map-a", x: 30, y: 40 }]);
  });

  it("takes a suggested place off the map again without marking it removed, and a removed one with the mark", () => {
    const placed = placeEntry("map-a", "Cindir", {}, { x: 30, y: 40 });
    expect(placed.label).toBe("placing of Cindir");
    expect(placed.undo).toEqual([{ placeId: "map-a", unplace: true, hidden: false }]);
    expect(placeEntry("map-a", "Cindir", { hidden: true }, { x: 30, y: 40 }).undo).toEqual([{ placeId: "map-a", unplace: true }]);
    expect(placeEntry("map-a", "Cindir", {}, { x: 1, y: 1 }, "pin of Cindir").label).toBe("pin of Cindir");
  });

  it("puts a place back outside the place it joined, or inside the one it left", () => {
    expect(placeEntry("map-a", "Inn", {}, { x: 5, y: 5, parentId: "map-city" }).undo).toEqual([
      { placeId: "map-a", parent: null }, { placeId: "map-a", unplace: true, hidden: false },
    ]);
    expect(placeEntry("map-a", "Inn", { x: 1, y: 1, parentId: "map-old" }, { x: 5, y: 5, parentId: "map-city" }).undo).toEqual([
      { placeId: "map-a", parent: "map-old" }, { placeId: "map-a", x: 1, y: 1 },
    ]);
    // Not moved to another parent: nothing to put back but the spot.
    expect(placeEntry("map-a", "Inn", { x: 1, y: 1, parentId: "map-city" }, { x: 5, y: 5, parentId: "map-city" }).undo).toEqual([{ placeId: "map-a", x: 1, y: 1 }]);
    expect(placeEntry("map-a", "Inn", {}, { x: 5, y: 5, parentId: "map-city" }).redo).toEqual([{ placeId: "map-a", x: 5, y: 5, parentId: "map-city" }]);
  });

  it("puts a removed place back where it stood", () => {
    const removed = removalEntry("map-a", "Cindir", { x: 3, y: 4 });
    expect(removed.undo).toEqual([{ placeId: "map-a", x: 3, y: 4 }]);
    expect(removed.redo).toEqual([{ placeId: "map-a", unplace: true }]);
  });

  it("moves an unnamed feature back", () => {
    const moved = moveFeatureEntry("f-1", "Village", { x: 1, y: 2 }, { x: 3, y: 4 });
    expect(moved.undo).toEqual([{ feature: { action: "move", id: "f-1", x: 1, y: 2 } }]);
    expect(moved.redo).toEqual([{ feature: { action: "move", id: "f-1", x: 3, y: 4 } }]);
  });

  it("restores the reach, or the default when there was none", () => {
    expect(reachEntry({ id: "map-a" }, "Cindir", 12, 20).undo).toEqual([{ placeId: "map-a", reach: 12 }]);
    expect(reachEntry({ id: "map-a" }, "Cindir", undefined, 20).undo).toEqual([{ placeId: "map-a", reach: null }]);
    expect(reachEntry({ id: "f-1", feature: true }, "Forest", undefined, null).redo).toEqual([{ feature: { action: "reach", id: "f-1", reach: null } }]);
  });

  it("restores population and density, with none stored as null", () => {
    expect(settlementEntry({ id: "map-a" }, "Cindir", { population: 900, density: 4000 }, { population: 5000, density: 4000 }).undo)
      .toEqual([{ placeId: "map-a", settlement: { population: 900, density: 4000 } }]);
    expect(settlementEntry({ id: "f-1", feature: true }, "Village", {}, { density: 3000 }).undo)
      .toEqual([{ feature: { action: "settlement", id: "f-1", settings: { population: null, density: null } } }]);
  });

  it("restores only the layout fields an edit touched, with none stored as null", () => {
    const before = { population: 900, density: 4000, streets: "grid", wall: "stone" } as const;
    expect(settlementEntry({ id: "map-a" }, "Cindir", before, { streets: "radial", outskirts: "many" })).toMatchObject({
      label: "layout of Cindir",
      undo: [{ placeId: "map-a", settlement: { streets: "grid", outskirts: null } }],
      redo: [{ placeId: "map-a", settlement: { streets: "radial", outskirts: "many" } }],
    });
    const reset = { streets: null, mainStreets: null, wall: null, gates: null, outskirts: null };
    expect(settlementEntry({ id: "f-1", feature: true }, "Village", { ...before, mainStreets: 5 }, reset).undo)
      .toEqual([{ feature: { action: "settlement", id: "f-1", settings: { streets: "grid", mainStreets: 5, wall: "stone", gates: null, outskirts: null } } }]);
    // Water and its side restore like any layout field.
    expect(settlementEntry({ id: "map-a" }, "Cindir", { water: "river" }, { water: "coast", waterSide: "w" })).toMatchObject({
      undo: [{ placeId: "map-a", settlement: { water: "river", waterSide: null } }], redo: [{ placeId: "map-a", settlement: { water: "coast", waterSide: "w" } }],
    });
    expect(settlementEntry({ id: "f-1", feature: true }, "Village", { water: "lake", waterSide: "n" }, { water: null, waterSide: null }).undo)
      .toEqual([{ feature: { action: "settlement", id: "f-1", settings: { water: "lake", waterSide: "n" } } }]);
    // A size edit that also sets a layout field restores both.
    expect(settlementEntry({ id: "map-a" }, "Cindir", before, { population: 5000, wall: "none" }).undo)
      .toEqual([{ placeId: "map-a", settlement: { population: 900, density: 4000, wall: "stone" } }]);
  });

  it("restores automatic roads and a district wall", () => {
    expect(autoRoadsEntry({ id: "map-a" }, "Cindir", undefined, false).undo).toEqual([{ placeId: "map-a", autoRoads: true }]);
    expect(autoRoadsEntry({ id: "f-1", feature: true }, "Village", false, true).undo).toEqual([{ feature: { action: "auto-roads", id: "f-1", autoRoads: false } }]);
    expect(wallEntry("map-ward", "Ward", undefined, true).undo).toEqual([{ placeId: "map-ward", walled: false }]);
    expect(wallEntry("map-ward", "Ward", true, false).undo).toEqual([{ placeId: "map-ward", walled: true }]);
  });

  it("restores a wall shape, a city's wall shape and a place on the wall", () => {
    expect(wallShapeEntry("map-ward", "Ward", undefined, 70)).toMatchObject({ undo: [{ placeId: "map-ward", wallShape: null }], redo: [{ placeId: "map-ward", wallShape: 70 }] });
    expect(wallShapeEntry("map-ward", "Ward", 70, null).undo).toEqual([{ placeId: "map-ward", wallShape: 70 }]);
    expect(settlementEntry({ id: "map-a" }, "Cindir", { population: 900 }, { wallShape: 60 }).undo).toEqual([{ placeId: "map-a", settlement: { wallShape: null } }]);
    expect(settlementEntry({ id: "map-a" }, "Cindir", { wallShape: 20 }, { wallShape: null }).undo).toEqual([{ placeId: "map-a", settlement: { wallShape: 20 } }]);
    expect(onWallEntry("map-bar", "Barracks", undefined, true)).toMatchObject({ undo: [{ placeId: "map-bar", onWall: false }], redo: [{ placeId: "map-bar", onWall: true }] });
    expect(onWallEntry("map-bar", "Barracks", true, false).undo).toEqual([{ placeId: "map-bar", onWall: true }]);
  });

  it("restores a district tint, and a place pinned and put on the wall in one step", () => {
    expect(tintEntry("map-ward", "Ward", undefined, "rose")).toMatchObject({ undo: [{ placeId: "map-ward", tint: null }], redo: [{ placeId: "map-ward", tint: "rose" }] });
    expect(tintEntry("map-ward", "Ward", "rose", null).undo).toEqual([{ placeId: "map-ward", tint: "rose" }]);
    const step = combine("wall position of Barracks", [placeEntry("map-bar", "Barracks", {}, { x: 3, y: 4 }), onWallEntry("map-bar", "Barracks", undefined, true)]);
    expect(step.redo).toEqual([{ placeId: "map-bar", x: 3, y: 4 }, { placeId: "map-bar", onWall: true }]);
    expect(step.undo).toEqual([{ placeId: "map-bar", onWall: false }, ...placeEntry("map-bar", "Barracks", {}, { x: 3, y: 4 }).undo]);
  });

  it("puts the whole list of blobs back, whatever was done to it", () => {
    const before = [{ x: 1, y: 2, reach: 3 }], after = [...before, { x: 4, y: 5, reach: 3 }];
    const added = blobsEntry({ id: "map-a" }, "Cindir", "adding a blob", before, after);
    expect(added.label).toBe("adding a blob of Cindir");
    expect(added.undo).toEqual([{ placeId: "map-a", blobs: before }]);
    expect(added.redo).toEqual([{ placeId: "map-a", blobs: after }]);
    expect(blobsEntry({ id: "f-1", feature: true }, "Sea", "removing a blob", after, []).redo).toEqual([{ feature: { action: "blobs", id: "f-1", blobs: [] } }]);
  });

  it("removes an added feature, and adds it back under the same ID", () => {
    const added = featureAddEntry({ id: "f-9", type: "forest", x: 5, y: 6 }, "Forest");
    expect(added.undo).toEqual([{ feature: { action: "remove", id: "f-9" } }]);
    expect(added.redo).toEqual([{ feature: { action: "restore", feature: { id: "f-9", type: "forest", x: 5, y: 6 } } }]);
  });

  it("restores a removed feature with every stored field, then its roads", () => {
    const removed = featureRemoveEntry(village, "Village", [road, other]);
    expect(removed.undo).toEqual([village, road, other].map((feature) => ({ feature: { action: "restore", feature } })));
    expect(removed.redo).toEqual([{ feature: { action: "remove", id: "f-1" } }]);
  });

  it("undoes a road's size, and a size given to an automatic road", () => {
    expect(roadClassEntry("r-1", undefined, "king")).toMatchObject({ undo: [{ feature: { action: "roadclass", id: "r-1", roadClass: null } }], redo: [{ feature: { action: "roadclass", id: "r-1", roadClass: "king" } }] });
    expect(roadClassEntry("r-1", "path", null).undo).toEqual([{ feature: { action: "roadclass", id: "r-1", roadClass: "path" } }]);
    const sized = { ...road, roadClass: "track" as const };
    expect(roadSizeEntry(sized).undo).toEqual([{ feature: { action: "unroad", id: "r-1" } }]);
    expect(roadSizeEntry(sized).redo).toEqual([{ feature: { action: "restore", feature: sized } }]);
  });

  it("adds and removes roads both ways", () => {
    expect(roadAddEntry(road).undo).toEqual([{ feature: { action: "unroad", id: "r-1" } }]);
    expect(roadAddEntry(road).redo).toEqual([{ feature: { action: "restore", feature: road } }]);
    expect(roadRemoveEntry(road).undo).toEqual([{ feature: { action: "restore", feature: road } }]);
    expect(roadRemoveEntry(road).redo).toEqual([{ feature: { action: "unroad", id: "r-1" } }]);
  });

  it("brings back a removed selection in the order that works, each road once", () => {
    const removed = removeManyEntry("removal of 4 items", { roads: [road], features: [village], places: [{ id: "map-a", x: 1, y: 2 }], attached: [road, other] });
    expect(removed.undo).toEqual([
      { feature: { action: "restore", feature: village } },
      { feature: { action: "restore", feature: road } },
      { feature: { action: "restore", feature: other } },
      { placeId: "map-a", x: 1, y: 2 },
    ]);
    expect(removed.redo).toEqual([
      { feature: { action: "unroad", id: "r-1" } }, { placeId: "map-a", unplace: true }, { feature: { action: "remove", id: "f-1" } },
    ]);
  });

  it("undoes a move of several in reverse order", () => {
    const both = combine("move of 2 items", [placeEntry("map-a", "A", { x: 1, y: 1 }, { x: 2, y: 2 }), moveFeatureEntry("f-1", "Village", { x: 3, y: 3 }, { x: 4, y: 4 })]);
    expect(both.undo).toEqual([{ feature: { action: "move", id: "f-1", x: 3, y: 3 } }, { placeId: "map-a", x: 1, y: 1 }]);
    expect(both.redo).toEqual([{ placeId: "map-a", x: 2, y: 2 }, { feature: { action: "move", id: "f-1", x: 4, y: 4 } }]);
  });

  it("puts the map's settings back, and what was never stored back to nothing", () => {
    const entry = settingsEntry("map size", { widthKm: 400, heightKm: null }, { widthKm: 500, heightKm: 300 });
    expect(entry.undo).toEqual([{ settings: { widthKm: 400, heightKm: null } }]);
    expect(entry.redo).toEqual([{ settings: { widthKm: 500, heightKm: 300 } }]);
    expect(settingsEntry("noise", {}, { seed: 7 }).undo).toEqual([{ settings: { seed: null } }]);
  });
});

describe("what a save accepts", () => {
  afterEach(() => vi.restoreAllMocks());
  const selection = { manuscript: "book", revision: "a".repeat(64) };
  const send = (body: object) => PATCH(new Request("http://localhost/map-places", {
    method: "PATCH", headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify({ ...selection, ...body }),
  }));

  it("takes every undo and redo the map editor makes, alone or as a batch", async () => {
    vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const entries = [
      placeEntry("map-a", "A", {}, { x: 1, y: 2, parentId: "map-c" }), placeEntry("map-a", "A", { x: 1, y: 1, parentId: "map-o" }, { x: 5, y: 5, parentId: "map-c" }),
      removalEntry("map-a", "A", { x: 1, y: 2 }), moveFeatureEntry("f-1", "V", { x: 1, y: 1 }, { x: 2, y: 2 }),
      reachEntry({ id: "map-a" }, "A", undefined, 3), reachEntry({ id: "f-1", feature: true }, "F", 3, null),
      settlementEntry({ id: "map-a" }, "A", { population: 100 }, { density: 900 }), settlementEntry({ id: "f-1", feature: true }, "V", {}, { population: 100, density: 900 }),
      autoRoadsEntry({ id: "map-a" }, "A", undefined, false), autoRoadsEntry({ id: "f-1", feature: true }, "V", true, false), wallEntry("map-w", "W", undefined, true),
      blobsEntry({ id: "map-a" }, "A", "adding a blob", [], [{ x: 1, y: 2, reach: 3 }]), blobsEntry({ id: "f-1", feature: true }, "F", "removing a blob", [{ x: 1, y: 2, reach: 3 }], []),
      featureAddEntry({ id: "f-9", type: "forest", x: 5, y: 6 }, "Forest"), featureRemoveEntry(village, "Village", [road, other]),
      roadAddEntry(road), roadRemoveEntry(road),
      removeManyEntry("removal of 4 items", { roads: [road], features: [village], places: [{ id: "map-a", x: 1, y: 2 }], attached: [road, other] }),
      settingsEntry("map size", { widthKm: 400 }, { widthKm: 500, heightKm: 300 }), settingsEntry("noise", { seed: 3 }, { seed: 7 }),
    ];
    for (const { undo, redo } of entries) for (const changes of [undo, redo]) {
      expect((await send(asRequest(changes))).status, JSON.stringify(changes)).toBe(200);
    }
  });

  it("refuses a restore that is not a stored feature, and more blobs than a place can have", async () => {
    vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await send({ feature: { action: "restore", feature: { id: "f-1", type: "dragon", x: 1, y: 1 } } })).status).toBe(400);
    expect((await send({ feature: { action: "restore", feature: { id: "f-1", type: "village", x: 101, y: 1 } } })).status).toBe(400);
    expect((await send({ placeId: "map-a", blobs: Array.from({ length: 17 }, () => ({ x: 1, y: 1, reach: 1 })) })).status).toBe(400);
    expect((await send({ placeId: "map-a", parent: "" })).status).toBe(400);
  });
});

describe("latest revision", () => {
  it("follows the chain of own saves and stops on a loop", async () => {
    const { latestRevision, rememberRevision } = await import("../app/use-manuscript-edit");
    expect(latestRevision("r0")).toBe("r0");
    rememberRevision("r0", "r1");
    rememberRevision("r1", "r2");
    // A page still holding r0 or r1 sends the newest revision our own saves made.
    expect(latestRevision("r0")).toBe("r2");
    expect(latestRevision("r1")).toBe("r2");
    // A revision we never saw is sent as it is, so changes made elsewhere still conflict.
    expect(latestRevision("x")).toBe("x");
    rememberRevision("r2", "r0");
    expect(["r0", "r1", "r2"]).toContain(latestRevision("r0"));
  });
});
