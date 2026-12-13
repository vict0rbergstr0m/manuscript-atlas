import { polygonArea, polygonContains } from "d3-polygon";
import { f1, nearestOnOutline, segDist, segX, type Pt } from "./geometry";

/** Distance along a ray from `origin` to where it first leaves the polygon, with the point; null if it never does. */
export function rayHit(poly: Pt[], origin: Pt, angle: number, reach = 1600): { d: number; at: Pt } | null {
  const far: Pt = [origin[0] + Math.cos(angle) * reach, origin[1] + Math.sin(angle) * reach];
  let best: { d: number; at: Pt } | null = null;
  for (let k = 0; k < poly.length; k++) {
    const hit = segX(origin, far, poly[k], poly[(k + 1) % poly.length]);
    if (!hit) continue;
    const d = Math.hypot(hit[0] - origin[0], hit[1] - origin[1]);
    if (d > 1 && (!best || d < best.d)) best = { d, at: hit };
  }
  return best;
}

/** How far the outline lies from the centre in every direction, smoothed, as a function of the angle (radians). */
export function reachFn(poly: Pt[], origin: Pt, steps = 72) {
  const raw = Array.from({ length: steps }, (_, k) => rayHit(poly, origin, (k / steps) * Math.PI * 2)?.d ?? 0);
  const fill = raw.some((d) => d > 0) ? raw.reduce((a, d) => a + d, 0) / raw.filter((d) => d > 0).length : 200;
  const soft = raw.map((_, k) => {
    let sum = 0;
    for (let o = -2; o <= 2; o++) sum += raw[(k + o + steps) % steps] || fill;
    return sum / 5;
  });
  return (angle: number) => {
    const t = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * steps, k = Math.floor(t), f = t - k;
    return soft[k % steps] * (1 - f) + soft[(k + 1) % steps] * f;
  };
}

/** An angle in [0, 2π). */
export const turn = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

/** A closed outline moved `d` outward, thinned and smoothed so a small bend does not fold over itself. */
export function offsetOutline(poly: Pt[], d: number): Pt[] {
  const thin: Pt[] = [];
  for (const p of poly) if (!thin.length || Math.hypot(p[0] - thin[thin.length - 1][0], p[1] - thin[thin.length - 1][1]) >= 7) thin.push(p);
  const n = thin.length;
  if (n < 6) return poly;
  const sign = polygonArea(thin) > 0 ? 1 : -1;
  const moved = thin.map((p, i): Pt => {
    const a = thin[(i - 2 + n) % n], b = thin[(i + 2) % n], tx = b[0] - a[0], ty = b[1] - a[1], L = Math.hypot(tx, ty) || 1;
    return [p[0] + (sign * ty / L) * d, p[1] + (-sign * tx / L) * d];
  });
  for (let pass = 0; pass < 4; pass++) {
    const prev = moved.map((p): Pt => [p[0], p[1]]);
    moved.forEach((p, i) => { p[0] = (prev[(i - 1 + n) % n][0] + 2 * prev[i][0] + prev[(i + 1) % n][0]) / 4; p[1] = (prev[(i - 1 + n) % n][1] + 2 * prev[i][1] + prev[(i + 1) % n][1]) / 4; });
  }
  // A sharp bend can leave a point nearer the old line than `d`, or across it: push it back out to `d`. Where the ground is too narrow for that, the ring skips across.
  return moved.flatMap((p): Pt[] => {
    const { d: near, at } = nearestOnOutline(poly, p[0], p[1]), within = polygonContains(poly, p);
    if (!within && near >= d * 0.9) return [[f1(p[0]), f1(p[1])]];
    const dx = within ? at[0] - p[0] : p[0] - at[0], dy = within ? at[1] - p[1] : p[1] - at[1], L = Math.hypot(dx, dy) || 1, q: Pt = [f1(at[0] + (dx / L) * d), f1(at[1] + (dy / L) * d)];
    return polygonContains(poly, q) ? [] : [q];
  });
}

/** Smallest distance from a polygon to a polyline; 0 where they touch or cross. */
export function polyLineDist(poly: Pt[], line: Pt[], inside: (p: Pt) => boolean): number {
  let best = Infinity;
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k];
    if (inside(a) || inside(b)) return 0;
    for (let j = 0; j < poly.length; j++) {
      const c = poly[j], d = poly[(j + 1) % poly.length];
      if (segX(a, b, c, d)) return 0;
      best = Math.min(best, segDist(c[0], c[1], a[0], a[1], b[0], b[1]), segDist(a[0], a[1], c[0], c[1], d[0], d[1]), segDist(b[0], b[1], c[0], c[1], d[0], d[1]));
    }
  }
  return best;
}

/** The axis (degrees) of a polyline segment folded into [0, 180). */
export const axisOf = (a: Pt, b: Pt) => ((((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI) % 180) + 180) % 180;
