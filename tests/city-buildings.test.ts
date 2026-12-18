import { polygonArea, polygonContains } from "d3-polygon";
import { describe, expect, it } from "vitest";
import { buildCity } from "../lib/map-gen";
import { buildBlock, convexPieces, inset, isConvex } from "../lib/map-gen/buildings";
import { nearestOnOutline, type Pt } from "../lib/map-gen/geometry";
import { roofSlopes } from "../lib/map-style";
import { townInput } from "./city-plan-fixtures";

const block: Pt[] = [[100, 100], [124, 98], [128, 118], [112, 128], [98, 118]];
const tone = () => 1;
/** The block a hair larger, so a corner that sits on its edge counts as inside. */
const grown = (poly: Pt[]): Pt[] => { const c = poly.reduce((s, p): Pt => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0] as Pt); return poly.map((p): Pt => [c[0] + (p[0] - c[0]) * 1.01, c[1] + (p[1] - c[1]) * 1.01]); };

describe("the houses of a block", () => {
  it("are the same on every build", () => {
    expect(buildBlock(block, 3, 7, tone)).toEqual(buildBlock(block, 3, 7, tone));
    expect(buildBlock(block, 4, 7, tone)).not.toEqual(buildBlock(block, 3, 7, tone));
  });

  it("stand inside the block, round a yard, and do not overlap", () => {
    const { buildings, courtyard } = buildBlock(block, 3, 7, tone);
    expect(buildings.length).toBeGreaterThan(5);
    expect(courtyard).toBeDefined();
    for (const { points } of buildings) for (const p of points) expect(polygonContains(grown(block), p)).toBe(true);
    // the shapes are simple: no two share more than an edge's worth of ground (a point at the middle of one is not in another)
    buildings.forEach((a, i) => buildings.forEach((b, j) => {
      if (i === j) return;
      const mid: Pt = [a.points.reduce((s, p) => s + p[0], 0) / a.points.length, a.points.reduce((s, p) => s + p[1], 0) / a.points.length];
      expect(polygonContains(b.points, mid)).toBe(false);
    }));
  });

  it("have a ridge inside the roof, parallel to the street for houses that front it, splitting it into a lit and a shaded slope", () => {
    const { buildings } = buildBlock(block, 5, 9, tone);
    let parallel = 0;
    for (const { points, ridge } of buildings) {
      const [a, b] = ridge, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(length).toBeGreaterThan(1);
      // both ends of the ridge are on the roof's outline
      for (const end of ridge) expect(Math.min(...points.map((p, i) => { const q = points[(i + 1) % points.length], dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((end[0] - p[0]) * dx + (end[1] - p[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(end[0] - p[0] - t * dx, end[1] - p[1] - t * dy); }))).toBeLessThan(0.3);
      // a quad's first side is the one on the street
      if (points.length === 4) {
        const front: Pt = [points[1][0] - points[0][0], points[1][1] - points[0][1]], ridgeDir: Pt = [b[0] - a[0], b[1] - a[1]];
        if (Math.abs(front[0] * ridgeDir[1] - front[1] * ridgeDir[0]) / (Math.hypot(...front) * length) < 0.1) parallel++;
      }
      const [lit, shade] = roofSlopes({ points, ridge, tone: 0 });
      expect(Math.abs(polygonArea(lit)) + Math.abs(polygonArea(shade))).toBeCloseTo(Math.abs(polygonArea(points)), 0);
    }
    expect(parallel / buildings.length).toBeGreaterThan(0.5);
  });

  it("are cut from a block that is not convex too, piece by piece", () => {
    const ell: Pt[] = [[0, 0], [30, 0], [30, 12], [12, 12], [12, 30], [0, 30]];
    const { buildings } = buildBlock(ell, 2, 3, tone);
    expect(buildings.length).toBeGreaterThan(8);
    for (const { points } of buildings) for (const p of points) expect(polygonContains(ell, p) || p[0] <= 0.05 || p[1] <= 0.05 || p[0] >= 29.95).toBe(true);
    expect(convexPieces(ell).length).toBeGreaterThanOrEqual(2);
    expect(convexPieces(ell).every((piece) => isConvex(piece))).toBe(true);
  });

  it("make a small block one building or a few side by side", () => {
    const small: Pt[] = [[0, 0], [9, 0], [9, 6], [0, 6]];
    const { buildings, courtyard } = buildBlock(small, 1, 2, tone);
    expect(courtyard).toBeUndefined();
    expect(buildings.length).toBeGreaterThanOrEqual(1);
    expect(buildings.length).toBeLessThanOrEqual(4);
    expect(inset(small, 5)).toBeNull();
  });

  it("are in every city: in the ground of a block or garden, and the same for the same seed", () => {
    const city = buildCity(townInput(3), "city")!, again = buildCity(townInput(3), "city")!;
    expect(city.buildings.length).toBeGreaterThan(100);
    expect(again.buildings).toEqual(city.buildings);
    expect(city.buildings.every(({ tone: t }) => t >= 0 && t < 4)).toBe(true);
    // a house's front corners sit on the edge of its block, so a corner on the outline counts as inside
    const ground = [...city.blocks, ...city.gardens], near = (p: Pt) => ground.some((blk) => polygonContains(blk, p) || nearestOnOutline(blk, p[0], p[1]).d < 0.35);
    const inside = city.buildings.filter(({ points }) => points.every(near));
    expect(inside.length / city.buildings.length).toBeGreaterThan(0.97);
  });
});
