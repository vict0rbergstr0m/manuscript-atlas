import { hash2 } from "./noise";
import { round1, segDist, segX, type Pt } from "./geometry";

/**
 * The squares of a town as events: the market funnel and what stands in it (a cross or well, stalls in loose rows, a hall on pillars), the forecourts
 * before a temple and a castle, and the pieces that keep streets out of every square. Pure and seeded; every loop has a cap.
 */

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const inside = (poly: readonly Pt[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
};
/** How far a point is from the outline of a polygon. */
export const edgeDist = (poly: readonly Pt[], x: number, y: number) => {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1])); }
  return d;
};
const areaOf = (poly: readonly Pt[]) => { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
const centroid = (poly: readonly Pt[]): Pt => {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], k = p[0] * q[1] - q[0] * p[1]; a += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
  return Math.abs(a) < 1e-6 ? poly[0] : [cx / (3 * a), cy / (3 * a)];
};
const toward = (from: Pt, a: number, r: number): Pt => [from[0] + Math.cos(a) * r, from[1] + Math.sin(a) * r];

/** A square where the main streets meet: a funnel, wider toward the trunk (the way the first street comes in) and narrower at the far end, with a mouth where each street enters. 55 to 90 px across, by the size of the city. */
export function marketShape(seed: number, centre: Pt, radius: number, towards: number[]): Pt[] {
  const across = clamp(radius * 0.3, 55, 90), L = across / 2, B = L * 0.74, axis = towards.length ? towards[0] : hash2(1, 2, seed) * TAU, n = 18, out: Pt[] = [];
  const c = Math.cos(axis), s = Math.sin(axis);
  for (let k = 0; k < n; k++) {
    const t = (k / n) * TAU, jitter = 0.93 + 0.14 * hash2(k, 5, seed);
    let u = L * Math.cos(t) * jitter, v = B * Math.sin(t) * (1 + 0.32 * Math.cos(t)) * jitter;
    // a mouth where a street enters: the edge is pushed out toward it
    for (const a of towards) {
      const d = Math.abs(Math.atan2(Math.sin(t + axis - a), Math.cos(t + axis - a)));
      const push = 5 * Math.exp(-(d * d) / (2 * 0.25 * 0.25));
      u += Math.cos(t) * push; v += Math.sin(t) * push;
    }
    u -= L * 0.08;
    out.push(round1([centre[0] + u * c - v * s, centre[1] + u * s + v * c]));
  }
  return out;
}

export type MarketFit = { stalls: Pt[][]; hall?: Pt[]; pillars?: Pt[]; centre: { kind: "cross" | "well"; x: number; y: number; r: number } };

/** A quad `w` long (along `dir`) and `d` deep, centred on `at`. */
const quadAt = (at: Pt, dir: Pt, w: number, d: number): Pt[] => {
  const nx = -dir[1], ny = dir[0];
  const q: Pt[] = [[at[0] - dir[0] * w / 2 - nx * d / 2, at[1] - dir[1] * w / 2 - ny * d / 2], [at[0] + dir[0] * w / 2 - nx * d / 2, at[1] + dir[1] * w / 2 - ny * d / 2],
    [at[0] + dir[0] * w / 2 + nx * d / 2, at[1] + dir[1] * w / 2 + ny * d / 2], [at[0] - dir[0] * w / 2 + nx * d / 2, at[1] - dir[1] * w / 2 + ny * d / 2]];
  return q.map(round1);
};

/**
 * What stands in a market square: a cross or well at the middle, a hall on pillars if the city is big, and 6 to 16 stalls in loose rows along the long
 * axis, kept off the paths between the streets that enter and off each other. `entries` are where those streets reach the square's edge.
 */
