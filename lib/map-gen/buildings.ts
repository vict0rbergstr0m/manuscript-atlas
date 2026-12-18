import { polygonArea } from "d3-polygon";
import { hash2 } from "./noise";
import { f1, type Pt } from "./geometry";

/**
 * The buildings of a city block. A block is a convex polygon of ground between streets; its buildings are cut from it the way a street of a real
 * town was built: a ring of houses along the edge, each fronting the street and sharing party walls with its neighbours, round a yard behind.
 * A block too small for a yard holds one building, or two or three side by side. Everything is seeded by the block's key, so a city is the same
 * city on every load. Pure: nothing here knows how a building is drawn.
 */

/** A roof's outline, its ridge (a chord of the outline along its long axis, which the roof's two slopes are split by) and a tone (the kind of roof, an index the style reads). */
export type House = { points: Pt[]; ridge: [Pt, Pt]; tone: number };
export type BlockBuildings = { buildings: House[]; /** The yard behind the ring, to be drawn as a garden. */ courtyard?: Pt[] };

/** The kinds of roof a quarter's houses can have: an index into lib/map-style/roofs.ts. */
export const ROOF_TONES = 4;

/** Blocks stand back from the street by this much on every side. */
const STREET_MARGIN = 0.5;
/** How deep a house is, front to back (city px). */
const DEPTH = [3, 4.6] as const;
/** How wide a house is across the street front, and the least a front may be. */
const FRONT = [4.2, 8.4] as const;
/** The gap between two neighbours' walls. */
const GAP = 0.2;
/** A block with less room than this (the radius of the biggest circle in it) is built with whole buildings, not a ring. */
const RING_RADIUS = 4;

const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const len = (a: Pt) => Math.sqrt(a[0] * a[0] + a[1] * a[1]);
const centroid = (poly: Pt[]): Pt => {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
};
const perimeter = (poly: Pt[]) => poly.reduce((sum, p, i) => sum + len(sub(poly[(i + 1) % poly.length], p)), 0);

/** Whether the polygon never turns the wrong way (a block that is not convex is left for a garden). */
export function isConvex(poly: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** The convex polygon with every side moved in by `d` and the corners found again; null where it no longer exists (a side is gone, or the shape has turned over). */
export function inset(poly: Pt[], d: number): Pt[] | null {
  const n = poly.length, c = centroid(poly), lines: { p: Pt; u: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], l = len(sub(b, a));
    if (l < 1e-6) return null;
    let nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
    if (dot([nx, ny], sub(c, a)) < 0) { nx = -nx; ny = -ny; }
    lines.push({ p: [a[0] + nx * d, a[1] + ny * d], u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] });
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const A = lines[(i + n - 1) % n], B = lines[i], den = A.u[0] * B.u[1] - A.u[1] * B.u[0];
    if (Math.abs(den) < 1e-6) return null;
    const t = ((B.p[0] - A.p[0]) * B.u[1] - (B.p[1] - A.p[1]) * B.u[0]) / den;
    out.push([A.p[0] + A.u[0] * t, A.p[1] + A.u[1] * t]);
  }
  // Each new side must still run the way the old one did, or the offset has passed its own middle.
  for (let i = 0; i < n; i++) {
    const a = out[i], b = out[(i + 1) % n];
    if (dot(sub(b, a), lines[i].u) <= 1e-6) return null;
  }
  return out;
}

/** The chord of a convex polygon through `through` in direction `u`. */
function chord(poly: Pt[], through: Pt, u: Pt): [Pt, Pt] {
  let lo = Infinity, hi = -Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], e = sub(b, a);
    const den = u[0] * e[1] - u[1] * e[0];
    if (Math.abs(den) < 1e-9) continue;
    // through + u t = a + e s
    const s = ((a[0] - through[0]) * u[1] - (a[1] - through[1]) * u[0]) / den;
    const t = ((a[0] - through[0]) * e[1] - (a[1] - through[1]) * e[0]) / den;
    if (s < -1e-9 || s > 1 + 1e-9) continue;
    lo = Math.min(lo, t); hi = Math.max(hi, t);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [through, through];
  return [[through[0] + u[0] * lo, through[1] + u[1] * lo], [through[0] + u[0] * hi, through[1] + u[1] * hi]];
}

/**
 * A roof for a convex polygon: its ridge runs along the long axis (for a quad, the longer of the lines between the middles of opposite sides; otherwise
 * along the longest side). `along` is a direction to run it in instead (a house's ridge parallel to its street), and `shift` moves it that far to one side.
 */
