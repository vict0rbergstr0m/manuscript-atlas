import { describe, expect, it } from "vitest";
import { labelTilt, MAX_TILT, principalAxis, tiltedBox, typeset } from "../lib/map-gen/label-axis";
import type { Pt } from "../lib/map-gen/geometry";

const bar = (angle: number, length = 100, width = 10): Pt[] => {
  const a = (angle * Math.PI) / 180, pts: Pt[] = [];
  for (let i = 0; i <= 20; i++) for (let j = -2; j <= 2; j++) {
    const u = (i / 20 - 0.5) * length, v = (j / 2) * width;
    pts.push([200 + u * Math.cos(a) - v * Math.sin(a), 200 + u * Math.sin(a) + v * Math.cos(a)]);
  }
  return pts;
};

describe("principalAxis", () => {
  it("finds the axis of a bar at any tilt, and never upside down", () => {
    for (const angle of [-80, -45, -10, 0, 20, 45, 80, 100, 135, 170, 180, 190]) {
      const axis = principalAxis(bar(angle))!;
      expect(axis.angle).toBeGreaterThan(-90);
      expect(axis.angle).toBeLessThanOrEqual(90);
      const want = ((((angle + 90) % 180) + 180) % 180) - 90, diff = Math.abs(axis.angle - want);
      expect(Math.min(diff, 180 - diff)).toBeLessThan(1);
      expect(axis.elongation).toBeGreaterThan(3);
    }
  });
  it("is deterministic and ignores the order of the points", () => {
    const pts = bar(33);
    expect(principalAxis(pts)).toEqual(principalAxis(pts));
    expect(principalAxis([...pts].reverse())!.angle).toBeCloseTo(principalAxis(pts)!.angle, 9);
  });
  it("has no axis for too few points", () => expect(principalAxis([[0, 0], [1, 1]])).toBeUndefined());
});

describe("labelTilt", () => {
  it("leaves round and near-flat shapes straight", () => {
    const ring: Pt[] = Array.from({ length: 40 }, (_, i) => [Math.cos(i / 6.37) * 50, Math.sin(i / 6.37) * 50]);
    expect(labelTilt(ring)).toBeUndefined();
    expect(labelTilt(bar(2))).toBeUndefined();
  });
  it("tilts a long shape and caps the tilt", () => {
    expect(labelTilt(bar(30))).toBe(30);
    expect(labelTilt(bar(-30))).toBe(-30);
    expect(labelTilt(bar(85))).toBe(MAX_TILT);
    expect(labelTilt(bar(-85))).toBe(-MAX_TILT);
  });
});

describe("tiltedBox", () => {
  it("bounds the turned box", () => {
    expect(tiltedBox(100, 10, 0)).toEqual({ w: 100, h: 10 });
    const b = tiltedBox(100, 10, 90);
    expect(b.w).toBeCloseTo(10); expect(b.h).toBeCloseTo(100);
  });
});

describe("typeset", () => {
  it("curls quotes and apostrophes", () => {
    expect(typeset("King's Rest")).toBe("King’s Rest");
    expect(typeset("'Tis the \"Gate\"")).toBe("‘Tis the “Gate”");
    expect(typeset("Plain")).toBe("Plain");
  });
});
