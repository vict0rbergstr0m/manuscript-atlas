import { describe, expect, it } from "vitest";
import { CROWN_VARIANTS, FIR_VARIANTS, SHRUB_VARIANTS, SNAG_VARIANTS, TONES, crownShape, firShape, isTreeIcon, shrubShape, snagShape, toneOf, treeIcon, treeOf, variantsOfTone } from "../lib/map-style/trees";

describe("tree shapes", () => {
  it("are the same every time and differ from one another", () => {
    for (const [make, count] of [[crownShape, CROWN_VARIANTS], [firShape, FIR_VARIANTS], [shrubShape, SHRUB_VARIANTS], [snagShape, SNAG_VARIANTS]] as const) {
      for (let n = 0; n < count; n++) expect(make(n)).toEqual(make(n));
      expect(new Set(Array.from({ length: count }, (_, n) => JSON.stringify(make(n)))).size).toBe(count);
    }
  });

  it("stand on y = 0 with their crowns above it and a shadow to the south-east", () => {
    for (let n = 0; n < CROWN_VARIANTS; n++) {
      const { outline, shadow, reach } = crownShape(n);
      expect(Math.max(...outline.map((p) => p[1]))).toBeLessThanOrEqual(0);
      expect(Math.min(...outline.map((p) => p[1]))).toBeGreaterThan(-reach);
      expect(shadow.x).toBeGreaterThan(0);
      expect(shadow.y).toBeGreaterThan(0);
    }
    for (let n = 0; n < FIR_VARIANTS; n++) expect(Math.max(...firShape(n).outline.map((p) => p[1]))).toBeLessThanOrEqual(0);
  });

  it("name their icons, and every shade has variants", () => {
    expect(treeOf(treeIcon("fir", 3))).toEqual({ kind: "fir", n: 3 });
    expect(treeOf("g-peak-v1")).toBeNull();
    expect(isTreeIcon("g-tree-b1")).toBe(true);
    expect(isTreeIcon("g-hill-v1")).toBe(false);
    for (const kind of ["crown", "fir"] as const) for (let t = 0; t < TONES; t++) {
      expect(variantsOfTone(kind, t).length).toBeGreaterThan(0);
      for (const n of variantsOfTone(kind, t)) expect(toneOf(n)).toBe(t);
    }
  });
});