export function roofOf(points: Pt[], tone: number, along?: Pt, shift = 0): House {
  let c = centroid(points);
  let u: Pt;
  if (along) {
    const l = len(along) || 1;
    u = [along[0] / l, along[1] / l];
    c = [c[0] - u[1] * shift, c[1] + u[0] * shift];
  } else if (points.length === 4) {
    const [a, b, d, e] = points;
    const m1 = sub(lerp(d, e, 0.5), lerp(a, b, 0.5)), m2 = sub(lerp(b, d, 0.5), lerp(e, a, 0.5));
    const m = len(m1) >= len(m2) ? m1 : m2;
    u = [m[0] / (len(m) || 1), m[1] / (len(m) || 1)];
  } else {
    let best = 0, bi = 0;
    points.forEach((p, i) => { const l = len(sub(points[(i + 1) % points.length], p)); if (l > best) { best = l; bi = i; } });
    const e = sub(points[(bi + 1) % points.length], points[bi]);
    u = [e[0] / (best || 1), e[1] / (best || 1)];
  }
  const [r0, r1] = chord(points, c, u);
  return { points: points.map(([x, y]): Pt => [f1(x), f1(y)]), ridge: [[f1(r0[0]), f1(r0[1])], [f1(r1[0]), f1(r1[1])]], tone };
}

/** The part of a convex polygon on one side of a line (a point `p` and a direction `u`): `keep` is the sign of the side. */
function cut(poly: Pt[], p: Pt, u: Pt, keep: 1 | -1): Pt[] {
  const side = (q: Pt) => keep * (u[0] * (q[1] - p[1]) - u[1] * (q[0] - p[0]));
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) out.push(lerp(a, b, sa / (sa - sb)));
  }
  return out;
}

/** A whole block that is too small for a ring, as one building or a few side by side along its long way. */
export function whole(poly: Pt[], key: number, seed: number, tone: (p: Pt) => number): House[] {
  const c = centroid(poly);
  let best = 0, bi = 0;
  poly.forEach((p, i) => { const l = len(sub(poly[(i + 1) % poly.length], p)); if (l > best) { best = l; bi = i; } });
  const e = sub(poly[(bi + 1) % poly.length], poly[bi]), long: Pt = [e[0] / best, e[1] / best], across: Pt = [-long[1], long[0]];
  const along = poly.map((p) => dot(sub(p, c), long)), lo = Math.min(...along), hi = Math.max(...along);
  const count = Math.max(1, Math.min(4, Math.round((hi - lo) / 6.2)));
  const cuts = [lo];
  for (let k = 1; k < count; k++) cuts.push(lo + ((hi - lo) * (k + (hash2(key, 5 + k, seed) - 0.5) * 0.3)) / count);
  cuts.push(hi);
  const out: House[] = [];
  for (let k = 0; k < count; k++) {
    let piece = poly;
    if (k > 0) piece = cut(piece, [c[0] + long[0] * cuts[k] + GAP * long[0] * 0.5, c[1] + long[1] * cuts[k] + GAP * long[1] * 0.5], across, -1 as const);
    if (k < count - 1) piece = cut(piece, [c[0] + long[0] * cuts[k + 1] - GAP * long[0] * 0.5, c[1] + long[1] * cuts[k + 1] - GAP * long[1] * 0.5], across, 1 as const);
    if (piece.length >= 3 && Math.abs(polygonArea(piece)) > 5) out.push(roofOf(piece, tone(centroid(piece))));
  }
  return out;
}

/** The signed area (positive when the corners run one way) of a ring. */
const signed = (poly: Pt[]) => poly.reduce((sum, p, i) => { const q = poly[(i + 1) % poly.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

/** A simple polygon cut into convex pieces: ear-clipped into triangles, then neighbours merged while the result stays convex (Hertel-Mehlhorn). */
export function convexPieces(poly: Pt[]): Pt[][] {
  const ring = signed(poly) < 0 ? [...poly].reverse() : [...poly];
  const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p: Pt, a: Pt, b: Pt, c: Pt) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  const idx = ring.map((_, i) => i), tris: number[][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 500) {
    let cut = false;
    for (let k = 0; k < idx.length && !cut; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      if (cross(ring[i0], ring[i1], ring[i2]) <= 1e-9) continue;
      if (idx.some((j) => j !== i0 && j !== i1 && j !== i2 && inTri(ring[j], ring[i0], ring[i1], ring[i2]))) continue;
      tris.push([i0, i1, i2]); idx.splice(k, 1); cut = true;
    }
    if (!cut) idx.splice(0, 1);
  }
  if (idx.length === 3) tris.push([...idx]);
  const pieces = tris;
  const convex = (ids: number[]) => ids.every((_, i) => cross(ring[ids[i]], ring[ids[(i + 1) % ids.length]], ring[ids[(i + 2) % ids.length]]) >= -1e-9);
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < pieces.length && !merged; a++) for (let b = a + 1; b < pieces.length && !merged; b++) {
      const A = pieces[a], B = pieces[b];
      for (let i = 0; i < A.length && !merged; i++) {
        const u = A[i], v = A[(i + 1) % A.length], j = B.findIndex((w, q) => w === v && B[(q + 1) % B.length] === u);
        if (j < 0) continue;
        // A from v round to u, then B from u's successor round to v's predecessor
        const fromV = [...A.slice(i + 1), ...A.slice(0, i + 1)], rest: number[] = [];
        for (let q = 2; q < B.length + 0; q++) rest.push(B[(j + q) % B.length]);
        const ids = [...fromV, ...rest];
        if (convex(ids)) { pieces[a] = ids; pieces.splice(b, 1); merged = true; }
      }
    }
  }
  return pieces.map((ids) => ids.map((i) => ring[i]));
}

