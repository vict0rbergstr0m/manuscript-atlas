import { describe, expect, it } from "vitest";
import { grainPixels, GRAIN_SIZE } from "../app/map/grain";
import { MAX_PIXELS, MAX_RESOLUTION, resolutionOf, softShapes } from "../app/map/soft-layers";

describe("soft layers", () => {
  it("draws the hillshade dark then light and the forest heart as the stylesheet fills them", () => {
    const { shade, heart } = softShapes({ areas: { shade: { dark: ["a", "b"], light: ["c"] }, forestHeart: "h" } } as never);
    expect(shade).toEqual([{ d: "a", fill: "#5a4532", alpha: 0.08 }, { d: "b", fill: "#5a4532", alpha: 0.08 }, { d: "c", fill: "#fbf3dc", alpha: 0.22 }]);
    expect(heart).toEqual([{ d: "h", fill: "#4f6d38", alpha: 0.16 }]);
  });

  it("is made at no more than two pixels a unit and four million in all", () => {
    expect(resolutionOf(100, 100)).toBe(MAX_RESOLUTION);
    const big = resolutionOf(4000, 3000);
    expect(big).toBeLessThan(1);
    expect((4000 * big) * (3000 * big)).toBeLessThanOrEqual(MAX_PIXELS);
  });
});

describe("grain", () => {
  it("is the same noise every time, brown, and faint", () => {
    const a = grainPixels(), b = grainPixels();
    expect(a).toEqual(b);
    expect(a).toHaveLength(GRAIN_SIZE * GRAIN_SIZE * 4);
    expect([a[0], a[1], a[2]]).toEqual([59, 46, 33]);
    const alphas = Array.from({ length: GRAIN_SIZE * GRAIN_SIZE }, (_, i) => a[i * 4 + 3]);
    expect(Math.max(...alphas)).toBeLessThanOrEqual(45);
    expect(alphas.reduce((sum, v) => sum + v, 0) / alphas.length).toBeGreaterThan(10);
  });
});
