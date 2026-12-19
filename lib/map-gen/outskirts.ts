import { roofOf } from "./buildings";
import { segDist, segX, type Pt } from "./geometry";
import { hash2, idNum, rng } from "./noise";
import type { CityField, Glyph, Outskirts, Spot } from "./types";

/**
 * The land outside a city's walls, laid along the roads that leave its gates (the way the streets inside are laid along their blocks):
 *  - a straggle of houses on both sides of each road, close and tidy at the gate and thinning out with gaps, mostly hovels and small houses with
 *    thatch and wood roofs, each with a garden behind it, some with a hedge round it and a tree;
 *  - a few orchards (a hedged plot of tree discs) behind them, and one mill for a town or city: a windmill on the highest ground near a road, or a
 *    watermill on a river bank outside the walls;
 *  - open-field strips: groups of four to ten long narrow strips run out at right angles from each road, in alternating tones, with a hedgerow round
 *    each group; further out the groups give way to larger, more ragged patches (where beasts graze), thinning out until the land is left open;
 *  - a bridge where a road crosses a river outside the walls.
 * Everything keeps `glacis` clear of the wall and its gatehouses, off the roads, the water and each other. Seeded by the city and by each road's key.
 */

export type OutskirtsIn = {
  seed: number;
  /** What kind of settlement: its size sets how far the houses reach, and whether it has a mill. */
  kind: "hamlet" | "village" | "town" | "port" | "city" | "castle";
  population: number;
  /** `none`: nothing outside the wall. `some` and `many` reach further. */
  level: "auto" | "none" | "some" | "many";
  size: Pt;
  /** The roads out of the gates, each from the gate outward, with a key that is the same whenever it is the same road. */
  roads: { key: string; points: Pt[] }[];
  /** The wall's outline (for the clear ground before it) and whether a point lies inside its ground. */
  wall: Pt[];
  inWall: (p: Pt) => boolean;
  /** How far the houses and fields keep from the wall's line: the glacis, and the second wall's ring when there is one. */
  glacis: number;
  /** Whether a point is dry ground that nothing else holds: not water, steep, a landmark's ground or off the sheet (forest is cleared where houses and fields go). */
  free: (p: Pt) => boolean;
  /** How high the ground is at a point, for choosing the rise a windmill stands on. */
  rise: (p: Pt) => number;
  rivers: { points: Pt[]; width: number }[];
  /** The bridges that are already drawn, so a new one keeps off them. */
  bridged: Pt[];
};
export type OutskirtsOut = { outskirts: Outskirts; fields: CityField[]; trees: Glyph[]; bridges: Spot[];
  /** Whether something stands within `pad` of a point: a house, a garden, a plot of fields or an orchard (the forest is cleared there). */
  occupies: (x: number, y: number, pad: number) => boolean };

/** Half the width of a road with its edge, as it is drawn. */
const ROAD = 4.3;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r1 = (p: Pt): Pt => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
const rotate = (v: Pt, a: number): Pt => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];

type Line = { key: string; pts: Pt[]; cum: number[]; len: number; salt: number };
function lineOf(key: string, points: Pt[], size: Pt): Line | null {
  const pts: Pt[] = [], x0 = 12, y0 = 12, x1 = size[0] - 12, y1 = size[1] - 12, on = (p: Pt) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
  for (let k = 0; k < points.length; k++) {
    const p = points[k];
    if (on(p)) { pts.push(p); continue; }
    // the road leaves the sheet: it ends where it crosses the margin
    if (k && on(points[k - 1])) {
      const a = points[k - 1], dx = p[0] - a[0], dy = p[1] - a[1];
      let t = 1;
      if (dx > 0) t = Math.min(t, (x1 - a[0]) / dx); else if (dx < 0) t = Math.min(t, (x0 - a[0]) / dx);
      if (dy > 0) t = Math.min(t, (y1 - a[1]) / dy); else if (dy < 0) t = Math.min(t, (y0 - a[1]) / dy);
      if (t > 0) pts.push([a[0] + dx * t, a[1] + dy * t]);
    }
    break;
  }
  if (pts.length < 2) return null;
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  return { key, pts, cum, len: cum[cum.length - 1], salt: idNum(key) };
}
function pointAt(line: Line, s: number): Pt {
  const { pts, cum } = line;
  s = clamp(s, 0, line.len);
  let k = 1;
  while (k < pts.length - 1 && cum[k] < s) k++;
  const l = cum[k] - cum[k - 1] || 1, t = (s - cum[k - 1]) / l;
  return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t];
}
/** The road's point at `s` and its unit direction there (read over a few px, so a bend does not turn the houses at a kink). */
function frame(line: Line, s: number): { p: Pt; t: Pt } {
  const p = pointAt(line, s), a = pointAt(line, s - 3), b = pointAt(line, s + 3), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { p, t: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
}
/** A rectangle in a frame: `u` along, `v` across, from `a0` to `a1` and `b0` to `b1`, about `c`. */
const rectAt = (c: Pt, u: Pt, v: Pt, a0: number, a1: number, b0: number, b1: number): Pt[] =>
  ([[a0, b0], [a1, b0], [a1, b1], [a0, b1]] as Pt[]).map(([a, b]): Pt => [c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b]);
const mid = (q: Pt[]): Pt => [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length];

/** Whether two convex polygons share ground. */
function overlap(a: Pt[], b: Pt[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], nx = q[1] - p[1], ny = p[0] - q[0];
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of a) { const d = v[0] * nx + v[1] * ny; if (d < a0) a0 = d; if (d > a1) a1 = d; }
      for (const v of b) { const d = v[0] * nx + v[1] * ny; if (d < b0) b0 = d; if (d > b1) b1 = d; }
      if (a1 <= b0 || b1 <= a0) return false;
    }
  }
  return true;
}
const convex = (q: Pt[]) => {
  let sign = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length], c = q[(i + 2) % q.length], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) continue;
    if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
  }
  return true;
};
/** How far a segment is from a convex polygon: nothing if it crosses or lies in it. */
function segQuad(ax: number, ay: number, bx: number, by: number, q: Pt[]): number {
  let d = Infinity, inA = true, inB = true, sa = 0, sb = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i], e = q[(i + 1) % q.length];
    d = Math.min(d, segDist(c[0], c[1], ax, ay, bx, by), segDist(ax, ay, c[0], c[1], e[0], e[1]), segDist(bx, by, c[0], c[1], e[0], e[1]));
    const za = (e[0] - c[0]) * (ay - c[1]) - (e[1] - c[1]) * (ax - c[0]), zb = (e[0] - c[0]) * (by - c[1]) - (e[1] - c[1]) * (bx - c[0]);
    if (i === 0) { sa = Math.sign(za); sb = Math.sign(zb); }
    if (Math.sign(za) !== sa || za === 0) inA = false;
    if (Math.sign(zb) !== sb || zb === 0) inB = false;
    if (segX([ax, ay], [bx, by], c, e)) return 0;
  }
  return inA || inB ? 0 : d;
}
/** Whether a disc touches a convex polygon. */
function discHits(x: number, y: number, r: number, q: Pt[]): boolean {
  let inside = true;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    if (segDist(x, y, a[0], a[1], b[0], b[1]) < r) return true;
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) inside = false;
  }
  if (inside) return true;
  // the other winding
  inside = true;
  for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0) inside = false; }
  return inside;
}

