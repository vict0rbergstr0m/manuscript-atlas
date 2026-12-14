import { chain, f1, mean, nearestOnOutline, region, segDist, segX, type Pt } from "./geometry";
import { edgeSegs, type Mesh } from "./mesh";
import type { Spot } from "./types";
import { chaikin } from "./wall-shape";

const area = (p: Pt[]) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
const length = (p: Pt[]) => p.reduce((s, a, i) => s + Math.hypot(p[(i + 1) % p.length][0] - a[0], p[(i + 1) % p.length][1] - a[1]), 0);
const reach = (p: Pt[]) => p.slice(1).reduce((sum, a, i) => sum + Math.hypot(a[0] - p[i][0], a[1] - p[i][1]), 0);

/** The cells of the largest connected run of `cells` over the mesh's neighbours, plus every other run that holds one of the `keep` cells (the places inside). */
export function largest(m: Mesh, cells: number[], keep: number[] = []) {
  const has = new Set(cells), seen = new Set<number>(), must = new Set(keep), runs: number[][] = [];
  for (const start of cells) {
    if (seen.has(start)) continue;
    const comp = [start];
    seen.add(start);
    for (let k = 0; k < comp.length; k++) for (const j of m.nb[comp[k]]) if (has.has(j) && !seen.has(j)) { seen.add(j); comp.push(j); }
    runs.push(comp);
  }
  const best = runs.reduce<number[]>((top, run) => run.length > top.length ? run : top, []);
  return [best, ...runs.filter((run) => run !== best && run.some((i) => must.has(i)))];
}

/** Douglas-Peucker on an open run. */
export function simplify(p: Pt[], tol: number): Pt[] {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1];
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = segDist(p[i][0], p[i][1], ...a, ...b); if (d > far) { far = d; at = i; } }
  return far <= tol ? [a, b] : [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}

export type WallLine = { points: Pt[]; closed: boolean };

/**
 * The wall that separates a district's largest run of cells, and any run that holds a place of its own (`keep`), from the rest of the city, as lines.
 * Stretches along the outer wall are not drawn: the lines are open and end on the outer wall, or one closed loop when the district does not touch it.
 * Lines are simplified and smoothed into gentle bends; points that stray outside `ok` are pulled toward the cells' centre.
 */
export function districtWall(m: Mesh, cells: number[], inside: Uint8Array, ok: (p: Pt) => boolean, outer: Pt[], keep: number[] = []): WallLine[] {
  return largest(m, cells, keep).flatMap((run) => runWall(m, run, inside, ok, outer));
}

function runWall(m: Mesh, comp: number[], inside: Uint8Array, ok: (p: Pt) => boolean, outer: Pt[]): WallLine[] {
  const set = new Set(comp);
  const lines = chain(edgeSegs(m, (p, q) => set.has(p) !== set.has(q) && !!inside[set.has(p) ? q : p]).map(({ seg }) => seg));
  const centre: Pt = [mean(comp.map((i) => m.pts[i][0])), mean(comp.map((i) => m.pts[i][1]))];
  const pull = (p: Pt): Pt => {
    for (let t = 0; t <= 1; t += 0.05) { const q: Pt = [p[0] + (centre[0] - p[0]) * t, p[1] + (centre[1] - p[1]) * t]; if (ok(q)) return q; }
    return centre;
  };
  // an end runs on to the outer wall along its last direction, or to the nearest spot on it
  const anchor = (from: Pt, toward: Pt): Pt => {
    const dx = toward[0] - from[0], dy = toward[1] - from[1], L = Math.hypot(dx, dy) || 1;
    const far: Pt = [from[0] + (dx / L) * 40, from[1] + (dy / L) * 40];
    for (let j = 0; j < outer.length; j++) { const g = segX(from, far, outer[j], outer[(j + 1) % outer.length]); if (g) return g; }
    return nearestOnOutline(outer, from[0], from[1]).at;
  };
  const out: WallLine[] = [];
  let loop: WallLine | undefined;
  for (const line of lines) {
    if (line.closed) {
      const pts = line.pts.slice(0, -1);
      if (pts.length >= 3 && area(pts) > 100 && (!loop || area(pts) > area(loop.points))) loop = { points: pts, closed: true };
    } else if (line.pts.length >= 3) out.push({ points: line.pts, closed: false });
  }
  if (loop) out.unshift(loop);
  return out.flatMap((line): WallLine[] => {
    let pts = line.closed ? line.points : simplify(line.points, 5);
    if (!line.closed) {
      const first = anchor(pts[0], [pts[0][0] * 2 - pts[1][0], pts[0][1] * 2 - pts[1][1]]), last = anchor(pts[pts.length - 1], [pts[pts.length - 1][0] * 2 - pts[pts.length - 2][0], pts[pts.length - 1][1] * 2 - pts[pts.length - 2][1]]);
      pts = [first, ...pts.slice(1, -1), last];
    }
    for (let r = 0; r < 3; r++) pts = chaikin(pts, line.closed);
    const end = line.closed ? pts.length : pts.length - 1;
    pts = pts.map((p, i) => (!line.closed && (i === 0 || i === end)) || ok(p) ? p : pull(p));
    return pts.length >= 3 && (line.closed ? area(pts) > 100 : length(pts) > 20) ? [{ points: pts, closed: line.closed }] : [];
  });
}

