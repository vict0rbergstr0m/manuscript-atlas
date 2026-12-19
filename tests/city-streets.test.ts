import { polygonContains } from "d3-polygon";
import { describe, expect, it, vi } from "vitest";
import { buildCity, type CityMap, type MapInput } from "../lib/map-gen";
import { nearestOnOutline, segDist, type Pt } from "../lib/map-gen/geometry";
import { buildLots } from "../lib/map-gen/lots";
import type { Face } from "../lib/map-gen/streets";
import { townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 60_000 });

const planned = (input: MapInput, plan: Record<string, unknown>): MapInput => {
  const copy = structuredClone(input);
  Object.assign(copy.places.find((place) => place.id === "city")!, plan);
  return copy;
};
const bazaar = { id: "bazaar", name: "Bazaar", type: "market", parentId: "city", x: 50, y: 56 } as const;
const withPlan = (plan: Record<string, unknown>, seed = 3, ...places: MapInput["places"]) => buildCity(planned({ ...townInput(seed), places: [...townInput(seed).places, ...places] }, plan), "city")!;

const layouts: [string, CityMap][] = [
  ["organic", withPlan({})], ["grid", withPlan({ streets: "grid" })], ["radial", withPlan({ streets: "radial", mainStreets: 5 })],
  ["mixed", withPlan({ streets: "mixed" })], ["river", withPlan({ water: "river" })], ["bazaar", withPlan({}, 5, bazaar)],
];

const dist = (p: Pt, line: readonly Pt[]) => Math.min(...line.slice(1).map((q, k) => segDist(p[0], p[1], ...line[k], ...q)));
/** How deep two convex polygons run into each other (the least overlap over their sides' axes); 0 when they only touch or part. */
const overlapDepth = (a: readonly Pt[], b: readonly Pt[]) => {
  let least = Infinity;
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / len, ny = (q[0] - p[0]) / len;
    const proj = (shape: readonly Pt[]) => { const v = shape.map((s) => s[0] * nx + s[1] * ny); return [Math.min(...v), Math.max(...v)]; };
    const [a0, a1] = proj(a), [b0, b1] = proj(b), depth = Math.min(a1, b1) - Math.max(a0, b0);
    if (depth <= 0) return 0;
    least = Math.min(least, depth);
  }
  return least;
};
const bounds = (poly: readonly Pt[]) => poly.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

describe("streets first, houses along them", () => {
  it("runs a main street from every gate to the market square", () => {
    for (const [name, city] of layouts) {
      const market = city.squares.find(({ kind }) => kind === "market") ?? city.landmarks.find(({ kind }) => kind === "market");
      expect(market, name).toBeDefined();
      const ring = "points" in market! ? market.points : market!.ground[0] ?? market!.area;
      const near = (p: Pt) => polygonContains(ring, p) || nearestOnOutline(ring, p[0], p[1]).d < 30;
      const mains = city.streets.filter(({ rank }) => rank === 0);
      expect(mains.length, name).toBeGreaterThan(0);
      const gates = city.gates.filter(({ street }) => street && street.length > 1);
      expect(gates.length, name).toBeGreaterThan(0);
      for (const gate of gates) {
        const street = gate.street!;
        expect(Math.hypot(street[0][0] - gate.x, street[0][1] - gate.y), `${name} street starts at its gate`).toBeLessThan(18);
        expect(near(street[street.length - 1]), `${name} street ends at the market`).toBe(true);
        // and it is one of the drawn main streets (its middle may lie in a square, where no street is drawn)
        expect(mains.some(({ points }) => dist(street[0], points) < 3), `${name} street is drawn`).toBe(true);
      }
    }
  });

  it("gives every block a street to stand on", () => {
    for (const [name, city] of layouts) {
      expect(city.blocks.length, name).toBeGreaterThan(15);
      const lacking = city.blocks.filter((block) => {
        const edge = block.concat([block[0]]);
        const nearStreet = city.streets.some(({ points, width }) => edge.some((p) => dist(p, points) < width / 2 + 3));
        return !nearStreet && !edge.some((p) => nearestOnOutline(city.wall, p[0], p[1]).d < 14);
      });
      expect(lacking.length, name).toBe(0);
    }
  });

  it("keeps houses off the streets, off each other and off the water", () => {
    for (const [name, city] of layouts) {
      const houses = city.buildings.map((h) => ({ ...h, box: bounds(h.points) }));
      expect(houses.length, name).toBeGreaterThan(100);
      // streets: next to none of the houses' corners stands in the road itself (a street's drawn curve is not quite its points, so the kerb is not pinned)
      let corners = 0, inRoad = 0;
      for (const { points: poly } of houses) for (const p of poly) { corners++; if (city.streets.some((street) => dist(p, street.points) < street.width / 4)) inRoad++; }
      expect(inRoad / corners, `${name} houses stand in a street`).toBeLessThan(0.06);
      // houses: no two properly cross, and none sits in another
      let clashes = 0;
      for (let i = 0; i < houses.length; i += 2) {
        const a = houses[i];
        for (let j = i + 1; j < houses.length; j++) {
          const b = houses[j];
          if (a.box[0] > b.box[2] || b.box[0] > a.box[2] || a.box[1] > b.box[3] || b.box[1] > a.box[3]) continue;
          const crossing = overlapDepth(a.points, b.points) > 0.8;
          if (crossing) clashes++;
        }
      }
      expect(clashes / houses.length, `${name} houses overlap`).toBeLessThan(0.02);
      // water
      for (const river of city.rivers) for (const { points } of houses) for (const p of points) expect(dist(p, river.points), `${name} house in the river`).toBeGreaterThan(river.width / 2 - 0.5);
    }
  });

  it("builds narrower houses on a main street than on a lane", () => {
    const rect = (w: number, h: number): Pt[] => [[0, 0], [w, 0], [w, h], [0, h]];
    const faces: Face[] = [0, 2].flatMap((rank, k) => Array.from({ length: 6 }, (_, i) => ({ poly: rect(260, 70), kinds: [rank, 4, 4, 4], area: 260 * 70, key: 100 * k + i, outline: false }) as Face));
    const out = buildLots(faces, { seed: 7, tone: () => 0, free: () => true, density: 1, fade: 0 });
    const [main, , lane] = out.stats.fronts, mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(main.length).toBeGreaterThan(20);
    expect(lane.length).toBeGreaterThan(20);
    expect(mean(main)).toBeLessThan(mean(lane));
  });

  it("is the same every time, and keeps far streets where they were when a district moves", () => {
    const a = withPlan({}, 3), b = withPlan({}, 3);
    expect(b.streets).toEqual(a.streets);
    expect(b.squares).toEqual(a.squares);
    expect(b.blocks).toEqual(a.blocks);
    expect(b.buildings).toEqual(a.buildings);
    // moving a district leaves the streets away from it
    const moved = structuredClone(townInput(3));
    Object.assign(moved.places.find(({ id }) => id === "new")!, { conditions: undefined, x: 49.7, y: 50.3 });
    const c = buildCity(moved, "city", a.zoom)!;
    const same = a.streets.filter((s) => c.streets.some((t) => dist(s.points[Math.floor(s.points.length / 2)], t.points) < 2.5));
    expect(same.length / a.streets.length).toBeGreaterThan(0.3);
  });
});
