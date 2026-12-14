import { polygonArea, polygonContains } from "d3-polygon";
import { describe, expect, it } from "vitest";
import { buildWorld, type MapInput } from "../lib/map-gen";
import { settlementFootprint } from "../lib/map-gen/settlement";
import { bendOutline } from "../lib/map-gen/wall-shape";
import type { Circle } from "../lib/map-gen/union";

const flat = () => 0.3;
const AREA = 6000, RHO = Math.sqrt(AREA / Math.PI);
const grown = (blobs: Circle[], area = AREA, o: { elevation?: (x: number, y: number) => number; reach?: [number, number][]; edge?: number; seed?: number } = {}) =>
  settlementFootprint(blobs, "town", o.seed ?? 5, o.elevation ?? flat, area, 1000, 700, { blobs, reach: o.reach, edge: o.edge ?? 0 });
const ell: Circle[] = [{ x: 400, y: 250, r: 34 }, { x: 400, y: 310, r: 34 }, { x: 400, y: 370, r: 34 }, { x: 460, y: 370, r: 34 }, { x: 520, y: 370, r: 34 }];
const crescent: Circle[] = Array.from({ length: 6 }, (_, i): Circle => { const a = -1.4 + i * 0.56; return { x: 400 - Math.cos(a) * 100, y: 300 + Math.sin(a) * 100, r: 30 }; });
/** The share of the grid cells on which `a` holds that `b` also holds, and the areas. */
const cover = (a: (x: number, y: number) => boolean, b: (x: number, y: number) => boolean) => {
  let both = 0, only = 0;
  for (let x = 0; x < 1000; x += 2) for (let y = 0; y < 700; y += 2) if (a(x, y)) { only++; if (b(x, y)) both++; }
  return { share: only ? both / only : 0, area: only * 4 };
};
/** The scale at which the union of the blobs has the target area: the one factor the town is built on. */
const unionScale = (blobs: Circle[], area: number) => {
  let lo = 0.2, hi = 6;
  for (let i = 0; i < 14; i++) {
    const k = (lo + hi) / 2;
    if (cover((x, y) => blobs.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r * k), () => true).area < area) lo = k; else hi = k;
  }
  return (lo + hi) / 2;
};