/** A closed outline with the points that bend it by less than `tol` left out (Douglas and Peucker). */
function simplify(poly: Pt[], tol: number): Pt[] {
  if (poly.length < 12) return poly;
  const keep = new Uint8Array(poly.length), n = poly.length, cut = (i: number, j: number) => {
    let far = 0, at = -1;
    for (let k = i + 1; k < j; k++) { const d = segDist(poly[k][0], poly[k][1], poly[i][0], poly[i][1], poly[j % n][0], poly[j % n][1]); if (d > far) { far = d; at = k; } }
    if (at >= 0 && far > tol) { keep[at] = 1; cut(i, at); cut(at, j); }
  };
  // split the loop in two at its far corners so each half is a line
  let far = 0, opposite = 1;
  for (let k = 1; k < n; k++) { const d = Math.hypot(poly[k][0] - poly[0][0], poly[k][1] - poly[0][1]); if (d > far) { far = d; opposite = k; } }
  keep[0] = 1; keep[opposite] = 1;
  cut(0, opposite); cut(opposite, n);
  return poly.filter((_, k) => keep[k]);
}

/** How far the houses reach along a road at the most, by kind and size: a city's straggle 60 to 140 px, a town's 30 to 70. */
export function suburbReach(kind: OutskirtsIn["kind"], population: number): number {
  const t = clamp(Math.log2(Math.max(population, 500) / 1500) / 5, 0, 1);
  switch (kind) {
    case "city": return 60 + 80 * t;
    case "town": case "port": return 30 + 40 * t;
    case "castle": return 22 + 22 * t;
    case "village": return 18 + 17 * t;
    default: return 10 + 10 * t;
  }
}
/** Whether a settlement of this kind has a mill: a town or a city (a port too), not a village, hamlet or castle. */
export const hasMill = (kind: OutskirtsIn["kind"]) => kind === "city" || kind === "town" || kind === "port";

type Disc = { x: number; y: number; r: number; o: number };

