import { describe, expect, it } from "vitest";
import { buildWorld, inkCoast, inkRivers, lakeMask, RIPPLE_LEVELS, ripplesOf, SHORE_RANGE, shoreAt, shoreField, type Pt, type ShoreGrid } from "../lib/map-gen";
import { coastInput, countryInput } from "../app/map/lab/scenes";

const step = 4, cols = 60, rows = 40;
/** A grid with the sea east of x = 100 and a straight coast between, as the world builds one. */
const straight = (): ShoreGrid => {
  const wet = Uint8Array.from({ length: cols * rows }, (_, k) => (k % cols) * step > 100 ? 1 : 0);
  const shore = shoreField([[[100, 0], [100, rows * step]]], wet, cols, rows, step);
  return { step, cols, rows, shore, lake: lakeMask(shore, cols, rows) };
};
/** A round island of radius `r` at (cx, cy) in the sea (or a lake of that size when `water` is the inside). */
const round = (cx: number, cy: number, r: number, inside: boolean): ShoreGrid => {
  const segs: [Pt, Pt][] = [];
  for (let i = 0; i < 64; i++) segs.push([[cx + r * Math.cos((i / 64) * 2 * Math.PI), cy + r * Math.sin((i / 64) * 2 * Math.PI)], [cx + r * Math.cos(((i + 1) / 64) * 2 * Math.PI), cy + r * Math.sin(((i + 1) / 64) * 2 * Math.PI)]]);
  const wet = Uint8Array.from({ length: cols * rows }, (_, k) => (Math.hypot((k % cols) * step - cx, Math.floor(k / cols) * step - cy) < r) === inside ? 1 : 0);
  const shore = shoreField(segs, wet, cols, rows, step);
  return { step, cols, rows, shore, lake: lakeMask(shore, cols, rows) };
};

describe("shoreField", () => {
  it("is the distance to the coast, positive on water and negative on land", () => {
    const g = straight(), at = (x: number, y: number) => g.shore[(y / step) * cols + x / step];
    expect(at(120, 40)).toBeCloseTo(20, 4);
    expect(at(80, 40)).toBeCloseTo(-20, 4);
    expect(at(104, 80)).toBeCloseTo(4, 4);
    expect(shoreAt(g, 113, 61)).toBeCloseTo(13, 4);
  });
  it("is the same all along a coast, and stops at its range", () => {
    const g = straight();
    expect(g.shore[3 * cols + 40]).toBeCloseTo(g.shore[30 * cols + 40], 6);
    expect(g.shore[5 * cols + 59]).toBe(SHORE_RANGE);
    expect(g.shore[5 * cols]).toBe(-SHORE_RANGE);
  });
  it("measures to the nearest of several segments", () => {
    const wet = new Uint8Array(cols * rows).fill(1), shore = shoreField([[[40, 0], [40, 100]], [[120, 0], [120, 100]]], wet, cols, rows, step);
    expect(shore[10 * cols + 25]).toBeCloseTo(20, 4); // x = 100: 20 from the second
    expect(shore[10 * cols + 9]).toBeCloseTo(4, 4); // x = 36: 4 from the first
  });
});

describe("lakeMask", () => {
  it("takes a pool in the land for a lake and open water for the sea", () => {
    const lake = round(120, 80, 28, true), sea = straight();
    expect(lake.lake[(80 / step) * cols + 120 / step]).toBe(1);
    expect(sea.lake.every((v) => v === 0)).toBe(true);
  });
  it("does not take a big sheet of water for a lake even if it is shut in", () => {
    const island = round(120, 80, 20, false);
    expect(island.lake.every((v) => v === 0)).toBe(true);
  });
});

describe("ripplesOf", () => {
  it("follows the coast at each level, on the water side", () => {
    const g = straight(), ripples = ripplesOf(g, 3);
    for (const level of RIPPLE_LEVELS) {
      const lines = ripples.filter((r) => r.level === level);
      expect(lines.length).toBeGreaterThan(0);
      for (const { points, closed } of lines) {
        expect(closed).toBe(false);
        for (const [x] of points) expect(Math.abs(x - (100 + level))).toBeLessThan(2.2);
      }
    }
  });
  it("rings an island, and gives a lake only its inner ripples", () => {
    const island = ripplesOf(round(120, 80, 20, false), 3), lake = ripplesOf(round(120, 80, 28, true), 3);
    const ring = island.filter((r) => r.level === 10);
    expect(ring).toHaveLength(1);
    expect(ring[0].closed).toBe(true);
    for (const [x, y] of ring[0].points) expect(Math.abs(Math.hypot(x - 120, y - 80) - 30)).toBeLessThan(1.6);
    expect([...new Set(lake.map((r) => r.level))]).toEqual([5, 10]);
  });
  it("drops loops too small to read, is the same every time, and keeps the line's points a few px apart", () => {
    expect(ripplesOf(round(120, 80, 8, true), 3)).toHaveLength(0);
    expect(ripplesOf(round(120, 80, 14, true), 3).length).toBeGreaterThan(0);
    expect(ripplesOf(straight(), 9)).toEqual(ripplesOf(straight(), 9));
    for (const { points } of ripplesOf(straight(), 3)) for (let i = 1; i < points.length - 1; i++) expect(Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])).toBeLessThan(7);
  });
});