export function fitMarket(poly: Pt[], entries: Pt[], seed: number, big: boolean): MarketFit {
  const c = centroid(poly), r = (a: number, b: number) => hash2(a, b, seed);
  // the long axis, from the spread of the outline
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of poly) { const dx = p[0] - c[0], dy = p[1] - c[1]; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), long: Pt = [Math.cos(th), Math.sin(th)], short: Pt = [-long[1], long[0]];
  const centre = r(1, 1) < 0.5 ? { kind: "well" as const, x: c[0], y: c[1], r: 2.6 } : { kind: "cross" as const, x: c[0], y: c[1], r: 2.4 };
  const paths: [Pt, Pt][] = entries.map((e) => [e, c]);
  const clear = (p: Pt, pad: number) => paths.every(([a, b]) => segDist(p[0], p[1], a[0], a[1], b[0], b[1]) > pad);
  const quadOk = (q: Pt[], margin: number, pad: number) => q.every((p) => inside(poly, p[0], p[1]) && edgeDist(poly, p[0], p[1]) >= margin && clear(p, pad)) && clear([(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2], pad + 0.6);
  let hall: Pt[] | undefined, pillars: Pt[] | undefined;
  if (big) {
    // a long building on pillars, along one side of the square
    // (a side of a round ground is a chord over a few of its corners)
    const sides: [number, number][] = [];
    for (const step of [1, 2, 3, 4]) for (let i = 0; i < poly.length; i++) sides.push([i, (i + step) % poly.length]);
    const order = sides.map((_, i) => i).sort((a, b) => r(2, a) - r(2, b));
    for (const si of order) {
      const A = poly[sides[si][0]], Bp = poly[sides[si][1]], len = dist(A, Bp);
      if (len < 24) continue;
      const dir: Pt = [(Bp[0] - A[0]) / len, (Bp[1] - A[1]) / len];
      let nrm: Pt = [-dir[1], dir[0]];
      if ((c[0] - A[0]) * nrm[0] + (c[1] - A[1]) * nrm[1] < 0) nrm = [-nrm[0], -nrm[1]];
      const w = Math.min(26, len * 0.7), mid: Pt = [(A[0] + Bp[0]) / 2 + nrm[0] * 8.5, (A[1] + Bp[1]) / 2 + nrm[1] * 8.5];
      const q = quadAt(mid, dir, w, 8);
      if (!quadOk(q, 2.5, 6) || dist(mid, c) < 14) continue;
      hall = q;
      pillars = [];
      for (let t = -w / 2 + 1.2; t <= w / 2 - 1; t += 4.2) for (const side of [-1, 1]) pillars.push(round1([mid[0] + dir[0] * t + nrm[0] * side * 4.6, mid[1] + dir[1] * t + nrm[1] * side * 4.6]));
      break;
    }
  }
  // stalls: candidates on rows along the long axis
  let lo = Infinity, hi = -Infinity, e0 = Infinity, e1 = -Infinity;
  for (const p of poly) { const u = (p[0] - c[0]) * long[0] + (p[1] - c[1]) * long[1], v = (p[0] - c[0]) * short[0] + (p[1] - c[1]) * short[1]; lo = Math.min(lo, u); hi = Math.max(hi, u); e0 = Math.min(e0, v); e1 = Math.max(e1, v); }
  const target = clamp(Math.round(areaOf(poly) / 110), 6, 16);
  let cand: { q: Pt[]; w: number }[] = [];
  // a second, finer pass for a small or crowded square
  for (const g of [{ w: 6.4, d: 3.8, gap: 8.6, row: 9.6, pad: 3.2, margin: 2.2 }, { w: 5.4, d: 3.2, gap: 7.2, row: 8, pad: 2.4, margin: 1.8 }]) {
    cand = [];
    let row = 0;
    for (let v = Math.ceil((e0 + 4) / g.row) * g.row - g.row * 0.5; v < e1 - 3 && row < 14; v += g.row, row++) {
      for (let u = lo + 4, k = 0; u < hi - 3 && k < 24; u += g.gap, k++) {
        const at: Pt = [c[0] + long[0] * u + short[0] * v, c[1] + long[1] * u + short[1] * v];
        if (r(10 + row, k) < 0.1) continue;
        const jit: Pt = [at[0] + (r(30 + row, k) - 0.5) * 1.2, at[1] + (r(40 + row, k) - 0.5) * 0.8];
        const q = quadAt(jit, long, g.w, g.d);
        if (dist(jit, c) < 7 || !quadOk(q, g.margin, g.pad)) continue;
        if (hall && (hall.some((p) => dist(p, jit) < 3) || inside(hall, jit[0], jit[1]) || edgeDist(hall, jit[0], jit[1]) < 5)) continue;
        cand.push({ q, w: r(50 + row, k) });
      }
    }
    if (cand.length >= 6) break;
  }
  // an even thinning: every kth candidate, in the order they lie, so that the rows stay loose rather than clumped
  const stalls: Pt[][] = [];
  if (cand.length <= target) stalls.push(...cand.map(({ q }) => q));
  else { const pick = cand.map((x, i) => ({ i, w: x.w })).sort((a, b) => a.w - b.w).slice(0, target).sort((a, b) => a.i - b.i); stalls.push(...pick.map(({ i }) => cand[i].q)); }
  return { stalls, ...(hall ? { hall, pillars } : {}), centre };
}

