import { describe, expect, it } from "vitest";
import type { Pt } from "../lib/map-gen/geometry";
import { LIGHT, palette, paletteVars } from "../lib/map-style";
import { offsetLine, resample, ribbon, wobble } from "../lib/map-style/hand";

const line: Pt[] = [[0, 0], [30, 10], [60, 0], [100, 25]];
const length = (points: Pt[]) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);

describe("resample", () => {
  it("does not skip a point that falls exactly on a vertex", () => {
    const out = resample([[0, 0], [1, 0], [3, 0], [5, 0], [7, 0], [9, 0], [11, 0], [13, 0]], 4.5);
    expect(out.map(([x]) => x)).toEqual([0, 4.5, 9, 13]);
  });
  it("keeps the ends and spaces the points evenly", () => {
    const out = resample(line, 5);
    expect(out[0]).toEqual(line[0]);
    expect(out[out.length - 1]).toEqual(line[3]);
    const gaps = out.slice(1, -1).map((p, i) => Math.hypot(p[0] - out[i][0], p[1] - out[i][1]));
    // a straight run is exact; across a corner the chord is a little short
    for (const gap of gaps) expect(gap).toBeGreaterThan(4.5), expect(gap).toBeLessThanOrEqual(5 + 1e-9);
    expect(resample(line, 5)).toEqual(out);
  });
});

describe("wobble", () => {
  it("is the same every time and keeps the ends of an open line", () => {
    const points = resample(line, 4);
    expect(wobble(points, 3, 0.05, 9)).toEqual(wobble(points, 3, 0.05, 9));
    expect(wobble(points, 3, 0.05, 9)).not.toEqual(wobble(points, 3, 0.05, 10));
    const out = wobble(points, 3, 0.05, 9);
    expect(out[0]).toEqual(points[0]);
    expect(out[out.length - 1]).toEqual(points[points.length - 1]);
  });

  it("never moves a point further than the amplitude", () => {
    const points = resample(line, 2), out = wobble(points, 3, 0.1, 4);
    out.forEach((p, i) => expect(Math.hypot(p[0] - points[i][0], p[1] - points[i][1])).toBeLessThanOrEqual(3 + 1e-9));
    expect(out.some((p, i) => p[0] !== points[i][0] || p[1] !== points[i][1])).toBe(true);
  });

  it("moves a place on the line the same way at any spacing", () => {
    // the point at (60, 0) is on both resamplings of a straight line, and its normal is the same
    const straight: Pt[] = [[0, 0], [120, 0]], a = wobble(resample(straight, 10), 4, 0.02, 3), b = wobble(resample(straight, 5), 4, 0.02, 3);
    expect(a.find(([x]) => x === 60)![1]).toBeCloseTo(b.find(([x]) => Math.abs(x - 60) < 1e-9)![1], 9);
  });

  it("wraps a closed line", () => {
    const square: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const out = wobble(square, 1, 0.3, 2, true);
    expect(out).toHaveLength(4);
    expect(out[0]).not.toEqual(square[0]);
  });
});

describe("ribbon", () => {
  it("is as wide as asked at each end", () => {
    const points: Pt[] = [[0, 0], [50, 0], [100, 0]], poly = ribbon(points, 2, 10);
    expect(poly).toHaveLength(6);
    // the first side runs down the line, the second back up it
    expect(Math.hypot(poly[0][0] - poly[5][0], poly[0][1] - poly[5][1])).toBeCloseTo(2, 9);
    expect(Math.hypot(poly[2][0] - poly[3][0], poly[2][1] - poly[3][1])).toBeCloseTo(10, 9);
    expect(Math.hypot(poly[1][0] - poly[4][0], poly[1][1] - poly[4][1])).toBeLessThan(10);
  });
  it("has nothing to draw for a point", () => expect(ribbon([[1, 1]], 1, 2)).toEqual([]));
});

describe("offsetLine", () => {
  it("moves the line left of its direction (up the sheet when it runs east)", () => {
    const out = offsetLine([[0, 0], [10, 0], [20, 0]], 3);
    expect(out).toEqual([[0, -3], [10, -3], [20, -3]].map(([x, y]) => [x, expect.closeTo(y, 9)]));
    expect(length(offsetLine(line, -2))).toBeGreaterThan(0);
  });
});

describe("palette", () => {
  it("names every colour as a custom property, the base of a group by the group's name", () => {
    const vars = paletteVars();
    expect(vars["--map-paper"]).toBe("#efe6d2");
    expect(vars["--map-ink"]).toBe("#3b2f23");
    expect(vars["--map-sea-shallow-outer"]).toBe("#7fa2a4");
    expect(vars["--map-forest-b1-lit"]).toBe(palette.forest.b1.lit);
    expect(Object.values(vars).every((value) => /^#[0-9a-f]{6}$/.test(value))).toBe(true);
  });
  it("lights the sheet from the upper left with a unit vector", () => {
    expect(Math.hypot(...LIGHT)).toBeCloseTo(1, 9);
    expect(LIGHT[0]).toBeLessThan(0);
    expect(LIGHT[1]).toBeLessThan(0);
  });
});
