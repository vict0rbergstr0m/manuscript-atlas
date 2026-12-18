import { polygonArea, polygonContains } from "d3-polygon";
import { describe, expect, it, vi } from "vitest";
import { buildCity, clampIntoRings, toCity, type CityMap, type MapInput, type MapPlace } from "../lib/map-gen";
import { reachOfMetres, sizeMetres } from "../lib/map-gen/district-area";
import type { Pt } from "../lib/map-gen/geometry";
import { townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 90_000 });

const zoom = buildCity(townInput(3), "city")!.zoom;
/** A reach, in percent of the map's width, for a size in the city view's units of 10 px. */
const reachOf = (size: number) => +(size / zoom).toFixed(6);
/** Collis Regis with Old Town east of the market square and New Town west of it (x 50.1 and 49.7), each with `old` and `fresh` set, and `extra` places. */
const town = (old: Partial<MapPlace> = {}, fresh: Partial<MapPlace> = {}, extra: Partial<MapPlace>[] = []): MapInput => {
  const input = townInput(3);
  Object.assign(input.places.find(({ id }) => id === "old")!, { x: 50.1, y: 50, conditions: undefined, walled: false, ...old });
  Object.assign(input.places.find(({ id }) => id === "new")!, { x: 49.7, y: 50, conditions: undefined, ...fresh });
  input.places.push(...extra.map((place) => ({ type: "district", parentId: "old", ...place }) as MapPlace));
  return input;
};
const spot = (city: CityMap, x: number, y: number): Pt => { const [px, py] = toCity(city, x, y); return [px * 10, py * 7]; };
const ringsOf = (city: CityMap, id: string) => city.districts.find((district) => district.id === id)?.rings ?? [];
const holds = (rings: Pt[][], p: Pt) => rings.filter((ring) => polygonContains(ring, p)).length % 2 === 1;
/** The area of a district's rings, by counting the points of a 5 px grid over their box that they hold (even-odd, so holes are left out). */
const areaOf = (rings: Pt[][]) => {
  const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
  let hit = 0;
  for (let x = Math.min(...xs); x < Math.max(...xs); x += 5) for (let y = Math.min(...ys); y < Math.max(...ys); y += 5) if (holds(rings, [x, y])) hit++;
  return hit * 25;
};
const covered = (city: CityMap) => Number(city.log.map(({ text }) => /cover (\d+)%/.exec(text)?.[1]).find(Boolean));