export function buildOutskirts(inp: OutskirtsIn): OutskirtsOut {
  const { seed, kind, level, glacis, free } = inp, inWall = inp.inWall, [SW, SH] = inp.size;
  const out: Outskirts = { houses: [], gardens: [], hedges: [], orchards: [], copses: [], roads: [], farms: [] };
  const fields: CityField[] = [], trees: Glyph[] = [], bridges: Spot[] = [];
  const lines = inp.roads.map((r) => lineOf(r.key, r.points, inp.size)).filter((l): l is Line => !!l);
  const blocks: Pt[][] = [];
  const result = (): OutskirtsOut => {
    const cells = new Map<number, { q: Pt[]; b: number[] }[]>();
    for (const q of [...blocks, ...out.gardens, ...out.houses.map((h) => h.points)]) {
      const b = [Math.min(...q.map((p) => p[0])) - 4, Math.min(...q.map((p) => p[1])) - 4, Math.max(...q.map((p) => p[0])) + 4, Math.max(...q.map((p) => p[1])) + 4];
      for (let cx = Math.floor(b[0] / 16); cx <= Math.floor(b[2] / 16); cx++) for (let cy = Math.floor(b[1] / 16); cy <= Math.floor(b[3] / 16); cy++) {
        const key = (cx + 8) * 1024 + cy + 8, list = cells.get(key), item = { q, b };
        if (list) list.push(item); else cells.set(key, [item]);
      }
    }
    const occupies = (x: number, y: number, pad: number) => !!cells.get((Math.floor(x / 16) + 8) * 1024 + Math.floor(y / 16) + 8)?.some(({ q, b }) => x >= b[0] - pad + 4 && x <= b[2] + pad - 4 && y >= b[1] - pad + 4 && y <= b[3] + pad - 4 && discHits(x, y, pad, q));
    return { outskirts: out, fields, trees, bridges, occupies };
  };

  // --- a grid of the wall's and the roads' segments, so a point asks only about the few near it
  const CELL = 24, cellOf = (x: number, y: number) => (Math.floor(x / CELL) + 8) * 1024 + Math.floor(y / CELL) + 8;
  const grid = (segs: [Pt, Pt][], reach: number) => {
    const cells = new Map<number, [number, number, number, number][]>();
    for (const [a, b] of segs) {
      const x0 = Math.floor((Math.min(a[0], b[0]) - reach) / CELL), x1 = Math.floor((Math.max(a[0], b[0]) + reach) / CELL);
      const y0 = Math.floor((Math.min(a[1], b[1]) - reach) / CELL), y1 = Math.floor((Math.max(a[1], b[1]) + reach) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const key = (cx + 8) * 1024 + cy + 8, list = cells.get(key);
        if (list) list.push([a[0], a[1], b[0], b[1]]); else cells.set(key, [[a[0], a[1], b[0], b[1]]]);
      }
    }
    const gap = (x: number, y: number) => {
      const list = cells.get(cellOf(x, y));
      if (!list) return 99;
      let d = 99;
      for (const [ax, ay, bx, by] of list) { const v = segDist(x, y, ax, ay, bx, by); if (v < d) d = v; }
      return d;
    };
    /** Whether any segment comes within `g` of a convex quad (the cells it covers hold every segment that near). */
    const near = (q: Pt[], g: number) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of q) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
        const list = cells.get((cx + 8) * 1024 + cy + 8);
        if (list) for (const [ax, ay, bx, by] of list) if (segQuad(ax, ay, bx, by, q) < g) return true;
      }
      return false;
    };
    return Object.assign(gap, { near });
  };
  const wallSegs: [Pt, Pt][] = inp.wall.map((p, i) => [p, inp.wall[(i + 1) % inp.wall.length]]);
  /** How far a point is from the wall's line, up to a cap of about the glacis and a little more (beyond it, 99). */
  const wallGap = grid(wallSegs, glacis + 8);
  const roadSegs: [Pt, Pt][] = [];
  for (const l of lines) for (let k = 1; k < l.pts.length; k++) roadSegs.push([l.pts[k - 1], l.pts[k]]);
  const roadGap = grid(roadSegs, 14);
  const onSheet = (p: Pt) => p[0] > 14 && p[0] < SW - 14 && p[1] > 14 && p[1] < SH - 14;
  /** A point is outside the walls: read off a simplified outline, which cannot change the answer for a point that keeps the glacis clear of the real one. */
  const hull = simplify(inp.wall, 3.5), hx0 = Math.min(...hull.map((p) => p[0])), hx1 = Math.max(...hull.map((p) => p[0])), hy0 = Math.min(...hull.map((p) => p[1])), hy1 = Math.max(...hull.map((p) => p[1]));
  const outside = (p: Pt) => {
    if (p[0] < hx0 || p[0] > hx1 || p[1] < hy0 || p[1] > hy1) return true;
    let c = false;
    for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
      const [xi, yi] = hull[i], [xj, yj] = hull[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
    }
    return !c;
  };
  /** Open ground clear of the wall's glacis and outside the walls. */
  const clear = (p: Pt) => onSheet(p) && wallGap(p[0], p[1]) >= glacis && outside(p) && free(p);

  // --- bridges: where a road crosses a river outside the walls
  for (const l of lines) for (let k = 1; k < l.pts.length; k++) for (const river of inp.rivers) for (let j = 1; j < river.points.length; j++) {
    const hit = segX(l.pts[k - 1], l.pts[k], river.points[j - 1], river.points[j]);
    if (!hit || inWall(hit) || wallGap(hit[0], hit[1]) < glacis + 3 || !onSheet(hit)) continue;
    if ([...inp.bridged, ...bridges.map((b): Pt => [b.x, b.y])].some((q) => Math.hypot(q[0] - hit[0], q[1] - hit[1]) < 26)) continue;
    bridges.push({ x: Math.round(hit[0] * 10) / 10, y: Math.round(hit[1] * 10) / 10, angle: Math.round((Math.atan2(l.pts[k][1] - l.pts[k - 1][1], l.pts[k][0] - l.pts[k - 1][0]) * 1800) / Math.PI) / 10, scale: Math.round(clamp((river.width + 9) / 24, 0.9, 1.7) * 100) / 100 });
  }
  if (level === "none") return result();

  const many = level === "many", some = level === "some";
  const reachK = many ? 1.9 : some ? 1.35 : 1, base = suburbReach(kind, inp.population);
  const farthest = ({ city: 300, town: 240, port: 240, castle: 170, village: 150, hamlet: 110 }[kind]) * (many ? 1.55 : some ? 1.15 : 1);
  const discs: Disc[] = [];
  const stream = (l: Line, salt: number) => rng(Math.floor(hash2(l.salt, salt, seed + 41) * 2147483000) + 1);
  const hitsDiscs = (q: Pt[], owner: number) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of q) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (const d of discs) {
      if (d.o === owner || d.x + d.r < x0 || d.x - d.r > x1 || d.y + d.r < y0 || d.y - d.r > y1) continue;
      if (discHits(d.x, d.y, d.r, q)) return true;
    }
    return false;
  };
  /** Points over a quad (a rectangle of `rectAt`: its first side is the quad's width, its second its length), `step` apart or so, so that nothing narrow (a road, a river) slips between them. */
  const lattice = (q: Pt[], step: number): Pt[] => {
    const na = Math.max(1, Math.ceil(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) / step)), nb = Math.max(1, Math.ceil(Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) / step)), pts: Pt[] = [];
    for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) {
      const a = i / na, b = j / nb;
      pts.push([q[0][0] + (q[1][0] - q[0][0]) * a + (q[3][0] - q[0][0]) * b, q[0][1] + (q[1][1] - q[0][1]) * a + (q[3][1] - q[0][1]) * b]);
    }
    return pts;
  };
  /** Whether a plot of open ground may be taken: clear, off the roads (by `gap`), and clear of what is already laid. */
  const blockBoxes: number[][] = [];
  const boxOf = (q: Pt[]) => [Math.min(q[0][0], q[1][0], q[2][0], q[3][0]), Math.min(q[0][1], q[1][1], q[2][1], q[3][1]), Math.max(q[0][0], q[1][0], q[2][0], q[3][0]), Math.max(q[0][1], q[1][1], q[2][1], q[3][1])];
  function addBlock(q: Pt[]) { blocks.push(q); blockBoxes.push(boxOf(q)); }
  const fits = (q: Pt[], owner: number, gap: number, step = 9) => {
    for (const p of q) if (!clear(p) || roadGap(p[0], p[1]) < gap) return false;
    if (hitsDiscs(q, owner)) return false;
    const [x0, y0, x1, y1] = boxOf(q);
    for (let k = 0; k < blocks.length; k++) { const bb = blockBoxes[k]; if (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1) continue; if (overlap(q, blocks[k])) return false; }
    if (roadGap.near(q, Math.min(gap - 1, 13))) return false;
    for (const p of lattice(q, step)) if (!clear(p)) return false;
    return true;
  };

  // --- houses along each road, a garden behind each
  const reaches: number[] = [], counts: number[] = [];
  lines.forEach((l, li) => {
    const reach = Math.min(l.len - 4, base * reachK * (0.75 + 0.45 * hash2(l.salt, 5, seed + 3)));
    reaches.push(reach);
    let built = 0;
    for (const side of [1, -1]) {
      const r = stream(l, 10 + side), owner = li * 2 + (side > 0 ? 0 : 1);
      let s = 1;
      for (let guard = 0; s < reach && guard < 150; guard++) {
        const fr = s / reach, hovel = r() < 0.2 + 0.5 * fr;
        if (r() > 0.97 - 0.64 * Math.pow(fr, 1.2)) { s += 2.5 + r() * 7 * (0.5 + fr); continue; }
        const w = hovel ? 3.4 + r() * 1.4 : 4.6 + r() * 2.0, d = hovel ? 3 + r() * 1.0 : 4 + r() * 1.6, { p, t } = frame(l, s + w / 2);
        const turn = (r() - 0.5) * (hovel ? 0.34 : 0.16), u = rotate(t, turn), n: Pt = [-u[1] * side, u[0] * side];
        const off = ROAD + 1.6 + r() * 1.4 + d / 2, c: Pt = [p[0] + n[0] * off, p[1] + n[1] * off];
        const q = rectAt(c, u, n, -w / 2, w / 2, -d / 2, d / 2);
        const roll = r(), tone = hovel ? (roll < 0.5 ? 4 : roll < 0.78 ? 2 : 3) : roll < 0.42 ? 2 : roll < 0.7 ? 4 : roll < 0.86 ? 3 : roll < 0.96 ? 0 : 1;
        const place = q.every((v) => clear(v) && roadGap(v[0], v[1]) >= 5.2) && !hitsDiscs(q, owner);
        if (!place) { s += w; continue; }
        out.houses.push(roofOf(q.map(r1), tone, u));
        discs.push({ x: c[0], y: c[1], r: Math.max(w, d) * 0.5 * 0.9, o: owner });
        built++;
        // the garden behind the house: a plot of its width, hedged on three sides, now and then with a tree
        if (r() < 0.8) {
          const pd = 5.5 + r() * 4, cp: Pt = [c[0] + n[0] * (d / 2 + 0.7 + pd / 2), c[1] + n[1] * (d / 2 + 0.7 + pd / 2)];
          const g = rectAt(cp, u, n, -(w / 2 + 0.5), w / 2 + 0.5, -pd / 2, pd / 2);
          if (g.every((v) => clear(v) && roadGap(v[0], v[1]) >= 5) && !hitsDiscs(g, owner)) {
            out.gardens.push(g.map(r1));
            discs.push({ x: cp[0], y: cp[1], r: Math.max(pd, w) * 0.45, o: owner });
            if (r() < 0.6) out.hedges.push([g[0], g[3], g[2], g[1]].map(r1));
            if (r() < 0.38) {
              const tp: Pt = [cp[0] + n[0] * (pd / 2 + 2 + r() * 3) + u[0] * (r() - 0.5) * w, cp[1] + n[1] * (pd / 2 + 2 + r() * 3) + u[1] * (r() - 0.5) * w];
              if (clear(tp) && roadGap(tp[0], tp[1]) >= 6 && !discs.some((dd) => dd.o !== owner && Math.hypot(dd.x - tp[0], dd.y - tp[1]) < dd.r + 1.5)) trees.push({ x: tp[0], y: tp[1], icon: r() < 0.6 ? "g-tree2" : "g-tree", scale: 1 + r() * 0.5 });
            }
          }
        }
        s += w + 0.3 + r() * (fr < 0.4 ? 0.8 : 2.2);
      }
    }
    counts.push(built);
    // the stretch of road the houses stand along, for the people who walk it
    const stretch: Pt[] = [];
    for (let at = Math.min(glacis, l.len); at <= Math.min(l.len, reach + 30); at += 6) stretch.push(r1(pointAt(l, at)));
    if (stretch.length > 3 && built > 1) out.roads.push(stretch);
  });

  // --- orchards: a hedged plot of trees behind the houses, or just beyond the last of them
  const wanted = (kind === "city" ? 3 : kind === "castle" ? 1 : 2) + (many ? 1 : 0);
  const orderedLines = lines.map((l, li) => ({ l, li })).sort((a, b) => counts[b.li] - counts[a.li]);
  for (let k = 0, made = 0; lines.length && k < wanted * 6 && made < wanted; k++) {
    const { l, li } = orderedLines[k % orderedLines.length], r = stream(l, 30 + k), side = r() < 0.5 ? 1 : -1;
    const s = clamp(reaches[li] * (0.15 + 0.95 * r()), 6, l.len - 30), behind = s < reaches[li] * 0.9, off = behind ? 25 + r() * 2 : ROAD + 5;
    const w = 20 + r() * 12, depth = 15 + r() * 7, { p, t } = frame(l, s), v: Pt = [-t[1] * side, t[0] * side];
    const c: Pt = [p[0] + v[0] * (off + depth / 2), p[1] + v[1] * (off + depth / 2)], q = rectAt(c, t, v, -w / 2, w / 2, -depth / 2, depth / 2);
    if (!fits(q, -1, off - 3.5)) continue;
    const plot = q.map(r1), pts: Pt[] = [];
    for (let a = -w / 2 + 2.6, row = 0; a < w / 2 - 1.5; a += 4.6, row++) for (let b = -depth / 2 + 2.6; b < depth / 2 - 1.5; b += 4.6) {
      const x = a + (r() - 0.5) * 1.1, y = b + (r() - 0.5) * 1.1;
      pts.push(r1([c[0] + t[0] * x + v[0] * y, c[1] + t[1] * x + v[1] * y]));
    }
    out.orchards.push({ plot, trees: pts });
    out.hedges.push([...plot, plot[0]]);
    addBlock(q);
    made++;
  }

  // --- a mill: a watermill on a river bank outside the walls near a road, else a windmill on the highest ground near one
  if (hasMill(kind) && lines.length) {
    const r = rng(Math.floor(hash2(idNum(lines[0].key), 77, seed + 5) * 2147483000) + 1);
    type Site = { p: Pt; bank: Pt; angle: number; width: number; score: number; u: Pt; side: number };
    const sites: Site[] = [];
    for (const river of inp.rivers) {
      for (let j = 1; j < river.points.length; j++) {
        const a = river.points[j - 1], b = river.points[j], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
        for (let at = 4; at < len - 4; at += 16) {
          const p: Pt = [a[0] + ux * at, a[1] + uy * at];
          // a mill is near the city and its roads: not at the far end of a river
          if (!lines.some((l) => Math.abs(l.pts[0][0] - p[0]) < 230 && Math.abs(l.pts[0][1] - p[1]) < 230 && Math.hypot(l.pts[0][0] - p[0], l.pts[0][1] - p[1]) < 230)) continue;
          for (const side of [1, -1]) {
            const off = river.width / 2 + 5.5, bank: Pt = [p[0] - uy * off * side, p[1] + ux * off * side];
            let near = 99;
            for (const l of lines) for (let k = 1; k < l.pts.length && near > 12; k++) if (Math.abs(l.pts[k][0] - bank[0]) < 90 && Math.abs(l.pts[k][1] - bank[1]) < 90) near = Math.min(near, segDist(bank[0], bank[1], ...l.pts[k - 1], ...l.pts[k]));
            if (near < 12 || near > 80) continue;
            sites.push({ p, bank, angle: Math.atan2(uy, ux), width: river.width, score: near + r() * 30, u: [ux, uy], side });
          }
        }
      }
    }
    sites.sort((x, y) => x.score - y.score);
    const water = sites.slice(0, 8).find((site) => fits(rectAt(site.bank, site.u, [-site.u[1] * site.side, site.u[0] * site.side], -4.2, 4.2, -3, 3), -1, 10)) ?? null;
      if (water) {
      const { p, bank, angle, width } = water, u: Pt = [Math.cos(angle), Math.sin(angle)], side = (bank[0] - p[0]) * -u[1] + (bank[1] - p[1]) * u[0] > 0 ? 1 : -1, n: Pt = [-u[1] * side, u[0] * side];
      const body = roofOf(rectAt(bank, u, n, -4.2, 4.2, -3, 3).map(r1), 4, u);
      const wheel = rectAt([bank[0] - n[0] * (3 + 0.2), bank[1] - n[1] * (3 + 0.2)], u, n, -3, 3, -1.9, 1.1).map(r1);
      void width;
      out.mill = { kind: "water", x: Math.round(bank[0] * 10) / 10, y: Math.round(bank[1] * 10) / 10, angle: Math.round((angle * 180) / Math.PI), body, wheel };
      addBlock(rectAt(bank, u, n, -6, 6, -6, 6));
    } else {
      let best: { p: Pt; score: number } | null = null;
      for (let k = 0; k < 120; k++) {
        const li = k % lines.length, l = lines[li], side = r() < 0.5 ? 1 : -1, wide = k >= 40, s = clamp(reaches[li] * (wide ? 0.3 + r() * 1.9 : 0.7 + r() * 1.2) + 14, 8, l.len - 24), { p, t } = frame(l, s);
        const off = 14 + r() * (wide ? 56 : 28), c: Pt = [p[0] - t[1] * side * off, p[1] + t[0] * side * off], q = rectAt(c, [1, 0], [0, 1], -8, 8, -8, 8);
        if (!fits(q, -1, 10)) continue;
        const score = inp.rise(c) + r() * 0.05;
        if (!best || score > best.score) best = { p: c, score };
        if (k >= 40 && best) break;
      }
      if (best) {
        out.mill = { kind: "wind", x: Math.round(best.p[0] * 10) / 10, y: Math.round(best.p[1] * 10) / 10, angle: Math.round(r() * 90) };
        addBlock(rectAt(best.p, [1, 0], [0, 1], -8, 8, -8, 8));
      }
    }
  }

  // --- the fields: strips at right angles to each road in groups, then larger patches further out
  const fieldP = many ? 1 : some ? 0.95 : 0.85;
  lines.forEach((l, li) => {
    for (const side of [1, -1]) {
      const r = stream(l, 50 + side);
      let s = 3;
      for (let guard = 0; s < l.len - 6 && guard < 90; guard++) {
        // how far out: measured along the road, which leaves the wall nearly straight
        const probe = frame(l, s), tt = s / farthest;
        if (tt > 1) break;
        const fade = tt < 0.7 ? 1 : (1 - tt) / 0.3;
        if (r() > fieldP * fade) { s += 8 + r() * 10; continue; }
        const { t } = probe, v: Pt = [-t[1] * side, t[0] * side], turn = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
        if (tt < 0.5) {
          const n = 4 + Math.floor(r() * 7), sw = 3.1 + r() * 1.5 + tt * 1.2, wg = n * sw, L0 = 30 + tt * 70 + r() * 20;
          const centre = frame(l, s + wg / 2);
          let done = false;
          const A = [0, 1, 3][Math.floor(r() * 3)], B0 = [3, 0, 1][Math.floor(r() * 3)], B = B0 === A ? 2 : B0, cv: Pt = [-centre.t[1] * side, centre.t[0] * side], angle = Math.round((Math.atan2(cv[1], cv[0]) * 180) / Math.PI);
          /** The strips of one group, side by side from `o0` out to `o0 + L`, and the hedgerow round it: the far end and both sides, and the near end too when it stands back from the road. */
          const lay = (o0: number, L: number, gap: number, t0: number) => {
            const q = rectAt(centre.p, centre.t, cv, -wg / 2, wg / 2, o0, o0 + L);
            if (!fits(q, -1, gap)) return null;
            for (let i = 0; i < n; i++) {
              const x0 = -wg / 2 + i * sw, jit = (r() - 0.5) * 2.4, tone = r() < 0.18 ? 2 : (i + t0) % 2 ? B : A;
              fields.push({ points: rectAt(centre.p, centre.t, cv, x0 + 0.15, x0 + sw - 0.15, o0, o0 + L + jit).map(r1), tone, angle });
            }
            out.hedges.push((o0 > ROAD + 8 ? [q[0], q[1], q[2], q[3], q[0]] : [q[0], q[3], q[2], q[1]]).map(r1));
            addBlock(q);
            return q;
          };
          for (const [o0, lk] of [[ROAD + 5.5 + r() * 2, 1], [ROAD + 5.5, 0.7], [27, 1], [27, 0.7], [27, 0.5]] as [number, number][]) {
            const L = L0 * lk, q = lay(o0, L, o0 - 2.2, 0);
            if (!q) continue;
            if (n >= 6 && out.farms.length < 3 && r() < 0.5) { const c = mid(q); out.farms.push({ x: c[0], y: c[1], rx: Math.min(wg / 2 - 1, 8), ry: Math.min(L / 2 - 2, 10) }); }
            // further out the land is farmed too: a second group behind the first
            if (r() < (many ? 0.8 : some ? 0.35 : 0)) lay(o0 + L + 2.4, L * 0.8, o0 + L - 2, 1);
            s += wg + 1.8;
            done = true;
            break;
          }
          if (!done) s += 7 + r() * 5;
        } else {
          const wp = 14 + r() * 14 + tt * 10, L = 24 + r() * 22 + tt * 28, o0 = ROAD + 6 + r() * 9, centre = frame(l, s + wp / 2);
          const cv: Pt = [-centre.t[1] * side, centre.t[0] * side], jit = 1.5 + tt * 2.5;
          let q = rectAt(centre.p, centre.t, cv, -wp / 2, wp / 2, o0, o0 + L);
          const rough = q.map((p): Pt => [p[0] + (r() - 0.5) * 2 * jit, p[1] + (r() - 0.5) * 2 * jit]);
          if (convex(rough)) q = rough;
          if (!fits(q, -1, o0 - 2.4)) { s += 6 + r() * 6; continue; }
          const pick = r(), tone = pick < 0.3 ? 0 : pick < 0.55 ? 3 : pick < 0.8 ? 2 : 1;
          fields.push({ points: q.map(r1), tone, angle: Math.round(turn + (r() < 0.5 ? 0 : 90) + (r() - 0.5) * 40), far: true });
          out.hedges.push([...q, q[0]].map(r1));
          addBlock(q);
          s += wp + 2 + r() * 3;
        }
      }
    }
  });

  // --- the land round the walls, tiled: a jittered grid of cells that share their edges, each striped (or meadow, copse, orchard), fraying out at the rim
  {
    const R = ({ city: 300, town: 230, port: 230, castle: 120, village: 100, hamlet: 70 }[kind]) * (many ? 1.3 : some ? 1.12 : 1);
    const S = kind === "city" ? 44 : kind === "town" || kind === "port" ? 38 : 30;
    const nearWall = (p: Pt): { d: number; v: Pt } => {
      let d = Infinity, bx = 0, by = 0;
      for (let i = 0; i < hull.length; i++) {
        const a = hull[i], b = hull[(i + 1) % hull.length], dx = b[0] - a[0], dy = b[1] - a[1], f = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const x = a[0] + dx * f, y = a[1] + dy * f, dd = Math.hypot(p[0] - x, p[1] - y);
        if (dd < d) { d = dd; bx = x; by = y; }
      }
      return { d, v: [(p[0] - bx) / (d || 1), (p[1] - by) / (d || 1)] };
    };
    const roadDirAt = (p: Pt): Pt | null => {
      let best = 70, dir: Pt | null = null;
      for (const l of lines) for (let k = 1; k < l.pts.length; k += 2) {
        const d = segDist(p[0], p[1], ...l.pts[k - 1], ...l.pts[k]);
        if (d < best) { best = d; const m = Math.hypot(l.pts[k][0] - l.pts[k - 1][0], l.pts[k][1] - l.pts[k - 1][1]) || 1; dir = [(l.pts[k][0] - l.pts[k - 1][0]) / m, (l.pts[k][1] - l.pts[k - 1][1]) / m]; }
      }
      return dir;
    };
    const clip = (poly: Pt[], nx: number, ny: number, c: number, sign: number): Pt[] => {
      const res: Pt[] = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length], da = sign * (nx * a[0] + ny * a[1] - c), db = sign * (nx * b[0] + ny * b[1] - c);
        if (da >= 0) res.push(a);
        if (da >= 0 !== db >= 0) { const f = da / (da - db); res.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
      }
      return res;
    };
    const ox = hash2(1, 2, seed + 9) * S, oy = hash2(3, 4, seed + 9) * S, I = Math.ceil(SW / S) + 2, J = Math.ceil(SH / S) + 2, W1 = J + 1;
    const V: Pt[] = [], state = new Uint8Array((I + 1) * W1);
    for (let i = 0; i <= I; i++) for (let j = 0; j <= J; j++) V.push([i * S - ox + (hash2(i, j, seed + 123) - 0.5) * 0.5 * S, j * S - oy + (hash2(i, j, seed + 124) - 0.5) * 0.5 * S]);
    const vertexOk = (p: Pt) => clear(p) && roadGap(p[0], p[1]) >= 4.5;
    const okAt = (k: number) => (state[k] ||= vertexOk(V[k]) ? 1 : 2) === 1;
    const n0 = blocks.length, edges = new Set<number>();
    const edge = (a: number, b: number) => {
      const key = Math.min(a, b) * 100003 + Math.max(a, b);
      if (edges.has(key)) return;
      edges.add(key);
      out.hedges.push([r1(V[a]), r1(V[b])]);
    };
    /** Lays one cell if it fits: "ok" if laid, "edge" if the wall's glacis or water stopped it (it may be cut smaller), "no" if something stands there. */
    const place = (q0: Pt[], ids: number[] | null, salt: number): "ok" | "edge" | "no" => {
      const c: Pt = [(q0[0][0] + q0[1][0] + q0[2][0] + q0[3][0]) / 4, (q0[0][1] + q0[1][1] + q0[2][1] + q0[3][1]) / 4];
      if (c[0] < hx0 - R || c[0] > hx1 + R || c[1] < hy0 - R || c[1] > hy1 + R || c[0] < 0 || c[0] > SW || c[1] < 0 || c[1] > SH || !outside(c)) return "no";
      const { d, v } = nearWall(c), tt = d / R;
      if (tt > 1) return "no";
      const rr = rng(Math.floor(hash2(salt, 7, seed + 300) * 2147483000) + 1), roll = rr();
      // the rim frays: further out, more cells are left to open land
      if (rr() < clamp((tt - 0.6) / 0.4, 0, 1) * 0.85) return "no";
      let q = q0;
      const bad: number[] = [];
      for (let k = 0; k < 4; k++) if (!(ids ? okAt(ids[k]) : vertexOk(q0[k]))) bad.push(k);
      if (bad.length > 2) return "edge";
      const moved = bad.length > 0 || !ids;
      if (bad.length) {
        q = q0.slice();
        for (const at of bad) {
          let ok = false;
          for (const t of [0.25, 0.45, 0.65, 0.85]) { const p: Pt = [q0[at][0] + (c[0] - q0[at][0]) * t, q0[at][1] + (c[1] - q0[at][1]) * t]; if (vertexOk(p)) { q[at] = p; ok = true; break; } }
          if (!ok) return "edge";
        }
        if (!convex(q)) return "edge";
      }
      if (hitsDiscs(q, -1) || roadGap.near(q, 3.5)) return "no";
      const [x0, y0, x1, y1] = boxOf(q);
      for (let k = 0; k < n0; k++) { const bb = blockBoxes[k]; if (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1) continue; if (overlap(q, blocks[k])) return "no"; }
      if (!clear(c)) return "edge";
      for (let k = 0; k < 4; k++) if (!clear([(q[k][0] + q[(k + 1) % 4][0]) / 2, (q[k][1] + q[(k + 1) % 4][1]) / 2])) return "edge";
      const fade = tt < 0.55 ? 0 : tt < 0.8 ? 1 : 2, pts = q.map(r1);
      if (moved) out.hedges.push([...pts, pts[0]]); else for (let k = 0; k < 4; k++) edge(ids![k], ids![(k + 1) % 4]);
      addBlock(q);
      const at = (a: number, b: number): Pt => [q[0][0] + (q[1][0] - q[0][0]) * a + (q[3][0] - q[0][0]) * b + (q[2][0] - q[1][0] - q[3][0] + q[0][0]) * a * b, q[0][1] + (q[1][1] - q[0][1]) * a + (q[3][1] - q[0][1]) * b + (q[2][1] - q[1][1] - q[3][1] + q[0][1]) * a * b];
      if (roll < 0.15) { fields.push({ points: pts, tone: 3, angle: 0, far: true, fade, meadow: true }); return "ok"; }
      if (roll < 0.23) {
        fields.push({ points: pts, tone: 3, angle: 0, far: true, fade, meadow: true });
        for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const t = at(0.14 + a * 0.24 + (rr() - 0.5) * 0.12, 0.14 + b * 0.24 + (rr() - 0.5) * 0.12); out.copses.push(r1(t)); }
        return "ok";
      }
      if (roll < 0.27 && tt < 0.55) {
        const trees: Pt[] = [];
        for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) trees.push(r1(at(0.12 + a * 0.19 + (rr() - 0.5) * 0.05, 0.12 + b * 0.19 + (rr() - 0.5) * 0.05)));
        out.orchards.push({ plot: pts, trees });
        return "ok";
      }
      // strips: across the nearest road, or out from the wall, turned a little each cell
      const rd = roadDirAt(c), base = rd ? Math.atan2(rd[0], -rd[1]) : Math.atan2(v[1], v[0]), th = base + (rr() - 0.5) * 1.22, deg = Math.round((th * 180) / Math.PI);
      const nx = -Math.sin(th), ny = Math.cos(th);
      let lo = Infinity, hi = -Infinity;
      for (const [x, y] of q) { const pr = nx * x + ny * y; if (pr < lo) lo = pr; if (pr > hi) hi = pr; }
      const N = clamp(Math.round((hi - lo) / 4.4), 3, 8), w = (hi - lo) / N, pick = rr(), A = pick < 0.34 ? 0 : pick < 0.67 ? 1 : 3, Bt = rr() < 0.22 ? 2 : A === 1 ? 0 : A === 0 ? 3 : 1;
      fields.push({ points: pts, tone: A, angle: deg, fade });
      for (let k = 1; k < N; k += 2) {
        const strip = clip(clip(q, nx, ny, lo + k * w, 1), nx, ny, lo + (k + 1) * w, -1);
        if (strip.length >= 3) fields.push({ points: strip.map(r1), tone: Bt, angle: deg, fade, meadow: true });
      }
      return "ok";
    };
    for (let i = 0; i < I; i++) for (let j = 0; j < J; j++) {
      const ids = [i * W1 + j, (i + 1) * W1 + j, (i + 1) * W1 + j + 1, i * W1 + j + 1], q: Pt[] = ids.map((k) => V[k]);
      if (place(q, ids, i * 1000 + j) !== "edge") continue;
      // a cell cut by the glacis or the water: its four quarters, each laid if it fits
      const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m: Pt[] = [mid(q[0], q[1]), mid(q[1], q[2]), mid(q[2], q[3]), mid(q[3], q[0])], ce = mid(m[0], m[2]);
      const quarters = [[q[0], m[0], ce, m[3]], [m[0], q[1], m[1], ce], [ce, m[1], q[2], m[2]], [m[3], ce, m[2], q[3]]];
      quarters.forEach((sq, k) => place(sq, null, (i * 1000 + j) * 4 + k + 500000));
    }
  }
  return result();
}
