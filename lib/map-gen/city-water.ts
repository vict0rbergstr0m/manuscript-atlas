import { dist, f1, segDist, segX, type Pt } from "./geometry";
import { fbm, hash2 } from "./noise";
import type { WaterSide } from "../schema/settlement";
import type { Spot } from "./types";

/** Where each side of the sheet lies, as an angle in radians (y runs down). */
export const sideAngle: Record<WaterSide, number> = { n: -90, ne: -45, e: 0, se: 45, s: 90, sw: 135, w: 180, nw: -135 };
for (const key of Object.keys(sideAngle) as WaterSide[]) sideAngle[key] = (sideAngle[key] * Math.PI) / 180;

/** A shore cut across the city: water lies on one side of it. */
export type Shore = {
  kind: "coast" | "lake";
  /** Roughly how many px inside the water a point is; negative on land. */
  depth: (p: Pt) => number;
  wet: (p: Pt, gap?: number) => boolean;
  /** A point moved back from the water until it stands `gap` px from it. */
  dry: (p: Pt, gap: number) => Pt;
  line: Pt[]; closed: boolean;
  /** The water's outline, for filling. */
  fill: Pt[];
  /** The nearest spot on the shoreline, and the angle (radians) from it into the water. */
  nearest: (p: Pt) => { d: number; at: Pt; toward: number };
};

/** A coast: a noisy line `reach` px from the centre in direction `angle`, with sea beyond. A lake: a noisy oval lying against that line. */
export function makeShore(kind: "coast" | "lake", ctr: Pt, angle: number, reach: number, seed: number): Shore {
  const ux = Math.cos(angle), uy = Math.sin(angle), vx = -uy, vy = ux;
  const world = (u: number, v: number): Pt => [ctr[0] + ux * u + vx * v, ctr[1] + uy * u + vy * v];
  const lu = (p: Pt) => (p[0] - ctr[0]) * ux + (p[1] - ctr[1]) * uy, lv = (p: Pt) => (p[0] - ctr[0]) * vx + (p[1] - ctr[1]) * vy;
  let depth: Shore["depth"], dry: Shore["dry"], line: Pt[], fill: Pt[], toward: (q: Pt) => number;
  if (kind === "coast") {
    const shoreU = (v: number) => reach + (fbm(v / 120 + 3, 0.5, seed + 61) - 0.5) * 44 + Math.sin(v / 170 + seed) * 8;
    depth = (p) => lu(p) - shoreU(lv(p));
    dry = (p, gap) => { const d = depth(p); return d > -gap ? [p[0] - ux * (d + gap), p[1] - uy * (d + gap)] : p; };
    line = Array.from({ length: 231 }, (_, k): Pt => { const v = (k - 115) * 10; return world(shoreU(v), v); });
    fill = [...line, world(1500, 1150), world(1500, -1150)];
    toward = () => angle;
  } else {
    const a = 120 + hash2(seed, 5, 62) * 40, b = a * (1 + hash2(seed, 6, 62) * 0.25), uc = reach + a, size = Math.sqrt(a * b);
    const radius = (phi: number) => 1 + (fbm(Math.cos(phi) * 1.3 + 5, Math.sin(phi) * 1.3 + 5, seed + 63) - 0.5) * 0.34;
    depth = (p) => { const x = (lu(p) - uc) / a, y = lv(p) / b; return (radius(Math.atan2(y, x)) - Math.hypot(x, y)) * size; };
    const centre = world(uc, 0);
    dry = (p, gap) => {
      if (depth(p) <= -gap) return p;
      const dx = p[0] - centre[0], dy = p[1] - centre[1], len = Math.hypot(dx, dy), ax = len > 1e-6 ? dx / len : -ux, ay = len > 1e-6 ? dy / len : -uy;
      let q = p;
      for (let k = 0; k < 400 && depth(q) > -gap; k++) q = [q[0] + ax, q[1] + ay];
      return q;
    };
    line = Array.from({ length: 120 }, (_, k): Pt => { const phi = k / 120 * Math.PI * 2, r = radius(phi); return world(uc + a * r * Math.cos(phi), b * r * Math.sin(phi)); });
    fill = line;
    toward = (q) => Math.atan2(centre[1] - q[1], centre[0] - q[0]);
  }
  return {
    kind, depth, dry, line, fill, closed: kind === "lake",
    wet: (p, gap = 0) => depth(p) > -gap,
    nearest: (p) => { let best = Infinity, at = line[0]; for (const q of line) { const d = dist(p, q); if (d < best) { best = d; at = q; } } return { d: best, at, toward: toward(at) }; },
  };
}