/** A line cut where it first enters one of the polygons (ends on the outline). If it begins inside, it is returned as it is. */
export function clipAtSquares(line: Pt[], polys: Pt[][]): Pt[] {
  for (let k = 1; k < line.length; k++) {
    for (const poly of polys) {
      if (!inside(poly, line[k][0], line[k][1]) || inside(poly, line[k - 1][0], line[k - 1][1])) continue;
      let hit: Pt | null = null;
      for (let j = 0; j < poly.length && !hit; j++) hit = segX(line[k - 1], line[k], poly[j], poly[(j + 1) % poly.length]);
      return [...line.slice(0, k), round1(hit ?? line[k])];
    }
  }
  return line;
}

/** The pieces of a line that lie outside every polygon. */
export function outsideSquares(line: Pt[], polys: Pt[][], boxes: number[][]): Pt[][] {
  const pieces: Pt[][] = [];
  let cur: Pt[] = [];
  const push = (p: Pt) => { if (!cur.length || cur[cur.length - 1][0] !== p[0] || cur[cur.length - 1][1] !== p[1]) cur.push(p); };
  const flush = () => { if (cur.length > 1) pieces.push(cur); cur = []; };
  const within = (p: Pt) => polys.some((poly, i) => { const b = boxes[i]; return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && inside(poly, p[0], p[1]); });
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], ts: number[] = [0, 1], len = dist(a, b) || 1;
    for (let i = 0; i < polys.length; i++) {
      const bx = boxes[i];
      if (Math.max(a[0], b[0]) < bx[0] || Math.min(a[0], b[0]) > bx[2] || Math.max(a[1], b[1]) < bx[1] || Math.min(a[1], b[1]) > bx[3]) continue;
      const poly = polys[i];
      for (let j = 0; j < poly.length; j++) { const x = segX(a, b, poly[j], poly[(j + 1) % poly.length]); if (x) ts.push(dist(a, x) / len); }
    }
    ts.sort((x, y) => x - y);
    for (let j = 1; j < ts.length; j++) {
      if (ts[j] - ts[j - 1] < 1e-4) continue;
      const m = (ts[j] + ts[j - 1]) / 2, mid: Pt = [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m];
      if (within(mid)) { flush(); continue; }
      push([a[0] + (b[0] - a[0]) * ts[j - 1], a[1] + (b[1] - a[1]) * ts[j - 1]]);
      push([a[0] + (b[0] - a[0]) * ts[j], a[1] + (b[1] - a[1]) * ts[j]]);
    }
  }
  flush();
  return pieces.map((p) => p.map(round1));
}

export const boxOfPoly = (poly: readonly Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };

/** A small regular-ish square (octagon) round a point. */
export const smallSquare = (at: Pt, r: number, seed: number, turn = 0.4): Pt[] =>
  Array.from({ length: 8 }, (_, k): Pt => round1(toward(at, (k / 8) * TAU + turn, r * (0.94 + 0.12 * hash2(k, 9, seed)))));

/** A trapezoid before a landmark that faces `angle` (degrees): `u0` to `u1` in units of its radius from the middle, `w0` wide at the near end and `w1` at the far one. */
export function forecourtOf(l: { x: number; y: number; r: number; angle: number }, u0: number, u1: number, w0: number, w1: number): Pt[] {
  const t = (l.angle * Math.PI) / 180, dx = Math.cos(t), dy = Math.sin(t), px = -dy, py = dx;
  const at = (u: number, v: number): Pt => round1([l.x + dx * u * l.r + px * v * l.r, l.y + dy * u * l.r + py * v * l.r]);
  return [at(u0, -w0), at(u1, -w1), at(u1, w1), at(u0, w0)];
}