describe("towns shaped by their blobs", () => {
  it("takes the area its population needs, small or large", () => {
    for (const area of [800, AREA, 20000]) {
      const fp = grown(ell, area);
      expect(Math.abs(fp.area - area) / area).toBeLessThan(0.02);
    }
  });

  it("follows the blobs: the town and the blobs scaled to the same area cover each other", () => {
    // within about a quarter of the blobs' own scale, whether the edge is clean or rugged
    for (const blobs of [ell, crescent]) for (const area of [20000, 30000]) for (const edge of [1, 0]) {
      const fp = grown(blobs, area, { edge }), k = unionScale(blobs, area);
      const inside = (x: number, y: number) => blobs.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r * k * 1.25);
      expect(cover((x, y) => fp.has(x, y), inside).share).toBeGreaterThan(0.9);
      const back = cover((x, y) => blobs.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r * k * 0.7), (x, y) => fp.has(x, y)).share;
      expect(back).toBeGreaterThan(0.9);
    }
  });

  it("shrinks to a smaller copy of the shape, not a string of beads, when the area is small", () => {
    const fp = grown(ell, 2500), xs = fp.outline.map((p) => p[0]), ys = fp.outline.map((p) => p[1]);
    expect(fp.has(400, 250)).toBe(true);
    // an L: its far arm is still reached, and the whole stays in one piece
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(120);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(150);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(60);
    expect(fp.holes.length).toBe(0);
  });

  it("keeps a C shape concave", () => {
    const fp = grown(crescent, 12000);
    // the middle of the curve is open ground, the arc itself is town, and the mouth is a bite out of the hull
    expect(fp.has(400, 300)).toBe(false);
    expect(fp.has(300, 300)).toBe(true);
    expect(fp.holes.length).toBe(0);
  });

  it("cuts out water and still meets the area, or gives the most that fits", () => {
    const river = (x: number) => (Math.abs(x - 430) < 6 ? -1 : 0.3);
    const fp = grown(ell, AREA, { elevation: (x) => river(x) });
    expect(fp.has(430, 370)).toBe(false);
    expect(Math.abs(fp.area - AREA) / AREA).toBeLessThan(0.03);
    const island = grown(ell, AREA, { elevation: (x, y) => (Math.hypot(x - 400, y - 300) < 40 ? 0.3 : -1) });
    expect(island.area).toBeGreaterThan(0);
    expect(island.area).toBeLessThan(AREA);
  });

  it("is deterministic, and the same blobs give the same town whatever their order after the first", () => {
    expect(grown(ell).outline).toEqual(grown(ell).outline);
    expect(grown(ell, AREA, { seed: 6 }).outline).not.toEqual(grown(ell, AREA, { seed: 5 }).outline);
  });

  it("reaches a place outside its shape along a neck", () => {
    const far: [number, number] = [400 - RHO * 2.2, 250];
    const without = grown(ell, AREA);
    expect(without.has(...far)).toBe(false);
    const fp = grown(ell, AREA, { reach: [far] });
    expect(fp.has(...far)).toBe(true);
    expect(polygonContains(fp.outline, far)).toBe(true);
    // one piece: the neck joins it
    expect(fp.holes.length).toBe(0);
    expect(fp.has(400 - RHO * 1.1, 250)).toBe(true);
  });

  it("holds a place at the edge of a blob without growing", () => {
    for (const d of [10, 20, 28, 34, 40]) {
      const at: [number, number] = [520 + d, 370];
      expect(grown(ell, AREA, { reach: [at] }).has(...at)).toBe(true);
    }
  });

  it("is perfectly clean at wall shape 100 and rugged at 0", () => {
    const rough = (seed: number, edge: number) => grown(ell, AREA, { seed, edge }).outline;
    expect(rough(1, 1)).toEqual(rough(2, 1));
    expect(rough(1, 0)).not.toEqual(rough(2, 0));
  });

  it("bends the outline along its normal through a place on the wall", () => {
    const fp = grown([{ x: 400, y: 300, r: 40 }, { x: 460, y: 300, r: 40 }]);
    const right = Math.max(...fp.outline.map((p) => p[0])), pin: [number, number] = [right + 12, 300];
    expect(fp.has(...pin)).toBe(false);
    const bent = bendOutline(fp, [pin], { pad: 8, reach: 200, elevation: flat });
    expect(bent.has(...pin)).toBe(true);
    expect(Math.abs(polygonArea(bent.outline))).toBeGreaterThan(Math.abs(polygonArea(fp.outline)));
    const inner: [number, number] = [right - 10, 300];
    expect(fp.has(...inner)).toBe(true);
    expect(bendOutline(fp, [inner], { pad: 8, reach: 200, elevation: flat }).has(...inner)).toBe(true);
  });

  it("takes the shape of its blobs in the world, and says so, while a town without blobs is unchanged", () => {
    const sea: MapInput["places"][number] = { id: "sea", name: "Sea", type: "sea", x: 5, y: 50, reach: 8 };
    const base: MapInput = { seed: 5, widthKm: 400, places: [sea, { id: "town", name: "Collis", type: "town", x: 50, y: 50, population: 12000 }] };
    const plain = buildWorld(base), shaped = buildWorld({ ...base, places: [sea, { ...base.places[1], blobs: [{ x: 50, y: 58, reach: 2 }, { x: 58, y: 58, reach: 2 }] }] });
    expect(plain.log.some((l) => l.text.includes("takes the shape"))).toBe(false);
    expect(shaped.log.some((l) => l.text.includes("Collis takes the shape of its 3 blobs"))).toBe(true);
    const target = shaped.settlements.town.targetAreaKm2;
    expect(Math.abs(shaped.settlements.town.areaKm2 - target) / target).toBeLessThan(0.05);
    expect(shaped.settlements.town.outline).not.toEqual(plain.settlements.town.outline);
  });
});