/** A river that crosses the sheet: a meandering channel, `offset` px off the centre to one side and kept clear of it. */
export function makeRiver(ctr: Pt, angle: number, offset: number, seed: number, box: [number, number]): { points: Pt[]; width: number } {
  const width = 10 + hash2(seed, 7, 64) * 4, ux = Math.cos(angle), uy = Math.sin(angle), vx = -uy, vy = ux, need = width / 2 + 34;
  const wobble = (t: number) => (fbm(t / 200 + 7, 1.5, seed + 65) - 0.5) * 2 * 60;
  const trace = (shift: number) => Array.from({ length: 118 }, (_, k): Pt => { const t = (k - 59) * 14, s = offset + shift + wobble(t); return [ctr[0] + ux * t + vx * s, ctr[1] + uy * t + vy * s]; });
  let shift = 0, points = trace(0);
  for (let pass = 0; pass < 4; pass++) {
    const near = Math.min(...points.slice(1).map((p, k) => segDist(ctr[0], ctr[1], ...points[k], ...p)));
    if (near >= need) break;
    shift += (offset < 0 ? -1 : 1) * (need - near + 2);
    points = trace(shift);
  }
  // keep the longest run that lies on the sheet, so it comes in at one edge and leaves at another
  const on = (p: Pt) => p[0] > -40 && p[0] < box[0] + 40 && p[1] > -40 && p[1] < box[1] + 40;
  let best: Pt[] = [], run: Pt[] = [];
  for (const p of points) { if (on(p)) run.push(p); else run = []; if (run.length > best.length) best = run; }
  return { points: best.map((p): Pt => [f1(p[0]), f1(p[1])]), width: f1(width) };
}

/** Where a street crosses a river's course: the point, the street's angle (degrees) and the sine of the angle between them. */
export function crossings(street: Pt[], river: Pt[]) {
  const found: { at: Pt; angle: number; sin: number }[] = [];
  for (let k = 1; k < street.length; k++) for (let j = 1; j < river.length; j++) {
    const at = segX(street[k - 1], street[k], river[j - 1], river[j]);
    if (!at) continue;
    const sx = street[k][0] - street[k - 1][0], sy = street[k][1] - street[k - 1][1], rx = river[j][0] - river[j - 1][0], ry = river[j][1] - river[j - 1][1];
    found.push({ at, angle: (Math.atan2(sy, sx) * 180) / Math.PI, sin: Math.abs(sx * ry - sy * rx) / ((Math.hypot(sx, sy) * Math.hypot(rx, ry)) || 1) });
  }
  return found;
}

/** Bridges where streets cross rivers, a deck long enough to span the water. Streets are tried in order, and a crossing within `merge` px of one already built shares it. */
export function bridgeSpots(rivers: { points: Pt[]; width: number }[], streets: { line: Pt[]; merge: number; keep?: (p: Pt) => boolean }[]): Spot[] {
  const built: Spot[] = [];
  for (const { line, merge, keep } of streets) for (const river of rivers) for (const { at, angle, sin } of crossings(line, river.points)) {
    if ((keep && !keep(at)) || built.some((b) => Math.hypot(b.x - at[0], b.y - at[1]) < merge)) continue;
    const deck = Math.min(64, river.width / Math.max(0.55, sin) + 14);
    built.push({ x: f1(at[0]), y: f1(at[1]), angle: f1(angle), scale: Math.round((deck / 24) * 100) / 100 });
  }
  return built;
}

/** A polyline moved `off` px sideways (to its right in the direction it runs; negative for the left). */
export function beside(points: Pt[], off: number): Pt[] {
  return points.map((p, k) => {
    const a = points[Math.max(0, k - 1)], b = points[Math.min(points.length - 1, k + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - ((b[1] - a[1]) / len) * off, p[1] + ((b[0] - a[0]) / len) * off];
  });
}

/** The runs of a line whose points pass `ok`, each at least two points long. */
export function runsWhere(points: Pt[], ok: (p: Pt) => boolean): Pt[][] {
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  for (const p of points) { if (ok(p)) run.push(p); else { if (run.length > 1) runs.push(run); run = []; } }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** A closed outline with a point at least every `step` px. */
export function resample(poly: Pt[], step: number): Pt[] {
  return poly.flatMap((a, k) => {
    const b = poly[(k + 1) % poly.length], n = Math.max(1, Math.ceil(dist(a, b) / step));
    return Array.from({ length: n }, (_, j): Pt => [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  });
}

/** A road cut where it enters the water: each stretch that stays dry, ending at the shore. */
export function dryRuns(line: Pt[], wet: (p: Pt) => boolean): Pt[][] {
  if (!line.some(wet)) return [line];
  const edge = (dry: Pt, soaked: Pt): Pt => { let lo = dry, hi = soaked; for (let k = 0; k < 8; k++) { const mid: Pt = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]; if (wet(mid)) hi = mid; else lo = mid; } return lo; };
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  line.forEach((p, k) => {
    if (!wet(p)) { if (!run.length && k) run.push(edge(p, line[k - 1])); run.push(p); return; }
    if (run.length) run.push(edge(line[k - 1], p));
    if (run.length > 1) runs.push(run);
    run = [];
  });
  if (run.length > 1) runs.push(run);
  return runs;
}
