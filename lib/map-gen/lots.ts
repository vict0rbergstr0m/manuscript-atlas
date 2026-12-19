import { hash2 } from "./noise";
import { f1, type Pt } from "./geometry";
import { ROOF_TONES, convexPieces, isConvex, roofOf, whole, type House } from "./buildings";
import { insetPoly, polyHas, type Face } from "./streets";
import type { Glyph } from "./types";

/**
 * The houses of a town, laid along its streets. Each side of a block that faces a street is cut into narrow, deep plots standing side by side, and a
 * house fills the front of each, flush with the street and wall to wall with its neighbours; two streets meeting at a corner give one corner house.
 * What the houses leave inside a block is its yard, with trees and a shed or two. Seeded by each block's own key, so moving a district does not change
 * the streets far from it.
 */

export type LotsIn = {
  seed: number;
  /** The kind of roof the quarter round a point has. */
  tone: (p: Pt) => number;
  /** What the quarter round a point is like: 0 poor, 1 common, 2 rich, and whether it lies in ruins. */
  character?: (p: Pt) => { wealth: 0 | 1 | 2; ruined: boolean };
  /** Whether a house may stand on this ground (dry, clear of landmarks and squares). */
  free: (poly: Pt[]) => boolean;
  /** How built-up the town is, 0.3 to 0.98: the share of its blocks that are built. */
  density: number;
  /** The chance that a block on the edge of the ground is left as garden. */
  fade: number;
};
export type LotsOut = { buildings: House[]; courtyards: Pt[][]; gardens: Pt[][]; glyphs: Glyph[]; /** Grey stones and green weeds on the lots of ruined ground. */ rubble: { stones: Pt[]; weeds: Pt[] }; /** The hedge lines round the gardens and yards of rich quarters. */ hedges: Pt[][]; stats: { fronts: number[][] } };

/** The frontage of a plot by the rank of its street, and its depth. */
const FRONT = [[3.5, 5.2], [3.7, 5.6], [4, 6.2]] as const;
const DEPTH = [[9.5, 13.5], [7.8, 11.5], [7.2, 10.8]] as const;

/** The tones of a hovel's roof and of a roofless shell: indexes of `ROOFS` in lib/map-style/roofs.ts. */
const WOOD = 4, SHELL = 5;
const polyMid = (p: Pt[]): Pt => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const areaOf = (p: Pt[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; };

/** Whether two convex polygons share ground by more than `tol`. */
function overlap(a: Pt[], b: Pt[], tol = 0.45): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], nx = q[1] - p[1], ny = p[0] - q[0], l = Math.hypot(nx, ny) || 1;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of a) { const d = (v[0] * nx + v[1] * ny) / l; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const v of b) { const d = (v[0] * nx + v[1] * ny) / l; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 - b0 <= tol || b1 - a0 <= tol) return false;
    }
  }
  return true;
}

const box = (poly: Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };

/** How far the ray from `from` along `dir` goes before it leaves the polygon, and the kind of the side it meets. */
function ray(poly: Pt[], kinds: number[], from: Pt, dir: Pt): { t: number; kind: number } {
  let best = 60, kind = 4;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sx = b[0] - a[0], sy = b[1] - a[1], den = dir[0] * sy - dir[1] * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - from[0]) * sy - (a[1] - from[1]) * sx) / den, u = ((a[0] - from[0]) * dir[1] - (a[1] - from[1]) * dir[0]) / den;
    if (t > 0.2 && u >= 0 && u <= 1 && t < best) { best = t; kind = kinds[i]; }
  }
  return { t: best, kind };
}

type Run = { pts: Pt[]; kind: number; edges: number[] };

