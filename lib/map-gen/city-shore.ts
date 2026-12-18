import { ribbon, smooth, wobble } from "../map-style/hand";
import { H, W, f1, type Pt } from "./geometry";
import { inkCoast, type InkCoast, type InkRiver, type Ripple } from "./shore";
import type { Coast, Line } from "./types";

/**
 * The water of a city sheet as it is inked, the way the world's is (see shore.ts): the coast as a pen drew it with its heavier shaded runs and pale
 * rim, ripples running out from it, a shallow glaze along it, and rivers as ribbons. A city has no distance grid, only a test of whether a point is
 * water, so the ripples are the coast moved out to sea by fixed distances, and a stretch of one that would run back over land is cut off.
 */
export type CityShore = { coast: InkCoast[]; ripples: Ripple[]; /** Bands of shallow water along the coast. */ glaze: Pt[][]; rivers: InkRiver[] };

/** How far from the coast each ripple runs, nearest first; the first is also where the glaze ends. */
export const CITY_RIPPLES = [5, 10.5, 17] as const;
export const GLAZE_WIDTH = 9;
/** The rim lies this far inland of the coast line (see shore.ts). */
const RIM = 1.9;

const round = (list: Pt[]) => list.map(([x, y]): Pt => [f1(x), f1(y)]);

/** The runs of a line (with its index) for which `keep` holds. */
function runsOf(points: Pt[], closed: boolean, keep: (i: number) => boolean): { from: number; to: number }[] {
  const n = points.length, ok = points.map((_, i) => keep(i));
  if (ok.every(Boolean)) return [{ from: 0, to: n - 1 }];
  // A closed line is read from a point where the run breaks, so no run wraps the seam.
  const start = closed ? Math.max(0, ok.indexOf(false)) : 0, runs: { from: number; to: number }[] = [];
  let from = -1;
  for (let k = 0; k < n; k++) {
    const i = closed ? (start + k) % n : k;
    if (ok[i]) { if (from < 0) from = k; } else if (from >= 0) { runs.push({ from, to: k - 1 }); from = -1; }
  }
  if (from >= 0) runs.push({ from, to: n - 1 });
  return runs.map(({ from: a, to: b }) => closed ? { from: (start + a) % n, to: (start + b) % n } : { from: a, to: b });
}

/** Points `from` to `to` of a line, wrapping for a closed one. */
const slice = (points: Pt[], from: number, to: number): Pt[] => to >= from ? points.slice(from, to + 1) : [...points.slice(from), ...points.slice(0, to + 1)];

/** The part of an open line that matters to the sheet: from just before it first comes within `margin` of the sheet to just after it last does. A river that begins a thousand px off the sheet is not worth smoothing. */
function nearSheet(points: Pt[], margin: number): Pt[] {
  const x0 = -margin, x1 = W + margin, y0 = -margin, y1 = H + margin;
  // whether the segment from p to q passes through the box (Liang-Barsky)
  const passes = (p: Pt, q: Pt) => {
    let lo = 0, hi = 1;
    const dx = q[0] - p[0], dy = q[1] - p[1];
    for (const [d, room] of [[-dx, p[0] - x0], [dx, x1 - p[0]], [-dy, p[1] - y0], [dy, y1 - p[1]]]) {
      if (d === 0) { if (room < 0) return false; continue; }
      const t = room / d;
      if (d < 0) lo = Math.max(lo, t); else hi = Math.min(hi, t);
    }
    return lo <= hi;
  };
  let first = -1, last = -1;
  for (let i = 0; i < points.length - 1; i++) if (passes(points[i], points[i + 1])) { if (first < 0) first = i; last = i + 1; }
  return first < 0 ? [] : points.slice(first, last + 1);
}
const lengthOf = (points: Pt[]) => points.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);

/** `wet` is true where there is water; the coast is drawn with the water on the side it says. */
export function cityShore(coast: readonly Coast[], rivers: readonly Line[], wet: (p: Pt) => boolean, seed: number): CityShore {
  const ink = inkCoast(coast.map((line) => line.closed ? line : { ...line, points: nearSheet(line.points, 100) }).filter(({ points }) => points.length > 2), (x, y) => (wet([x, y]) ? 1 : -1), seed);
  const ripples: Ripple[] = [], glaze: Pt[][] = [];
  for (const line of ink) {
    const { points, rim, closed } = line;
    const toward = points.map((p, i): Pt => [(p[0] - rim[i][0]) / RIM, (p[1] - rim[i][1]) / RIM]);
    const out = (d: number): Pt[] => points.map((p, i): Pt => [p[0] + toward[i][0] * d, p[1] + toward[i][1] * d]);
    CITY_RIPPLES.forEach((d, index) => {
      const moved = out(d);
      for (const { from, to } of runsOf(moved, closed, (i) => wet(moved[i]))) {
        const run = slice(moved, from, to);
        if (run.length < 4) continue;
        const whole = closed && run.length === points.length;
        ripples.push({ points: round(wobble(run, 0.4 + index * 0.2, 1 / 30, seed + 61 + index, whole)), closed: whole, level: d });
      }
    });
    const near = out(GLAZE_WIDTH);
    for (const { from, to } of runsOf(near, closed, (i) => wet(near[i]))) {
      const edge = slice(points, from, to), far = slice(near, from, to);
      if (edge.length >= 3) glaze.push(round([...edge, ...far.reverse()]));
    }
  }
  const inked: InkRiver[] = rivers.flatMap(({ points: raw, width }, index): InkRiver[] => {
    const near = nearSheet(raw, 320);
    if (near.length < 2) return [];
    const line = wobble(smooth(near, Math.max(3, lengthOf(near) / 300)), 0.5, 1 / 14, seed + 81 + index);
    const shape = ribbon(line, width * 0.85, width * 1.15, 1), half = shape.length / 2;
    return [{ fill: round(shape), banks: [round(shape.slice(0, half)), round(shape.slice(half).reverse())], points: round(line) }];
  });
  return { coast: ink, ripples, glaze, rivers: inked };
}