describe("districts grow to their size", () => {
  it("has an area within 15% of a circle of its Size, when nothing is in the way", () => {
    for (const size of [7, 10]) {
      const city = buildCity(town({ reach: reachOf(size) }), "city")!;
      expect(areaOf(ringsOf(city, "old")) / (Math.PI * (size * 10) ** 2), `size ${size}`).toBeGreaterThan(0.85);
      expect(areaOf(ringsOf(city, "old")) / (Math.PI * (size * 10) ** 2), `size ${size}`).toBeLessThan(1.15);
    }
    // a bigger Size is more ground
    expect(areaOf(ringsOf(buildCity(town({ reach: reachOf(10) }), "city")!, "old"))).toBeGreaterThan(areaOf(ringsOf(buildCity(town({ reach: reachOf(7) }), "city")!, "old")) * 1.5);
  });

  it("grows to hold a place placed in it, and says so", () => {
    const hall = { id: "hall", name: "Hall", type: "building" as const, parentId: "old", x: 50.25, y: 50 };
    const city = buildCity(town({ reach: reachOf(3) }, {}, [hall]), "city")!;
    expect(holds(ringsOf(city, "old"), spot(city, 50.25, 50))).toBe(true);
    expect(city.log.some(({ text }) => /Old Town is larger than its size to hold Hall/.test(text))).toBe(true);
    expect(buildCity(town({ reach: reachOf(3) }), "city")!.log.some(({ text }) => /larger than its size/.test(text))).toBe(false);
  });

  it("leaves open ground between two small districts far apart", () => {
    const city = buildCity(town({ reach: reachOf(5) }, { reach: reachOf(5) }), "city")!;
    const a = ringsOf(city, "old"), b = ringsOf(city, "new");
    expect(holds(a, spot(city, 50.1, 50)) && holds(b, spot(city, 49.7, 50))).toBe(true);
    let both = 0;
    for (let x = 0; x < 1000; x += 10) for (let y = 0; y < 700; y += 10) if (holds(a, [x, y]) && holds(b, [x, y])) both++;
    expect(both).toBe(0);
    // the market square between them belongs to neither
    expect(holds(a, [500, 350]) || holds(b, [500, 350])).toBe(false);
    expect(covered(city)).toBeLessThan(25);
    expect(city.log.some(({ text }) => /the rest is common ground/.test(text))).toBe(true);
  });

  it("gives automatic districts about 55% of the city between them, none more than its share", () => {
    const city = buildCity(town(), "city")!, inside = Math.abs(polygonArea(city.wall));
    expect(covered(city)).toBeGreaterThan(40);
    expect(covered(city)).toBeLessThan(56);
    for (const id of ["old", "new"]) expect(areaOf(ringsOf(city, id)), id).toBeLessThan(0.55 * inside / 2 * 1.15);
  });

  it("gives a district inside another a share of its parent's ground", () => {
    const city = buildCity(town({ reach: reachOf(10) }, {}, [{ id: "inner", name: "Inner Ward", x: 50.2, y: 50 }]), "city")!;
    const old = areaOf(ringsOf(city, "old")), inner = areaOf(ringsOf(city, "inner"));
    expect(old / (Math.PI * 100 ** 2)).toBeGreaterThan(0.85);
    expect(old / (Math.PI * 100 ** 2)).toBeLessThan(1.15);
    expect(inner / old).toBeGreaterThan(0.55 * 0.7);
    expect(inner / old).toBeLessThan(0.55 * 1.25);
    expect(holds(ringsOf(city, "inner"), spot(city, 50.2, 50))).toBe(true);
  });

  it("keeps houses and streets on the common ground, with no tint, border, label or wall", () => {
    const city = buildCity(town({ reach: reachOf(5), walled: true }, { reach: reachOf(5) }), "city")!;
    const rings = [...ringsOf(city, "old"), ...ringsOf(city, "new")];
    const centre = (poly: Pt[]): Pt => [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
    const common = city.blocks.filter((block) => !holds(rings, centre(block)));
    expect(common.length).toBeGreaterThan(city.blocks.length / 3);
    expect(city.districts.map(({ id }) => id).sort()).toEqual(["new", "old"]);
    expect(city.labels.filter(({ kind }) => kind === "district").map(({ id }) => id).sort()).toEqual(["new", "old"]);
    expect(city.innerWalls.every(({ id }) => id === "old")).toBe(true);
    // nothing of the district's wall strays out on to the common ground
    for (const { points } of city.innerWalls) for (const p of points) expect(rings.some((ring) => polygonContains(ring, p)) || Math.min(...city.wall.map((w) => Math.hypot(w[0] - p[0], w[1] - p[1]))) < 12 || Math.hypot(p[0] - spot(city, 50.1, 50)[0], p[1] - spot(city, 50.1, 50)[1]) < 75).toBe(true);
  });

  it("is a circle of its Size at wall shape 100", () => {
    const size = 8, city = buildCity(town({ reach: reachOf(size), walled: true, wallShape: 100 }), "city")!;
    const at = spot(city, 50.1, 50), ring = ringsOf(city, "old")[0];
    expect(ring).toHaveLength(120);
    const radii = ring.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]));
    expect(Math.min(...radii)).toBeGreaterThan(size * 10 * 0.9);
    expect(Math.max(...radii)).toBeLessThan(size * 10 * 1.1);
  });

  it("is built the same way every time", () => {
    expect(buildCity(town({ reach: reachOf(6) }), "city")).toEqual(buildCity(town({ reach: reachOf(6) }), "city"));
  });
});

describe("a district's Size in metres", () => {
  it("reads the same at any zoom of the city view", () => {
    const small = buildCity(town({ reach: reachOf(8) }), "city", zoom * 0.8)!, large = buildCity(town({ reach: reachOf(8) }), "city", zoom * 1.25)!;
    // the ground is the same in metres: its area in km² follows from the sheet's area and the zoom
    const km2 = (city: CityMap) => areaOf(ringsOf(city, "old")) / city.zoom ** 2;
    expect(km2(small) / km2(large)).toBeGreaterThan(0.7);
    expect(km2(small) / km2(large)).toBeLessThan(1.4);
    expect(sizeMetres(0.06, 400)).toBe(240);
    expect(sizeMetres(undefined, 400)).toBe(0);
    expect(reachOfMetres(240, 400)).toBe(0.06);
    expect(sizeMetres(reachOfMetres(330, 120), 120)).toBe(330);
  });
});