/** The sides of a block as runs: neighbouring sides of one kind that bend little between them. */
function runsOf(poly: Pt[], kinds: number[]): { runs: Run[]; turns: number[] } {
  const n = poly.length, unit: Pt[] = poly.map((p, i) => { const q = poly[(i + 1) % n], l = len(sub(q, p)) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; });
  const breaks = (i: number) => { const p = (i - 1 + n) % n; return kinds[p] !== kinds[i] || unit[p][0] * unit[i][0] + unit[p][1] * unit[i][1] < 0.84; };
  let start = -1;
  for (let i = 0; i < n; i++) if (breaks(i)) { start = i; break; }
  if (start < 0) start = 0;
  const runs: Run[] = [], turns: number[] = [];
  let cur: Run | null = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!cur || breaks(i)) { if (cur) runs.push(cur); cur = { pts: [poly[i]], kind: kinds[i], edges: [] }; }
    cur.pts.push(poly[(i + 1) % n]); cur.edges.push(i);
  }
  if (cur) runs.push(cur);
  for (let r = 0; r < runs.length; r++) {
    const prev = runs[(r + runs.length - 1) % runs.length], run = runs[r];
    const a = sub(prev.pts[prev.pts.length - 1], prev.pts[prev.pts.length - 2]), b = sub(run.pts[1], run.pts[0]);
    turns.push(a[0] * b[1] - a[1] * b[0]);
  }
  return { runs, turns };
}

const pointAt = (pts: Pt[], s: number): Pt => {
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const l = len(sub(pts[k], pts[k - 1]));
    if (acc + l >= s || k === pts.length - 1) return lerp(pts[k - 1], pts[k], l ? Math.max(0, Math.min(1, (s - acc) / l)) : 0);
    acc += l;
  }
  return pts[0];
};

