import { fbm } from "../map-gen/noise";
import type { Pt } from "../map-gen/geometry";

/**
 * Helpers for lines that look drawn by a hand: even spacing, a gentle seeded wander, a width that swells. All pure and seeded, so a line
 * wobbles the same way on every load.
 */

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Points every `step` along the polyline (the first and last are kept; the last may be nearer than `step` to the one before). */
export function resample(points: Pt[], step: number): Pt[] {
  if (points.length < 2 || !(step > 0)) return points.map(([x, y]): Pt => [x, y]);
  const out: Pt[] = [[points[0][0], points[0][1]]];
  let carried = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = dist(a, b);
    if (!length) continue;
    // A point that falls exactly on the end of a piece belongs to it (a hair of slack for rounding), or it would be skipped and the gap doubled.
    let at = step - carried, lastAt = -carried;
    for (; at <= length + 1e-9; at += step) { out.push([a[0] + (b[0] - a[0]) * Math.min(at, length) / length, a[1] + (b[1] - a[1]) * Math.min(at, length) / length]); lastAt = at; }
    carried = length - lastAt;
  }
  const last = points[points.length - 1], end = out[out.length - 1];
  if (dist(end, last) > 1e-9) out.push([last[0], last[1]]); else out[out.length - 1] = [last[0], last[1]];
  return out;
}

/** The unit normal (to the left of travel) at each point, from the neighbours either side. */
function normals(points: Pt[], closed: boolean): Pt[] {
  const n = points.length;
  return points.map((_, i) => {
    const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1;
    return [dy / length, -dx / length] as Pt;
  });
}

/**
 * Each point moved along its normal by up to `amp`, by fractal noise of where it is (`freq` is cycles per unit): the offset depends on position,
 * not on the point's index, so resampling a line more finely does not change how it wanders. An open line keeps its end points where they are.
 */
export function wobble(points: Pt[], amp: number, freq: number, seed: number, closed = false): Pt[] {
  const normal = normals(points, closed);
  return points.map(([x, y], i): Pt => {
    if (!closed && (i === 0 || i === points.length - 1)) return [x, y];
    const offset = (fbm(x * freq, y * freq, seed) - 0.5) * 2 * amp;
    return [x + normal[i][0] * offset, y + normal[i][1] * offset];
  });
}

/** The polyline moved sideways by `d`: positive to the left of its direction on screen (travelling east, left is up the sheet). */
export function offsetLine(points: Pt[], d: number): Pt[] {
  const normal = normals(points, false);
  return points.map(([x, y], i): Pt => [x + normal[i][0] * d, y + normal[i][1] * d]);
}

/**
 * A closed polygon round the line whose full width goes from `w0` at its start to `w1` at its end, for a river that widens to the sea. `ease`
 * bends the growth: above 1 it stays narrow longer and swells late. Down one side and back up the other.
 */
export function ribbon(points: Pt[], w0: number, w1: number, ease = 1.5): Pt[] {
  if (points.length < 2) return [];
  const normal = normals(points, false), lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + dist(points[i - 1], points[i]));
  const total = lengths[lengths.length - 1] || 1;
  const half = points.map((_, i) => (w0 + (w1 - w0) * (lengths[i] / total) ** ease) / 2);
  const side = (sign: number) => points.map(([x, y], i): Pt => [x + normal[i][0] * half[i] * sign, y + normal[i][1] * half[i] * sign]);
  return [...side(1), ...side(-1).reverse()];
}

/**
 * A curve through the points (centripetal Catmull-Rom, the same curve the sheet draws a line with), as a polyline with a point about every `spacing`
 * units. It passes through every point it is given, so a bridge placed on a river's point still sits on the river. A closed line wraps round.
 */
export function smooth(points: Pt[], spacing: number, closed = false): Pt[] {
  // Repeated points would divide by nothing.
  const list = points.filter((p, i) => i === 0 || dist(p, points[i - 1]) > 1e-6);
  const n = list.length;
  if (n < 3 || !(spacing > 0)) return list.map(([x, y]): Pt => [x, y]);
  const at = (i: number): Pt => closed ? list[(i + n) % n] : i < 0 ? [2 * list[0][0] - list[1][0], 2 * list[0][1] - list[1][1]] : i >= n ? [2 * list[n - 1][0] - list[n - 2][0], 2 * list[n - 1][1] - list[n - 2][1]] : list[i];
  const out: Pt[] = [];
  for (let i = 0, last = closed ? n : n - 1; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const t1 = Math.sqrt(dist(p0, p1)), t2 = t1 + Math.sqrt(dist(p1, p2)), t3 = t2 + Math.sqrt(dist(p2, p3));
    const count = Math.max(1, Math.round(dist(p1, p2) / spacing));
    for (let k = 0; k < count; k++) {
      const t = t1 + ((t2 - t1) * k) / count, mix = (a: Pt, b: Pt, ta: number, tb: number): Pt => { const u = (t - ta) / (tb - ta); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
      const a1 = mix(p0, p1, 0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
      const b1 = mix(a1, a2, 0, t2), b2 = mix(a2, a3, t1, t3);
      out.push(mix(b1, b2, t1, t2));
    }
  }
  if (!closed) out.push([list[n - 1][0], list[n - 1][1]]);
  return out;
}

/** One round of corner cutting: each corner is replaced by two points a quarter of the way along its edges. An open line keeps its end points. */
export function chaikin(points: Pt[], closed = false): Pt[] {
  const n = points.length;
  if (n < 3) return points.map(([x, y]): Pt => [x, y]);
  const out: Pt[] = closed ? [] : [[points[0][0], points[0][1]]];
  for (let i = 0, last = closed ? n : n - 1; i < last; i++) {
    const a = points[i], b = points[(i + 1) % n];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  if (!closed) out.push([points[n - 1][0], points[n - 1][1]]);
  return out;
}