/** Gates where each street, walked from outside in, crosses the line; crossings closer than `gap` count once. */
export function wallGates(wall: Pt[], closed: boolean, streets: Pt[][], gap = 16): Spot[] {
  const out: Spot[] = [], segs = closed ? wall.length : wall.length - 1;
  for (const line of streets) for (let k = 1; k < line.length; k++) for (let j = 0; j < segs; j++) {
    const g = segX(line[k - 1], line[k], wall[j], wall[(j + 1) % wall.length]);
    if (!g || out.some((o) => Math.hypot(o.x - g[0], o.y - g[1]) < gap)) continue;
    out.push({ x: f1(g[0]), y: f1(g[1]), angle: f1((Math.atan2(line[k][1] - line[k - 1][1], line[k][0] - line[k - 1][0]) * 180) / Math.PI) });
  }
  return out;
}

/** Towers about every `spacing` px along the line, none at the ends of an open one or within 14 px of a gate. */
export function wallTowers(wall: Pt[], closed: boolean, gates: Spot[], spacing = 70): Pt[] {
  const segs = closed ? wall.length : wall.length - 1, total = wall.slice(0, segs).reduce((s, a, i) => s + Math.hypot(wall[(i + 1) % wall.length][0] - a[0], wall[(i + 1) % wall.length][1] - a[1]), 0);
  const count = closed ? Math.max(4, Math.round(total / spacing)) : Math.max(2, Math.round(total / spacing)), step = total / count, out: Pt[] = [];
  let run = 0, next = closed ? 0 : step;
  for (let i = 0; i < segs; i++) {
    const a = wall[i], b = wall[(i + 1) % wall.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (next <= run + L && (closed ? out.length < count : next < total - 1e-6)) {
      const t = L ? (next - run) / L : 0, p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!gates.some((g) => Math.hypot(g.x - p[0], g.y - p[1]) < 14)) out.push([f1(p[0]), f1(p[1])]);
      next += step;
    }
    run += L;
  }
  return out;
}

/** True when the wall line passes through or lies inside the polygon. */
export function wallCrosses(poly: Pt[], wall: Pt[], closed: boolean) {
  const inside = region(poly);
  return wall.some((p, i) => inside.has(...p) || ((closed || i < wall.length - 1) && poly.some((a, k) => segX(a, poly[(k + 1) % poly.length], p, wall[(i + 1) % wall.length]))));
}

/** A closed outline made by the wall-shape blend, as wall lines: the stretches inside `ok` (the city's ground), ending on the outer wall where they leave it, or one closed loop when it never does. */
export function shapedWall(poly: Pt[], ok: (p: Pt) => boolean, outer: Pt[]): WallLine[] {
  const flags = poly.map(ok);
  if (flags.every(Boolean)) return [{ points: poly, closed: true }];
  const start = flags.indexOf(false), pts = [...poly.slice(start), ...poly.slice(0, start)], here = [...flags.slice(start), ...flags.slice(0, start)];
  const snap = (p: Pt): Pt => { const near = nearestOnOutline(outer, p[0], p[1]); return near.d < 30 ? near.at : p; };
  const lines: WallLine[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (!here[i]) continue;
    let j = i;
    while (j + 1 < pts.length && here[j + 1]) j++;
    const run = pts.slice(i, j + 1), line = [snap(run[0]), ...run, snap(run[run.length - 1])];
    if (reach(line) > 20) lines.push({ points: line, closed: false });
    i = j;
  }
  return lines;
}

/** The wall with a gap wherever it runs through one of the areas (a landmark's footprint): each stretch ends on the edge of the area, which is where the footprint joins it. */
export function breakWall(line: WallLine, areas: Pt[][]): WallLine[] {
  const zones = areas.map(region), within = (p: Pt) => zones.some((zone) => zone.has(p[0], p[1]));
  let pts = line.points, flags = pts.map(within);
  if (!flags.some(Boolean)) return [line];
  if (line.closed) {
    const start = flags.indexOf(false);
    if (start < 0) return [];
    pts = [...pts.slice(start), ...pts.slice(0, start), pts[start]];
    flags = pts.map(within);
  }
  const edge = (a: Pt, b: Pt): Pt => {
    for (const area of areas) for (let j = 0; j < area.length; j++) { const hit = segX(a, b, area[j], area[(j + 1) % area.length]); if (hit) return hit; }
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const out: WallLine[] = [];
  let run: Pt[] = [];
  const flush = () => { if (run.length >= 2 && reach(run) > 8) out.push({ points: run, closed: false }); run = []; };
  pts.forEach((p, i) => {
    if (!flags[i]) {
      if (i && flags[i - 1]) run = [edge(pts[i - 1], p)];
      run.push(p);
    } else if (i && !flags[i - 1]) { run.push(edge(pts[i - 1], p)); flush(); }
  });
  flush();
  return out;
}
