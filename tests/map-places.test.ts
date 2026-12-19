import { afterEach, describe, expect, it, vi } from "vitest";
import * as editRequest from "../lib/edit-request";
import { PATCH } from "../app/map-places/route";

const selection = { manuscript: "book", revision: "a".repeat(64) };
const request = (body: object) => new Request("http://localhost/map-places", {
  method: "PATCH",
  headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json" },
  body: JSON.stringify(body),
});

afterEach(() => vi.restoreAllMocks());

describe("map batch requests", () => {
  it("accepts a district wall and rejects an invalid value", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await PATCH(request({ ...selection, placeId: "map-ward", walled: true }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "district-wall", id: "map-ward", walled: true });
    expect((await PATCH(request({ ...selection, placeId: "map-ward", walled: "yes" }))).status).toBe(400);
  });

  it("accepts a wall shape and a place on the wall, and rejects invalid values", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await PATCH(request({ ...selection, placeId: "map-ward", wallShape: 40 }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "wall-shape", id: "map-ward", shape: 40 });
    expect((await PATCH(request({ ...selection, placeId: "map-ward", wallShape: null }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "wall-shape", id: "map-ward", shape: null });
    expect((await PATCH(request({ ...selection, placeId: "map-ward", wallShape: 101 }))).status).toBe(400);
    expect((await PATCH(request({ ...selection, placeId: "map-bar", onWall: true }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "on-wall", id: "map-bar", onWall: true });
    expect((await PATCH(request({ ...selection, placeId: "map-bar", onWall: "yes" }))).status).toBe(400);
    // a city's wall shape is one of its layout settings
    expect((await PATCH(request({ ...selection, placeId: "map-city", settlement: { wallShape: 75 } }))).status).toBe(200);
    expect((await PATCH(request({ ...selection, placeId: "map-city", settlement: { wallShape: 120 } }))).status).toBe(400);
  });

  it("accepts what a district is like, and rejects a quarter that is not one", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await PATCH(request({ ...selection, placeId: "map-ward", character: { quarter: "poor", ruined: true } }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "district-type", id: "map-ward", quarter: "poor", ruined: true });
    expect((await PATCH(request({ ...selection, placeId: "map-ward", character: { quarter: null, ruined: null } }))).status).toBe(200);
    expect((await PATCH(request({ ...selection, placeId: "map-ward", character: { quarter: "grand" } }))).status).toBe(400);
  });

  it("accepts a district tint, and rejects a colour that is not one", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await PATCH(request({ ...selection, placeId: "map-ward", tint: "teal" }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "district-tint", id: "map-ward", tint: "teal" });
    expect((await PATCH(request({ ...selection, placeId: "map-ward", tint: null }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "district-tint", id: "map-ward", tint: null });
    expect((await PATCH(request({ ...selection, placeId: "map-ward", tint: "#ff0000" }))).status).toBe(400);
  });

  it("accepts road controls and crossroads while rejecting invalid toggle values", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await PATCH(request({ ...selection, placeId: "map-town", autoRoads: false }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "auto-roads", id: "map-town", autoRoads: false });
    for (const feature of [
      { action: "auto-roads", id: "f-village", autoRoads: false },
      { action: "add", type: "crossroads", x: 50, y: 50 },
    ]) {
      expect((await PATCH(request({ ...selection, feature }))).status).toBe(200);
      expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "feature", edit: feature });
    }
    apply.mockClear();
    expect((await PATCH(request({ ...selection, placeId: "map-town", autoRoads: "false" }))).status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });

  it("accepts atomic settlement settings and rejects invalid sizes", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const settlement = { population: 12000, density: 6000 };
    expect((await PATCH(request({ ...selection, placeId: "map-town", settlement }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "settlement", id: "map-town", settings: settlement });
    expect((await PATCH(request({ ...selection, placeId: "map-town", settlement: { density: 8000 } }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "settlement", id: "map-town", settings: { density: 8000 } });
    const feature = { action: "settlement", id: "f-town", settings: { population: null, density: null } };
    expect((await PATCH(request({ ...selection, feature }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "feature", edit: feature });
    apply.mockClear();
    const layout = { streets: "radial", mainStreets: 5, wall: "double", gates: 6, outskirts: "some", water: "coast", waterSide: "se" };
    expect((await PATCH(request({ ...selection, placeId: "map-town", settlement: layout }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "settlement", id: "map-town", settings: layout });
    const reset = { streets: null, mainStreets: null, wall: null, gates: null, outskirts: null, water: null, waterSide: null };
    expect((await PATCH(request({ ...selection, placeId: "map-town", settlement: reset }))).status).toBe(200);
    apply.mockClear();
    for (const invalid of [{ streets: "maze" }, { mainStreets: 1 }, { mainStreets: 9 }, { wall: "moat" }, { gates: 9 }, { gates: 2.5 }, { outskirts: "lots" }, { water: "moat" }, { waterSide: "up" }, { water: 1 }]) {
      expect((await PATCH(request({ ...selection, placeId: "map-town", settlement: invalid }))).status).toBe(400);
    }
    expect(apply).not.toHaveBeenCalled();
    for (const invalid of [{ population: 0, density: 5000 }, { population: 500.5, density: 5000 }, { population: 500, density: 0 }, { population: 500, density: 50001 }]) {
      expect((await PATCH(request({ ...selection, placeId: "map-town", settlement: invalid }))).status).toBe(400);
    }
    expect(apply).not.toHaveBeenCalled();
  });

  it("accepts placing land through the existing feature endpoint", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const feature = { action: "add", type: "land", x: 50, y: 50 };
    expect((await PATCH(request({ ...selection, feature }))).status).toBe(200);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining(selection), { kind: "feature", edit: feature });
  });

  it("accepts mixed items with selection only on the outer request", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const response = await PATCH(request({ ...selection, batch: [
      { placeId: "map-quay", unplace: true },
      { placeId: "map-town", x: 25, y: 30, parentId: "map-quay" },
      { feature: { action: "remove", id: "f-one" } },
    ] }));
    expect(response.status).toBe(200);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining(selection), { kind: "batch", changes: [
      { kind: "unplace", id: "map-quay" },
      { kind: "place", id: "map-town", x: 25, y: 30, parentId: "map-quay" },
      { kind: "feature", edit: { action: "remove", id: "f-one" } },
    ] });
  });

  it("still rejects missing outer selection and invalid batch items", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit");
    for (const body of [
      { batch: [{ placeId: "map-quay", unplace: true }] },
      { ...selection, revision: "bad", batch: [{ feature: { action: "remove", id: "f-one" } }] },
      { ...selection, batch: [{ placeId: "map-town", x: 101, y: 30 }] },
    ]) expect((await PATCH(request(body))).status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("edits that put the map back", () => {
  it("accepts an unplace that is not marked removed, a parent change, blob lists and a restore", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    const road = { id: "r-1", type: "road", fromId: "a", toId: "b" };
    const cases: [object, object][] = [
      [{ placeId: "map-a", unplace: true, hidden: false }, { kind: "unplace", id: "map-a", hidden: false }],
      [{ placeId: "map-a", parent: null }, { kind: "parent", id: "map-a", parentId: null }],
      [{ placeId: "map-a", blobs: [{ x: 1, y: 2, reach: 3 }] }, { kind: "blobs", id: "map-a", blobs: [{ x: 1, y: 2, reach: 3 }] }],
      [{ settings: { seed: null, heightKm: null } }, { kind: "map-settings", seed: null, heightKm: null }],
      [{ feature: { action: "restore", feature: road } }, { kind: "feature", edit: { action: "restore", feature: road } }],
    ];
    for (const [body, change] of cases) {
      expect((await PATCH(request({ ...selection, ...body }))).status).toBe(200);
      expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), change);
    }
  });

  it("takes any kind of edit inside a batch", async () => {
    const apply = vi.spyOn(editRequest, "applyEdit").mockResolvedValue(Response.json({ saved: true }));
    expect((await PATCH(request({ ...selection, batch: [{ placeId: "map-a", reach: 4 }, { placeId: "map-a", walled: false }, { settings: { seed: 2 } }] }))).status).toBe(200);
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining(selection), { kind: "batch", changes: [
      { kind: "reach", id: "map-a", reach: 4 }, { kind: "district-wall", id: "map-a", walled: false }, { kind: "map-settings", seed: 2 },
    ] });
  });
});