describe("inkCoast", () => {
  const coast = (x: number) => [{ points: [[x, 0], [x, 40], [x, 80], [x, 120], [x, 150]] as Pt[], closed: false }];
  it("thickens a shore that faces away from the light, and not one that faces it", () => {
    const east = inkCoast(coast(100), straight(), 5)[0];
    expect(east.shade.length).toBeGreaterThan(0);
    // The shade bulges on the water side (east), the rim lies inland (west).
    const bulge = east.shade[0].filter(([x]) => x > 101);
    expect(bulge.length).toBeGreaterThan(3);
    expect(Math.max(...bulge.map(([x]) => x))).toBeLessThan(103.5);
    expect(east.rim.every(([x]) => x < 99.5)).toBe(true);
    // The same line with the sea to its west faces the light.
    const wet = Uint8Array.from({ length: cols * rows }, (_, k) => (k % cols) * step < 100 ? 1 : 0), shore = shoreField([[[100, 0], [100, 160]]], wet, cols, rows, step);
    const west = inkCoast(coast(100), { step, cols, rows, shore, lake: lakeMask(shore, cols, rows) }, 5)[0];
    expect(west.shade).toHaveLength(0);
    expect(west.rim.every(([x]) => x > 100.5)).toBe(true);
  });
  it("keeps a wobbled coast near where it was drawn", () => {
    const line = inkCoast(coast(100), straight(), 5)[0];
    for (const [x] of line.points) expect(Math.abs(x - 100)).toBeLessThan(1.1);
  });
});

describe("inkRivers", () => {
  const g = straight();
  const river = (width: number) => [{ points: [[20, 20], [40, 30], [60, 24], [80, 36], [92, 40]] as Pt[], width }];
  it("widens from the source and carries a river that ends short of the sea on to the shore", () => {
    const [ink] = inkRivers(river(2), g, 1);
    const end = ink.points[ink.points.length - 1];
    expect(shoreAt(g, end[0], end[1])).toBeGreaterThan(0.3);
    const half = ink.fill.length / 2, across = (i: number) => Math.hypot(ink.fill[i][0] - ink.fill[ink.fill.length - 1 - i][0], ink.fill[i][1] - ink.fill[ink.fill.length - 1 - i][1]);
    expect(across(0)).toBeLessThan(1.2);
    expect(across(half - 1)).toBeGreaterThan(3.5);
    expect(ink.banks[0].length + ink.banks[1].length).toBe(ink.fill.length);
  });
  it("passes through the points it is given, so what stands on them stays on the river", () => {
    const [ink] = inkRivers(river(2), g, 1);
    for (const [x, y] of river(2)[0].points) expect(Math.min(...ink.points.map(([px, py]) => Math.hypot(px - x, py - y)))).toBeLessThan(1.3);
  });
  it("flares less where a river does not reach water", () => {
    const inland = [{ points: [[10, 20], [30, 30], [50, 24]] as Pt[], width: 2 }];
    const wide = (r: { fill: Pt[] }) => Math.hypot(r.fill[r.fill.length / 2 - 1][0] - r.fill[r.fill.length / 2][0], r.fill[r.fill.length / 2 - 1][1] - r.fill[r.fill.length / 2][1]);
    expect(wide(inkRivers(inland, g, 1)[0])).toBeLessThan(wide(inkRivers(river(2), g, 1)[0]));
  });
});

describe("the water of a world", () => {
  const world = buildWorld(coastInput);
  it("has a distance grid that is water where the ground is, and lakes only where the author put one", () => {
    const { relief } = world;
    for (const k of [0, 500, 4000, 9000, 20000, 30000]) expect(relief.shore[k] > 0).toBe(relief.e[k] < 0 || relief.shore[k] > 0 && Math.abs(relief.e[k]) < 0.06);
    expect(relief.lake.every((v) => v === 0)).toBe(true);
    expect(buildWorld(countryInput).relief.lake.some((v) => v === 1)).toBe(true);
  });
  it("has ripples at every level, a sane number of paths, and ripples in the water", () => {
    const { ripples } = world.shore;
    expect(new Set(ripples.map((r) => r.level)).size).toBe(RIPPLE_LEVELS.length);
    expect(ripples.length).toBeLessThan(80);
    for (const { points } of ripples) for (const [x, y] of points.filter((_, i) => i % 9 === 0)) expect(shoreAt(world.relief, x, y)).toBeGreaterThan(1);
  });
  it("is the same object while the ground is unchanged", () => {
    expect(buildWorld({ ...coastInput, places: [...coastInput.places] }).shore).toBe(world.shore);
    const moved = buildWorld({ ...coastInput, places: coastInput.places.map((p) => p.id === "merrow" ? { ...p, x: 40 } : p) });
    expect(moved.shore).toBe(world.shore);
    expect(moved.relief.shore).toBe(world.relief.shore);
  });
  it("keeps every bridge on its river", () => {
    for (const w of [world, buildWorld(countryInput)]) for (const b of w.bridges) {
      expect(Math.min(...w.shore.rivers.flatMap((r) => r.points.map(([x, y]) => Math.hypot(x - b.x, y - b.y))))).toBeLessThan(3);
    }
  });
  it("puts waves only in deep open water, and tufts and pools only on marsh", () => {
    const country = buildWorld(countryInput);
    for (const w of [world, country]) for (const g of w.glyphs.filter((g) => g.icon.startsWith("g-wave"))) expect(shoreAt(w.relief, g.x, g.y)).toBeGreaterThan(20);
    expect(world.glyphs.some((g) => g.icon.startsWith("g-wave"))).toBe(true);
    expect(new Set(world.glyphs.filter((g) => g.icon.startsWith("g-wave")).map((g) => g.icon)).size).toBeGreaterThan(1);
    expect(country.glyphs.some((g) => g.icon === "g-reed")).toBe(true);
    expect(country.glyphs.some((g) => g.icon === "g-bog")).toBe(true);
    expect(world.glyphs.some((g) => g.icon === "g-tuft")).toBe(false);
  });
});
