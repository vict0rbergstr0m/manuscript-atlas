import { describe, expect, it } from "vitest";
import type { Pt } from "../lib/map-gen/geometry";
import { HILL_VARIANTS, hillIcon, hillShape, PEAK_VARIANTS, peakClass, peakIcon, peakOf, peakShape, peaksOfClass, SNOW_FROM } from "../lib/map-style/peaks";

const centroid = (poly: Pt[]) => {
  // The area-weighted centre, which a thin spur cannot drag far.
  let a = 0, cx = 0;
  for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], cross = x0 * y1 - x1 * y0; a += cross; cx += (x0 + x1) * cross; }
  return a ? cx / (3 * a) : poly.reduce((s, p) => s + p[0], 0) / poly.length;
};

describe("peak shapes", () => {
  const all = Array.from({ length: PEAK_VARIANTS }, (_, n) => n);

  it("are the same every time and differ from one another", () => {
    for (const n of all) expect(peakShape(n)).toEqual(peakShape(n));
    expect(new Set(all.map((n) => JSON.stringify(peakShape(n).skyline))).size).toBe(PEAK_VARIANTS);
    // The snowcap is added to the same peak.
    expect(peakShape(20, true).skyline).toEqual(peakShape(20).skyline);
    expect(peakShape(20, true).snow).not.toBeNull();
    expect(peakShape(20).snow).toBeNull();
  });

  it("have a closed silhouette: from the foot on the left over the summit to the foot on the right", () => {
    for (const n of all) {
      const { skyline, summit, width, height } = peakShape(n);
      expect(skyline[0]).toEqual([-width / 2, 0]);
      expect(skyline[skyline.length - 1]).toEqual([width / 2, 0]);
      for (let i = 1; i < skyline.length; i++) expect(skyline[i][0]).toBeGreaterThan(skyline[i - 1][0]);
      for (const [, y] of skyline) { expect(y).toBeLessThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(-height * 1.05); }
      expect(skyline[summit][1]).toBe(Math.min(...skyline.map((p) => p[1])));
      expect(summit).toBeGreaterThan(0);
      expect(summit).toBeLessThan(skyline.length - 1);
    }
  });

  it("split into a lit face on the west and a shadow face on the east, as LIGHT says", () => {
    for (const n of all) {
      const { lit, main, ridge, spurs, skyline } = peakShape(n), foot = ridge[ridge.length - 1];
      expect(ridge[0]).toEqual(skyline[peakShape(n).summit]);
      expect(foot[1]).toBe(0);
      expect(centroid(lit)).toBeLessThan(centroid(main.poly));
      // Nothing of the lit face lies right of the ridge, nothing of the shadow face left of it, give or take the wobble of the line.
      const wobble = 0.05 * peakShape(n).width + 0.5, rx = Math.max(...ridge.map((p) => p[0])), lx = Math.min(...ridge.map((p) => p[0]));
      for (const [x] of lit) expect(x).toBeLessThanOrEqual(rx + 1e-9);
      for (const [x] of main.poly) expect(x).toBeGreaterThanOrEqual(lx - wobble);
      // The lesser peaks on the light side have their own shadow on their east.
      for (const spur of spurs) expect(spur.ridge[0][0]).toBeLessThan(ridge[0][0]);
      // Hatching lies on the shadow side of the ridge it comes from, and leans away from the light (down and to the east).
      for (const [a, b] of main.hatch) { expect(b[1]).toBeGreaterThan(a[1]); expect(b[0]).toBeGreaterThanOrEqual(a[0]); }
    }
  });

  it("come in three size classes, the biggest the widest and tallest, with snow only on the taller ones", () => {
    const mean = (cls: 0 | 1 | 2, key: "width" | "height") => peaksOfClass(cls).reduce((s, n) => s + peakShape(n)[key], 0) / peaksOfClass(cls).length;
    for (const key of ["width", "height"] as const) { expect(mean(0, key)).toBeLessThan(mean(1, key)); expect(mean(1, key)).toBeLessThan(mean(2, key)); }
    expect(peaksOfClass(0, true)).toEqual([]);
    expect(peaksOfClass(1, true).length).toBeGreaterThan(0);
    expect(peaksOfClass(2, true).length).toBeGreaterThan(0);
    expect(all.filter((n) => n >= SNOW_FROM).every((n) => peakClass(n) >= 1)).toBe(true);
    // Scree gathers at the foot of the shadow side of a big one.
    for (const n of peaksOfClass(2)) for (const [x, y] of peakShape(n).scree) { expect(y).toBeGreaterThan(0); expect(x).toBeGreaterThan(-peakShape(n).width / 2); }
    // The sprite reaches far enough for all of it.
    for (const n of all) { const s = peakShape(n); expect(s.reach).toBeGreaterThanOrEqual(s.height); expect(s.reach).toBeGreaterThanOrEqual(s.width / 2); }
  });

  it("names round-trip", () => {
    expect(peakOf(peakIcon(3))).toEqual({ n: 3, snow: false });
    expect(peakOf(peakIcon(20, true))).toEqual({ n: 20, snow: true });
    expect(peakOf("g-peak1")).toBeNull();
    expect(peakOf(hillIcon(2))).toBeNull();
  });
});

describe("hill shapes", () => {
  const all = Array.from({ length: HILL_VARIANTS }, (_, n) => n);
  it("are the same every time and differ, some of them double", () => {
    for (const n of all) expect(hillShape(n)).toEqual(hillShape(n));
    expect(new Set(all.map((n) => JSON.stringify(hillShape(n).skyline))).size).toBe(HILL_VARIANTS);
    expect(all.some((n) => hillShape(n).crescents.length === 2)).toBe(true);
  });
  it("are rounded humps standing on y = 0 with shadow crescents and two to four curved strokes each on their right", () => {
    for (const n of all) {
      const { skyline, apex, crescents, hachures, width } = hillShape(n);
      expect(skyline[0][1]).toBe(0); expect(skyline[skyline.length - 1][1]).toBe(0);
      expect(skyline[apex][1]).toBe(Math.min(...skyline.map((p) => p[1])));
      expect(crescents.length).toBeGreaterThan(0);
      expect(hachures.length).toBeGreaterThanOrEqual(2 * crescents.length);
      expect(hachures.length).toBeLessThanOrEqual(4 * crescents.length);
      for (const crescent of crescents) { expect(Math.min(...crescent.map((p) => p[0]))).toBeGreaterThan(-width / 2); expect(centroid(crescent)).toBeGreaterThan(skyline[0][0] + width * 0.3); }
    }
  });
});