describe("a district inside another stays on its parent's ground", () => {
  const inner = (more: Partial<MapPlace> = {}): Partial<MapPlace> => ({ id: "inner", name: "Inner Ward", x: 50.2, y: 50, ...more });
  /** Points of the 5 px grid that the child holds and the parent does not. */
  const outside = (child: Pt[][], parent: Pt[][]) => {
    const xs = child.flat().map((p) => p[0]), ys = child.flat().map((p) => p[1]);
    let out = 0;
    for (let x = Math.min(...xs); x < Math.max(...xs); x += 5) for (let y = Math.min(...ys); y < Math.max(...ys); y += 5) if (holds(child, [x, y]) && !holds(parent, [x, y])) out++;
    return out;
  };
  const shapes: [string, Partial<MapPlace>[], Partial<MapPlace>][] = [
    ["a large Size", [inner({ reach: reachOf(30) })], { reach: reachOf(8) }],
    ["blobs far outside", [inner({ reach: reachOf(4), blobs: [{ x: 50.8, y: 50.4, reach: reachOf(5) }, { x: 49.4, y: 49.6, reach: reachOf(5) }] })], { reach: reachOf(8) }],
    ["a wall shape and a large Size", [inner({ reach: reachOf(30), wallShape: 80, walled: true })], { reach: reachOf(8), wallShape: 40, walled: true }],
    ["a place far away in it", [inner({ reach: reachOf(3) }), { id: "inn", name: "Crow Inn", type: "inn", parentId: "inner", x: 49.3, y: 49.2 }], { reach: reachOf(8) }],
    ["a district inside it, inside the first", [inner({ reach: reachOf(5) }), inner({ id: "deep", name: "Deep Ward", parentId: "inner", x: 50.9, y: 50.5, reach: reachOf(12) })], { reach: reachOf(8) }],
  ];

  it.each(shapes)("keeps a sub-district with %s inside its parent, and the parent's ground does not change", (_, extra, old) => {
    // at one zoom: the view keeps its zoom while a district is edited
    const alone = buildCity(town(old), "city")!, city = buildCity(town(old, {}, extra), "city", alone.zoom)!;
    expect(ringsOf(city, "inner").length).toBeGreaterThan(0);
    expect(outside(ringsOf(city, "inner"), ringsOf(city, "old"))).toBe(0);
    if (extra[1]?.parentId === "inner" && extra[1].type === "district") expect(outside(ringsOf(city, "deep"), ringsOf(city, "inner"))).toBe(0);
    // the parent is drawn as if the sub-district were not there
    expect(ringsOf(city, "old")).toEqual(ringsOf(alone, "old"));
    expect(areaOf(ringsOf(city, "old"))).toBe(areaOf(ringsOf(alone, "old")));
    // (its gates sit where the main streets cross it, and those are routed round whatever else is on the ground, so they may shift a little)
    const wall = (c: CityMap) => c.innerWalls.filter(({ id }) => id === "old").map(({ gates: _gates, ...rest }) => rest);
    expect(wall(city)).toEqual(wall(alone));
  });

  it("pulls a place in a sub-district that is dropped outside the parent back inside, and says so", () => {
    const inn = { id: "inn", name: "Crow Inn", type: "inn" as const, parentId: "inner", x: 49.3, y: 49.2 };
    const city = buildCity(town({ reach: reachOf(8) }, {}, [inner({ reach: reachOf(3) }), inn]), "city")!;
    const marker = city.markers.find(({ id }) => id === "inn")!;
    expect(holds(ringsOf(city, "old"), [marker.x, marker.y])).toBe(true);
    expect(city.log.some(({ text }) => /Crow Inn lies outside Old Town/.test(text))).toBe(true);
    // and a sub-district dropped outside is pulled in the same way
    const far = buildCity(town({ reach: reachOf(8) }, {}, [inner({ x: 49.3, y: 49.2 })]), "city")!;
    expect(far.log.some(({ text }) => /Inner Ward lies outside Old Town/.test(text))).toBe(true);
    expect(holds(ringsOf(far, "old"), ringsOf(far, "inner")[0][0])).toBe(true);
    // one already inside is left alone
    expect(buildCity(town({ reach: reachOf(8) }, {}, [inner({ reach: reachOf(3) })]), "city")!.log.some(({ text }) => /lies outside/.test(text))).toBe(false);
  });

  it("starts an unplaced sub-district inside its parent", () => {
    const city = buildCity(town({ reach: reachOf(8) }, {}, [inner({ x: undefined, y: undefined })]), "city")!, at = city.autoPlaced.inner;
    expect(at).toBeDefined();
    expect(holds(ringsOf(city, "old"), spot(city, at.x, at.y))).toBe(true);
    expect(holds(ringsOf(city, "inner"), spot(city, at.x, at.y))).toBe(true);
  });

  it("clamps a drop outside the parent's rings to the nearest point inside them", () => {
    const rings: Pt[][] = [[[0, 0], [100, 0], [100, 100], [0, 100]], [[40, 40], [60, 40], [60, 60], [40, 60]]];
    expect(clampIntoRings(rings, 20, 20)).toEqual({ x: 20, y: 20, moved: false });
    const out = clampIntoRings(rings, 160, 50);
    expect(out.moved).toBe(true);
    expect(out.x).toBeGreaterThan(90);
    expect(out.x).toBeLessThanOrEqual(100);
    expect(holds(rings, [out.x, out.y])).toBe(true);
    // a drop into the hole goes to its edge
    const hole = clampIntoRings(rings, 50, 50);
    expect(hole.moved).toBe(true);
    expect(holds(rings, [hole.x, hole.y])).toBe(true);
  });
});