/**
 * The buildings of one block. `key` seeds it (the block's number in its city), `tone` says what kind of roof the quarter round a point has (asked once, of the first building): the
 * ring's houses mostly follow it, a few break from it.
 */
export function buildBlock(outline: Pt[], key: number, seed: number, tone: (p: Pt) => number, sparse = false): BlockBuildings {
  // a block's outline may repeat its first point at the end
  const block = outline.length > 1 && outline[0][0] === outline[outline.length - 1][0] && outline[0][1] === outline[outline.length - 1][1] ? outline.slice(0, -1) : outline;
  if (block.length < 3) return { buildings: [] };
  if (!isConvex(block)) {
    // a block that is not convex is built piece by piece
    const out: BlockBuildings = { buildings: [] }, yards: Pt[][] = [];
    convexPieces(block).forEach((piece, i) => {
      if (Math.abs(signed(piece)) < 6) return;
      const made = buildConvex(piece, key * 31 + i + 1, seed, tone, sparse);
      out.buildings.push(...made.buildings);
      if (made.courtyard) yards.push(made.courtyard);
    });
    return yards.length ? { ...out, courtyard: yards[0] } : out;
  }
  return buildConvex(block, key, seed, tone, sparse);
}

function buildConvex(block: Pt[], key: number, seed: number, tone: (p: Pt) => number, sparse: boolean): BlockBuildings {
  const r = (side: number, k: number) => hash2(key, side * 13 + k, seed);
  let quarter = -1;
  const mix = (p: Pt, k: number) => {
    if (quarter < 0) quarter = tone(p);
    const h = r(k, 99);
    return h < 0.15 ? Math.floor(hash2(key, k + 55, seed + 5) * ROOF_TONES) : quarter;
  };
  // a corner too short to stand back from is not stood back from
  const margin = inset(block, STREET_MARGIN) ?? inset(block, 0.2) ?? block;
  // The radius of the largest circle the block holds is about twice its area over its perimeter.
  const radius = (2 * Math.abs(polygonArea(margin))) / perimeter(margin);
  const depth = DEPTH[0] + (DEPTH[1] - DEPTH[0]) * r(0, 1);
  const yard = radius >= RING_RADIUS ? inset(margin, Math.min(depth, radius * 0.6)) : null;
  if (!yard) return { buildings: whole(margin, key, seed, (p) => mix(p, 1)) };
  const buildings: House[] = [];
  const n = margin.length;
  for (let side = 0; side < n; side++) {
    const A = margin[side], B = margin[(side + 1) % n], C = yard[(side + 1) % n], D = yard[side];
    const L = len(sub(B, A));
    const count = Math.max(1, Math.round(L / ((FRONT[0] + FRONT[1]) / 2)));
    const weights = Array.from({ length: count }, (_, k) => 0.7 + 0.7 * r(side + 1, k + 3));
    const total = weights.reduce((a, b) => a + b, 0);
    let t = 0;
    for (let k = 0; k < count; k++) {
      const t0 = t, t1 = t + weights[k] / total;
      t = t1;
      // Now and then a plot is left empty, a yard gate or an alley, but never the whole side.
      if (count > 2 && k % 2 === 1 && r(side + 1, k + 40) < 0.1) continue;
      if (sparse && r(side + 1, k + 60) < 0.5) continue;
      const g = Math.min(GAP / L, (t1 - t0) * 0.2), a = t0 + (k === 0 ? 0 : g), b = t1 - (k === count - 1 ? 0 : g);
      const quad: Pt[] = [lerp(A, B, a), lerp(A, B, b), lerp(D, C, b), lerp(D, C, a)];
      if (Math.abs(polygonArea(quad)) < 4) continue;
      // a house fronting the street has its ridge along it, a little to one side of the middle; a corner house keeps its long axis
      const corner = count > 1 && (k === 0 || k === count - 1), depthHere = len(sub(lerp(A, B, (a + b) / 2), lerp(D, C, (a + b) / 2)));
      buildings.push(corner ? roofOf(quad, mix(centroid(quad), side * 17 + k)) : roofOf(quad, mix(centroid(quad), side * 17 + k), sub(B, A), (r(side + 1, k + 80) - 0.5) * 0.3 * depthHere));
    }
  }
  // A big yard holds a building of its own.
  const inner = (2 * Math.abs(polygonArea(yard))) / perimeter(yard) >= 5 ? inset(yard, 1) : null;
  if (inner && !sparse && r(7, 1) < 0.55) buildings.push(...whole(inner, key + 7919, seed, (p) => mix(p, 777)));
  return sparse ? { buildings } : { buildings, courtyard: yard.map(([x, y]): Pt => [f1(x), f1(y)]) };
}