export function buildLots(faces: Face[], inp: LotsIn): LotsOut {
  const S = inp.seed, buildings: House[] = [], courtyards: Pt[][] = [], gardens: Pt[][] = [], glyphs: Glyph[] = [], fronts: number[][] = [[], [], []];
  const rubble = { stones: [] as Pt[], weeds: [] as Pt[] }, hedges: Pt[][] = [];
  for (const face of faces) {
    const { poly, kinds, key } = face, r = (a: number, b: number) => hash2(key, a * 131 + b, S);
    const here = inp.character?.(polyMid(poly)) ?? { wealth: 1 as const, ruined: false }, rich = here.wealth === 2, poor = here.wealth === 0, ruin = here.ruined;
    // rich plots are wider and deeper and not all built; poor ones are narrow, shallow and crooked
    const wide = rich ? 1.75 : poor ? 0.68 : 1, deep = rich ? 1.3 : poor ? 0.85 : 1;
    const garden = r(1, 1) > 1 - (1 - inp.density) * 0.5 - (rich ? 0.14 : 0) - (ruin ? 0.16 : 0) || (face.outline && r(2, 2) < inp.fade);
    if (garden) gardens.push(poly);
    // grey stones and green weeds scattered on a lot of ruined ground
    let speck = 0;
    const speckle = (area: Pt[], stones: number, weeds: number) => {
      if (rubble.stones.length > 2400) return;
      const [x0, y0, x1, y1] = box(area);
      for (let t = 0, got = 0; t < (stones + weeds) * 4 && got < stones + weeds; t++) {
        const p: Pt = [x0 + (x1 - x0) * hash2(key, 600 + speck++, S), y0 + (y1 - y0) * hash2(key, 601 + speck++, S)];
        if (!polyHas(area, p[0], p[1])) continue;
        (got < stones ? rubble.stones : rubble.weeds).push([f1(p[0]), f1(p[1])]);
        got++;
      }
    };
    if (garden && ruin) speckle(poly, Math.min(14, Math.ceil(face.area / 60)), Math.min(7, Math.ceil(face.area / 120)));
    if (garden && rich) { const hedge = insetPoly(poly, poly.map(() => 1.3)); if (hedge && hedge.length > 2) hedges.push(hedge.map(([x, y]): Pt => [f1(x), f1(y)])); }
    let quarter = -1;
    const mix = (p: Pt, k: number) => {
      if (quarter < 0) quarter = inp.tone(p);
      // rich roofs are slate and clay, poor ones thatch and weathered wood, and half the houses of a ruin are roofless shells
      if (ruin && r(9, k) < 0.5) return SHELL;
      if (rich) return r(3, k) < 0.2 ? 1 - (quarter % 2) : quarter % 2;
      if (poor) return r(3, k) < 0.55 ? WOOD : r(3, k) < 0.85 ? 2 : 3;
      return r(3, k) < 0.15 ? Math.floor(r(4, k) * ROOF_TONES) : quarter;
    };
    const placed: Pt[][] = [], placedBox: number[][] = [];
    const place = (quad: Pt[]) => {
      const bx = box(quad);
      for (let i = 0; i < placed.length; i++) { const o = placedBox[i]; if (bx[0] > o[2] || o[0] > bx[2] || bx[1] > o[3] || o[1] > bx[3]) continue; if (overlap(quad, placed[i])) { return false; } }
      if (!inp.free(quad)) return false;
      placed.push(quad); placedBox.push(bx);
      return true;
    };
    // a poor house stands crooked: its corners wander a little
    const crook = (quad: Pt[], k: number): Pt[] => poor ? quad.map((p, i): Pt => [p[0] + (r(70 + i, k) - 0.5) * 1.1, p[1] + (r(75 + i, k) - 0.5) * 1.1]) : quad;
    const emit = (quad: Pt[], rank: number, ridge: Pt | undefined, shift: number, k: number) => {
      quad = crook(quad, k);
      if (ruin && r(11, k) < 0.14) { speckle(quad, 5, 2); return false; }
      if (!place(quad)) return false;
      const house = roofOf(quad, mix(quad.reduce((s, p): Pt => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]), k), ridge, shift);
      buildings.push(house);
      if (house.tone === SHELL) speckle(quad, 2, 1);
      return true;
    };
    // a small block holds one building, or two or three
    if (face.area < 500) {
      for (const piece of isConvex(poly) ? [poly] : convexPieces(poly)) {
        if (areaOf(piece) < 8) continue;
        for (const h of whole(piece, key, S, (p) => mix(p, 1))) { if (garden && r(5, 1) < 0.5) continue; if (rich && r(5, 2) < 0.4) continue; if (ruin && r(5, 3) < 0.25) { speckle(h.points, 4, 2); continue; } if (inp.free(h.points)) buildings.push(h); }
      }
      if (garden || rich) glyphs.push(...treesIn(poly, key, S, rich ? 60 : 110));
      continue;
    }
    const { runs, turns } = runsOf(poly, kinds), startOff = runs.map(() => 0), endOff = runs.map(() => 0);
    const nStart: (Pt | undefined)[] = runs.map(() => undefined), nEnd: (Pt | undefined)[] = runs.map(() => undefined);
    // a house on each corner where two streets meet at about a right angle
    runs.forEach((run, ri) => {
      const prevI = (ri + runs.length - 1) % runs.length, prev = runs[prevI];
      if (run.kind > 2 || prev.kind > 2 || turns[ri] <= 0) return;
      const V = run.pts[0], u1 = sub(prev.pts[prev.pts.length - 1], prev.pts[prev.pts.length - 2]), u2 = sub(run.pts[1], run.pts[0]);
      const l1 = len(u1) || 1, l2 = len(u2) || 1, dot = (u1[0] * u2[0] + u1[1] * u2[1]) / (l1 * l2);
      if (dot < -0.55 || dot > 0.55) return;
      const a = (FRONT[prev.kind][0] + FRONT[prev.kind][1]) / 2 * wide * (0.9 + 0.2 * r(6, ri)), b = (FRONT[run.kind][0] + FRONT[run.kind][1]) / 2 * wide * (0.9 + 0.2 * r(7, ri));
      if (len(sub(prev.pts[prev.pts.length - 1], prev.pts[0])) < a + 6 || len(sub(run.pts[run.pts.length - 1], run.pts[0])) < b + 6) return;
      const e1: Pt = [u1[0] / l1, u1[1] / l1], e2: Pt = [u2[0] / l2, u2[1] / l2];
      const quad: Pt[] = [V, [V[0] - e1[0] * a, V[1] - e1[1] * a], [V[0] - e1[0] * a + e2[0] * b, V[1] - e1[1] * a + e2[1] * b], [V[0] + e2[0] * b, V[1] + e2[1] * b]];
      if (!quad.slice(2).every((p) => polyHas(poly, p[0], p[1]))) return;
      if (garden && r(8, ri) < 0.55) return;
      if (emit(quad, run.kind, undefined, 0, 900 + ri)) { endOff[prevI] = a; startOff[ri] = b; nStart[ri] = [-e1[0], -e1[1]]; nEnd[prevI] = e2; }
    });
    const depthOfRun: number[] = runs.map(() => 0);
    runs.forEach((run, ri) => {
      if (run.kind > 2) return;
      const rank = run.kind, total = run.pts.reduce((s_, p, i) => (i ? s_ + len(sub(p, run.pts[i - 1])) : 0), 0);
      const s0 = startOff[ri], s1 = total - endOff[ri], span = s1 - s0, mean = (FRONT[rank][0] + FRONT[rank][1]) / 2 * wide;
      if (span < 5) return;
      const count = Math.max(1, Math.round(span / mean)), w = Array.from({ length: count }, (_, k) => 0.8 + 0.45 * r(10 + ri, k)), sum = w.reduce((a, b) => a + b, 0);
      // where each plot's side line falls, and the way it runs into the block: square to the street, except beside a corner house, whose side it shares
      const cuts: number[] = [s0];
      for (let k = 0; k < count; k++) cuts.push(cuts[k] + (span * w[k]) / sum);
      const normals = cuts.map((c, k): Pt => {
        if (k === 0 && nStart[ri]) return nStart[ri]!;
        if (k === count && nEnd[ri]) return nEnd[ri]!;
        const a = pointAt(run.pts, Math.max(0, c - 1.6)), b = pointAt(run.pts, Math.min(total, c + 1.6)), l = len(sub(b, a)) || 1;
        return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      });
      // in a rich quarter about two houses in five join into an L or a U round a courtyard: side wings the full depth, gable-on, and a shallower wing along the street
      const roles: number[] = new Array(count).fill(0), groups: { from: number; len: number }[] = [];
      if (rich && !garden) for (let k = 0; k < count;) {
        if (r(95 + ri, k) < 0.3 && k + 1 < count) { const len = r(96 + ri, k) < 0.5 && k + 2 < count ? 3 : 2; roles[k] = 1; roles[k + 1] = 2; if (len === 3) roles[k + 2] = 1; groups.push({ from: k, len }); k += len; } else k++;
      }
      const wings = new Map<number, { quad: Pt[]; depth: number }>();
      let depthSum = 0, depthN = 0;
      for (let k = 0; k < count; k++) {
        if (count > 2 && k > 0 && k < count - 1 && r(20 + ri, k) < (rich ? 0.25 : 0.035)) continue;
        if (garden && r(30 + ri, k) < 0.4) continue;
        const A = pointAt(run.pts, cuts[k]), B = pointAt(run.pts, cuts[k + 1]), chord = sub(B, A), width = len(chord);
        if (width < 3.2) continue;
        const u: Pt = [chord[0] / width, chord[1] / width], nA = normals[k], nB = normals[k + 1];
        const nm: Pt = [nA[0] + nB[0], nA[1] + nB[1]], nl = len(nm) || 1, nrm: Pt = [nm[0] / nl, nm[1] / nl], M: Pt = [(A[0] + B[0]) / 2 + nrm[0] * 0.05, (A[1] + B[1]) / 2 + nrm[1] * 0.05];
        const hit = ray(poly, kinds, M, nrm), base = (DEPTH[rank][0] + (DEPTH[rank][1] - DEPTH[rank][0]) * r(40 + ri, k)) * deep * (roles[k] === 2 ? 0.5 : roles[k] === 1 ? 1.1 : 1);
        let depth = Math.min(base, hit.t * (hit.kind <= 2 ? 0.47 : 0.88)), quad: Pt[] | null = null;
        // a plot that runs out of the block is made shallower until it fits
        for (let t = 0; t < 4 && depth >= 3.8; t++, depth *= 0.82) {
          const q: Pt[] = [A, B, [B[0] + nB[0] * depth, B[1] + nB[1] * depth], [A[0] + nA[0] * depth, A[1] + nA[1] * depth]];
          if (q.slice(2).every((p) => polyHas(poly, p[0], p[1]))) { quad = q; break; }
        }
        if (!quad) continue;
        const gable = roles[k] === 1 || (!roles[k] && depth / width > 1.25 && r(50 + ri, k) < 0.2);
        if (emit(quad, rank, gable ? nrm : u, (r(60 + ri, k) - 0.5) * 0.3 * depth, ri * 17 + k)) { depthSum += depth; depthN++; fronts[rank].push(width); if (roles[k]) wings.set(k, { quad, depth }); }
      }
      depthOfRun[ri] = depthN ? depthSum / depthN : 0;
      // the courtyard of each mansion whose wings all stood, and now and then a little round tower or dovecote in it
      for (const { from, len: n3 } of groups) {
        const front = wings.get(from + 1), side = wings.get(from);
        if (!front || !side || (n3 === 3 && !wings.get(from + 2))) continue;
        const q = front.quad, dA = sub(q[3], q[0]), dB = sub(q[2], q[1]), la = len(dA) || 1, extra = Math.max(0, side.depth - front.depth) * 0.9;
        const yard: Pt[] = [q[3], q[2], [q[2][0] + (dB[0] / la) * extra, q[2][1] + (dB[1] / la) * extra], [q[3][0] + (dA[0] / la) * extra, q[3][1] + (dA[1] / la) * extra]];
        if (extra < 2 || !yard.every((p) => polyHas(poly, p[0], p[1])) || !inp.free(yard)) continue;
        courtyards.push(yard.map(([x, y]): Pt => [f1(x), f1(y)]));
        if (r(97 + ri, from) < 0.35) {
          const c: Pt = [(yard[0][0] + yard[1][0] + yard[2][0] + yard[3][0]) / 4, (yard[0][1] + yard[1][1] + yard[2][1] + yard[3][1]) / 4];
          const tower = Array.from({ length: 8 }, (_, i): Pt => [c[0] + Math.cos((i / 8) * Math.PI * 2) * 1.5, c[1] + Math.sin((i / 8) * Math.PI * 2) * 1.5]);
          if (place(tower)) buildings.push(roofOf(tower, 1, undefined, 0));
        }
      }
    });
    if (garden) { glyphs.push(...treesIn(poly, key, S, 90)); continue; }
    // the yard: what is left behind the fronts
    const pull = kinds.map(() => 0.6);
    runs.forEach((run, ri) => { for (const e of run.edges) pull[e] = run.kind <= 2 ? (depthOfRun[ri] || 0) + 0.5 : 0.6; });
    const yard = insetPoly(poly, pull) ?? insetPoly(poly, pull.map((d) => d * 0.7));
    if (!yard || areaOf(yard) < 24) continue;
    if (inp.free(yard)) { courtyards.push(yard.map(([x, y]): Pt => [f1(x), f1(y)])); if (rich) hedges.push(yard.map(([x, y]): Pt => [f1(x), f1(y)])); }
    glyphs.push(...treesIn(yard, key, S, rich ? 70 : poor ? 260 : 150));
    // a back row of sheds, workshops and small houses along the yard's edges, facing into it
    // (and again further in, while the yard is big enough)
    let ring: Pt[] | null = yard;
    for (let pass = 0; pass < (rich ? 0 : poor ? 4 : 3) && ring && areaOf(ring) > 60; pass++) {
      const yd: Pt[] = ring;
      const c = yd.reduce((sum, p): Pt => [sum[0] + p[0] / yd.length, sum[1] + p[1] / yd.length], [0, 0]);
      for (let e = 0; e < yd.length; e++) {
        const P = yd[e], Q = yd[(e + 1) % yd.length], L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
        if (L < 6) continue;
        const u: Pt = [(Q[0] - P[0]) / L, (Q[1] - P[1]) / L];
        let nrm: Pt = [-u[1], u[0]];
        if ((c[0] - P[0]) * nrm[0] + (c[1] - P[1]) * nrm[1] < 0) nrm = [-nrm[0], -nrm[1]];
        for (let t = 0.8 + r(80 + e + pass * 40, 0) * 1.5, k = 0; t < L - 4 && k < 12; k++) {
          const w = (poor ? 2.6 : 3.8) + r(81 + e + pass * 40, k) * (poor ? 1.8 : 2.4), d = (poor ? 2.8 : 4) + r(82 + e + pass * 40, k) * (poor ? 2.4 : 3.4);
          if (t + w > L - 0.8) break;
          if (r(83 + e + pass * 40, k) < (rich ? 0.5 : poor ? 0.05 : 0.12)) { t += w + 1; continue; }
          const quad: Pt[] = [[P[0] + u[0] * t + nrm[0] * 0.3, P[1] + u[1] * t + nrm[1] * 0.3], [P[0] + u[0] * (t + w) + nrm[0] * 0.3, P[1] + u[1] * (t + w) + nrm[1] * 0.3], [P[0] + u[0] * (t + w) + nrm[0] * d, P[1] + u[1] * (t + w) + nrm[1] * d], [P[0] + u[0] * t + nrm[0] * d, P[1] + u[1] * t + nrm[1] * d]];
          const sq = crook(quad, 500 + e * 13 + k);
          if (ruin && r(12, e * 13 + k) < 0.3) speckle(sq, 3, 1);
          else if ( sq.every((p) => polyHas(yd, p[0], p[1])) && place(sq)) buildings.push(roofOf(sq, mix(sq[0], 500 + e * 13 + k), u, 0));
          t += w + 0.4 + r(84 + e + pass * 40, k) * 0.9;
        }
      }
      ring = insetPoly(yd, yd.map(() => 7.2));
    }
  }
  return { buildings, courtyards, gardens, glyphs, rubble, hedges, stats: { fronts } };
}

/** Trees scattered in a yard: one to every `per` px² or so, kept off its edges. */
function treesIn(poly: Pt[], key: number, S: number, per: number): Glyph[] {
  const out: Glyph[] = [], want = Math.min(10, Math.floor((areaOf(poly) / per) * (0.5 + hash2(key, 77, S) * 0.8)));
  if (want < 1) return out;
  const [x0, y0, x1, y1] = box(poly);
  for (let t = 0; t < want * 4 && out.length < want; t++) {
    const p: Pt = [x0 + (x1 - x0) * hash2(key, 100 + t * 2, S), y0 + (y1 - y0) * hash2(key, 101 + t * 2, S)];
    if (!polyHas(poly, p[0], p[1])) continue;
    let near = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L));
      near = Math.min(near, Math.hypot(p[0] - a[0] - u * vx, p[1] - a[1] - u * vy));
    }
    if (near < 2.6) continue;
    const h = hash2(key, 300 + t, S);
    out.push({ x: f1(p[0]), y: f1(p[1]), icon: h < 0.55 ? "g-tree2" : "g-tree", scale: 0.8 + h * 0.5 });
  }
  return out;
}
