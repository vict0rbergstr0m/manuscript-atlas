import { polygonContains } from "d3-polygon";
import { describe, expect, it, vi } from "vitest";
import { buildCity, toCity, type CityMap, type MapInput, type MapPlace } from "../lib/map-gen";
import type { Pt } from "../lib/map-gen/geometry";
import { townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 90_000 });

/** Collis Regis with Old Town east of the market square and New Town west of it, plus what is placed in them. */
const town = (old: Partial<MapPlace> = {}, extra: Partial<MapPlace>[] = [], fresh: Partial<MapPlace> = {}): MapInput => {
  const input = townInput(3);
  Object.assign(input.places.find(({ id }) => id === "old")!, old);
  Object.assign(input.places.find(({ id }) => id === "new")!, fresh);
  input.places.push(...extra.map((place) => ({ type: "building", ...place }) as MapPlace));
  return input;
};
const spot = (city: CityMap, x: number, y: number): Pt => { const [px, py] = toCity(city, x, y); return [px * 10, py * 7]; };
const ringsOf = (city: CityMap, id: string) => city.districts.find((district) => district.id === id)!;
const holds = (rings: Pt[][], p: Pt) => rings.filter((ring) => polygonContains(ring, p)).length % 2 === 1;

describe("district areas", () => {
  it("gives each district a ring that holds its seed, and the districts inside it", () => {
    const input = town({ x: 50.1, y: 50, conditions: undefined }, [{ id: "inner", name: "Inner Ward", type: "district", parentId: "old", x: 50.2, y: 50 }]);
    const city = buildCity(input, "city")!;
    expect(city.districts.map(({ id }) => id).sort()).toEqual(["inner", "new", "old"]);
    const old = ringsOf(city, "old"), inner = ringsOf(city, "inner");
    expect(old.rings.length).toBeGreaterThan(0);
    expect(old.inner).toHaveLength(old.rings.length);
    expect(holds(old.rings, spot(city, 50.1, 50))).toBe(true);
    expect(holds(old.rings, spot(city, 50.2, 50))).toBe(true);
    expect(holds(inner.rings, spot(city, 50.2, 50))).toBe(true);
    // parents are drawn first, the districts inside them above
    expect(city.districts.findIndex(({ id }) => id === "old")).toBeLessThan(city.districts.findIndex(({ id }) => id === "inner"));
  });

  it("uses the wall shape's own outline when there is one, so border and wall agree", () => {
    const city = buildCity(town({ walled: true, wallShape: 100 }), "city")!;
    expect(ringsOf(city, "old").rings).toHaveLength(1);
    expect(ringsOf(city, "old").rings[0]).toHaveLength(120);
    expect(ringsOf(city, "old").walled).toBe(true);
  });

  it("keeps every ring on the city's ground", () => {
    const city = buildCity(town({ walled: true, wallShape: 40 }), "city")!;
    for (const { rings } of city.districts) for (const ring of rings) for (const p of ring) expect(polygonContains(city.wall, p) || Math.min(...city.wall.map((w) => Math.hypot(w[0] - p[0], w[1] - p[1]))) < 6).toBe(true);
  });

  const nested = (old: Partial<MapPlace> = {}, inner: Partial<MapPlace> = {}) => town({ x: 50.1, y: 50, conditions: undefined, ...old }, [{ id: "inner", name: "Inner Ward", type: "district", parentId: "old", x: 50.2, y: 50, ...inner }]);

  it("colours districts that touch differently, deterministically", () => {
    const city = buildCity(nested(), "city")!;
    expect(ringsOf(city, "old").tint).not.toBe(ringsOf(city, "inner").tint);
    expect(buildCity(nested(), "city")!.districts.map(({ tint }) => tint)).toEqual(city.districts.map(({ tint }) => tint));
    expect(city.districts.every(({ auto }) => auto)).toBe(true);
  });

  it("lets an author's tint win, and keeps the neighbours different from it", () => {
    const base = buildCity(nested(), "city")!;
    // the colour its neighbour would have had goes to the district itself
    const taken = ringsOf(base, "inner").tint, other = taken === "umber" ? "teal" : "umber";
    const city = buildCity(nested({ tint: taken }), "city")!;
    expect(ringsOf(city, "old").tint).toBe(taken);
    expect(ringsOf(city, "old").auto).toBeUndefined();
    expect(ringsOf(city, "inner").tint).not.toBe(taken);
    expect(ringsOf(city, "inner").auto).toBe(true);
    expect(ringsOf(buildCity(nested({ tint: other }), "city")!, "old").tint).toBe(other);
    // two districts given the same colour keep it: the author's word is final
    expect(ringsOf(buildCity(nested({ tint: taken }, { tint: taken }), "city")!, "inner").tint).toBe(taken);
  });

  it("does not change the plan: the same ground, walls and blocks with or without a tint", () => {
    const a = buildCity(town({ walled: true }), "city")!, b = buildCity(town({ walled: true, tint: "plum" }), "city")!;
    const { districts: _a, labels: _l, ...restA } = a, { districts: _b, labels: _m, ...restB } = b;
    expect(restB).toEqual(restA);
  });

  it("offers a district ring for places placed in it, and none for a city with no districts", () => {
    const input = town();
    input.places = input.places.filter(({ type }) => type !== "district");
    expect(buildCity(input, "city")!.districts).toEqual([]);
  });
});

describe("a place on the wall that was only auto-placed", () => {
  const kids = [{ id: "bar", name: "Barracks", type: "building", parentId: "old" }] as Partial<MapPlace>[];
  it("does nothing until it has a stored spot, then bends the wall", () => {
    const plain = buildCity(town({ x: 50.1, y: 50, walled: true, conditions: undefined }, kids), "city")!;
    const ticked = buildCity(town({ x: 50.1, y: 50, walled: true, conditions: undefined }, [{ ...kids[0], onWall: true }]), "city")!;
    expect(ticked.innerWalls).toEqual(plain.innerWalls);
    const at = ticked.autoPlaced.bar;
    expect(at).toBeDefined();
    const pinned = buildCity(town({ x: 50.1, y: 50, walled: true, conditions: undefined }, [{ ...kids[0], ...at, onWall: true }]), "city")!;
    expect(pinned.innerWalls).not.toEqual(plain.innerWalls);
    expect(pinned.log.some(({ text }) => /wall of Old Town bends/.test(text))).toBe(true);
  });
});
