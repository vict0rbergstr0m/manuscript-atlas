import { fbm, hash2 } from "./noise";
import { Heap } from "./heap";
import { Net } from "./net";
import { f1, nearestOnOutline, round1, segX, type Pt, type Region } from "./geometry";
import { boxOfPoly, edgeDist, marketShape, outsideSquares, smallSquare } from "./squares";
import type { CityMap } from "./types";

export { marketShape };

/**
 * The streets of a town. They come first and the houses line them: main streets run from each gate to the market square over the lie of the ground,
 * side streets branch off them and close into blocks, a lane runs inside the wall, and a lane splits any block that is too big. The ground the streets
 * leave is read back as faces (the blocks), each with the kind of street along every one of its sides. Pure and seeded; every loop has a cap.
 */

export type Street = { points: Pt[]; rank: 0 | 1 | 2; width: number };
export type Square = CityMap["squares"][number];
/** A block of ground between streets: its corners (already pulled back from the street's middle), the kind of street along each side (0-2 street, 3 the wall or outline, 4 other ground that no house fronts) and a key that does not change when something far away does. */
export type Face = { poly: Pt[]; kinds: number[]; area: number; key: number; outline: boolean };
export type Zone = { id: string; kind: string; area: Pt[]; zone: Region };

export const WIDTH: Record<0 | 1 | 2, number> = { 0: 7.5, 1: 4.8, 2: 3 };
/** Space kept between a house and the edge of its street. */
export const KERB = 0.6;

const cross2 = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const pathLength = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0);
const signedArea = (pts: Pt[]) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

/** Corner cutting: each round replaces every corner with two points a quarter of the way in; the ends stay. */
export function chaikin(pts: Pt[], rounds = 2): Pt[] {
  let p = pts;
  for (let r = 0; r < rounds && p.length > 2; r++) {
    const o: Pt[] = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) { o.push(lerp(p[i], p[i + 1], 0.25), lerp(p[i], p[i + 1], 0.75)); }
    o.push(p[p.length - 1]);
    p = o;
  }
  return p;
}

/** The line cut into pieces about `step` long, the ends kept. */
export function resampleLine(pts: Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts;
  const total = pathLength(pts), n = Math.max(1, Math.round(total / step)), out: Pt[] = [pts[0]];
  let seg = 0, acc = 0;
  for (let k = 1; k < n; k++) {
    const want = (total * k) / n;
    while (seg < pts.length - 2 && acc + dist(pts[seg], pts[seg + 1]) < want) { acc += dist(pts[seg], pts[seg + 1]); seg++; }
    const l = dist(pts[seg], pts[seg + 1]) || 1;
    out.push(lerp(pts[seg], pts[seg + 1], Math.max(0, Math.min(1, (want - acc) / l))));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** The nearest point on a polyline, with the index of its segment. */
export function nearestOnLine(line: Pt[], p: Pt): { d: number; at: Pt; seg: number } {
  let best = Infinity, at: Pt = line[0], seg = 0;
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L)), q: Pt = [a[0] + t * vx, a[1] + t * vy], d = dist(p, q);
    if (d < best) { best = d; at = q; seg = k - 1; }
  }
  return { d: best, at, seg };
}

const inPoly = (poly: Pt[], x: number, y: number) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
};
export const polyHas = inPoly;

/** A point on the line `s` along it, with the direction there. */
function along(line: Pt[], s: number): { at: Pt; dir: Pt } {
  let acc = 0;
  for (let k = 1; k < line.length; k++) {
    const l = dist(line[k - 1], line[k]);
    if (acc + l >= s || k === line.length - 1) {
      const t = l ? Math.max(0, Math.min(1, (s - acc) / l)) : 0, dx = line[k][0] - line[k - 1][0], dy = line[k][1] - line[k - 1][1], L = Math.hypot(dx, dy) || 1;
      return { at: lerp(line[k - 1], line[k], t), dir: [dx / L, dy / L] };
    }
    acc += l;
  }
  return { at: line[0], dir: [1, 0] };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Main streets

export type MainIn = {
  seed: number; ctr: Pt; ground: Pt[]; inGround: (p: Pt) => boolean;
  /** Open water that cannot be crossed, and water that can be bridged. */
  hard: (p: Pt) => boolean; soft: (p: Pt) => boolean; elev: (p: Pt) => number;
  zones: Zone[]; market: Pt;
  /** A market landmark's ground, when there is one; the streets end at its edge. */
  marketZone?: Pt[];
  gates: { x: number; y: number }[];
  /** The mean distance from the centre to the wall, for the size of the square. */
  radius: number;
};
export type MainOut = {
  /** Each gate's whole street to the square (null where none could be laid), and the part of it that is its own (the rest is a trunk it shares). */
  routes: (Pt[] | null)[]; own: (Pt[] | null)[]; plaza: Pt[] | null;
};

/** The streets from each gate to the market: A* over a coarse grid whose cost is low on dry gentle ground and high near water and on slopes, smoothed, and joined into one trunk where two come close near the square. */
export function routeMain(inp: MainIn): MainOut {
  const { ground, ctr, gates, zones } = inp, CELL_PX = 10;
  const routes: (Pt[] | null)[] = gates.map(() => null), own: (Pt[] | null)[] = gates.map(() => null);
  if (!gates.length) return { routes, own, plaza: null };
  const toward = gates.map((g) => Math.atan2(g.y - inp.market[1], g.x - inp.market[0]));
  const plaza = inp.marketZone ? null : marketShape(inp.seed, inp.market, inp.radius, toward);
  const zoneOf = inp.marketZone ?? plaza!;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ground) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 -= 12; y0 -= 12;
  const cols = Math.ceil((x1 - x0 + 24) / CELL_PX) + 1, rows = Math.ceil((y1 - y0 + 24) / CELL_PX) + 1, N = cols * rows;
  const centre = (k: number): Pt => [x0 + ((k % cols) + 0.5) * CELL_PX, y0 + (Math.floor(k / cols) + 0.5) * CELL_PX];
  const cellOf = (p: Pt) => Math.max(0, Math.min(rows - 1, Math.floor((p[1] - y0) / CELL_PX))) * cols + Math.max(0, Math.min(cols - 1, Math.floor((p[0] - x0) / CELL_PX)));
  const marketHas = (p: Pt) => inPoly(zoneOf, p[0], p[1]);
  const elev = new Float32Array(N).fill(NaN), used = new Uint8Array(N);
  const heightAt = (k: number) => (Number.isNaN(elev[k]) ? (elev[k] = inp.elev(centre(k))) : elev[k]);
  const flats = [new Float32Array(N).fill(-1), new Float32Array(N).fill(-1)];
  const wetCell = new Int8Array(N).fill(-1);
  const hardAt = (k: number) => (wetCell[k] >= 0 ? wetCell[k] === 1 : (wetCell[k] = inp.hard(centre(k)) ? 1 : 0) === 1);
  const baseCost = (k: number, pass: number) => {
    const flat = flats[pass];
    if (flat[k] >= 0) return flat[k];
    const p = centre(k);
    let c = 1;
    if (!inp.inGround(p) || hardAt(k)) c = Infinity;
    else {
      if (inp.soft(p)) c += 7;
      for (const z of zones) if (z.zone.has(p[0], p[1])) { if (pass === 0) { c = Infinity; break; } c *= 6; }
      // next to water: the cells on either side and above and below are looked at once each, not once per cell that asks
      if (c < Infinity) {
        const kx = k % cols, ky = Math.floor(k / cols);
        if ((kx + 1 < cols && hardAt(k + 1)) || (kx > 0 && hardAt(k - 1)) || (ky + 1 < rows && hardAt(k + cols)) || (ky > 0 && hardAt(k - cols))) c += 1.2;
      }
    }
    return (flat[k] = c);
  };
  const dxs = [1, -1, 0, 0, 1, 1, -1, -1], dys = [0, 0, 1, -1, 1, -1, 1, -1];
  // the ground's cost is worked out row by row (the mesh finds a point fastest when the last one was beside it), not in the order a search happens to reach cells
  for (let k = 0; k < N; k++) { baseCost(k, 1); if (flats[1][k] < Infinity) { baseCost(k, 0); heightAt(k); } }
  // One search outward from the square over the whole ground (cheapest ways to every cell): each gate's street is the way back down that tree, so streets that meet near the square share their trunk.
  const sources: number[] = [];
  for (let k = 0; k < N; k++) { const p = centre(k); if (marketHas(p) && baseCost(k, 1) < Infinity) sources.push(k); }
  if (!sources.length) sources.push(cellOf(inp.market));
  const starts = gates.map((gt) => cellOf([gt.x + (ctr[0] - gt.x) * 0.06, gt.y + (ctr[1] - gt.y) * 0.06]));
  const trees: (Int32Array | null)[] = [null, null];
  const treeFor = (pass: number): Int32Array => {
    const cached = trees[pass];
    if (cached) return cached;
    const g = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), q = new Heap();
    for (const s0 of sources) { g[s0] = 0; q.push(0, s0); }
    const want = new Set(starts);
    for (let it = 0; it < 30000 && q.size && want.size; it++) {
      const u = q.pop(), gu = g[u];
      if (want.has(u)) want.delete(u);
      const ux = u % cols, uy = Math.floor(u / cols), cu = baseCost(u, pass);
      for (let m = 0; m < 8; m++) {
        const vx = ux + dxs[m], vy = uy + dys[m];
        if (vx < 0 || vy < 0 || vx >= cols || vy >= rows) continue;
        const v = vy * cols + vx, cv = baseCost(v, pass);
        if (cv === Infinity) continue;
        const len = m < 4 ? CELL_PX : CELL_PX * 1.4142, nd = gu + len * ((cu + cv) / 2) * (1 + 12 * Math.abs(heightAt(v) - heightAt(u)));
        if (nd < g[v]) { g[v] = nd; prev[v] = u; q.push(nd, v); }
      }
    }
    // a cell reached holds its way back; the rest keep -1, and a source points at itself
    for (const s0 of sources) prev[s0] = s0;
    trees[pass] = prev;
    return prev;
  };
  const search = (start: number, pass: number): number[] | null => {
    const prev = treeFor(pass);
    if (prev[start] === -1) return null;
    const path: number[] = [];
    for (let k = start, guard = 0; guard < N; guard++) { path.push(k); if (prev[k] === k) break; k = prev[k]; }
    return path;
  };
  const full: (Pt[] | null)[] = gates.map(() => null);
  gates.forEach((gt, gi) => {
    const start: Pt = [gt.x + (ctr[0] - gt.x) * 0.06, gt.y + (ctr[1] - gt.y) * 0.06], s = cellOf(start);
    let path = search(s, 0);
    if (!path) path = search(s, 1);
    if (!path) return;
    let pts: Pt[] = [[gt.x, gt.y], ...path.map(centre)];
    // end at the square's edge
    for (let k = 1; k < pts.length; k++) {
      if (!marketHas(pts[k]) || marketHas(pts[k - 1])) continue;
      let hit: Pt = lerp(pts[k - 1], pts[k], 0.5);
      for (let j = 0; j < zoneOf.length; j++) { const x = segX(pts[k - 1], pts[k], zoneOf[j], zoneOf[(j + 1) % zoneOf.length]); if (x) { hit = x; break; } }
      pts = [...pts.slice(0, k), hit];
      break;
    }
    if (marketHas(pts[0])) return;
    // join an earlier street where this one comes within reach of it near the square
    let branch = pts, trunk: Pt[] = [];
    let merged = false;
    for (let j = 0; j < gi && !merged; j++) {
      const other = full[j];
      if (!other) continue;
      let acc = 0;
      for (let k = 1; k < pts.length && !merged; k++) {
        acc += dist(pts[k - 1], pts[k]);
        if (acc < 40) continue;
        const near = nearestOnLine(other, pts[k]);
        if (near.d > 20 || dist(near.at, inp.market) > 140 || dist(pts[k], inp.market) < 30) continue;
        branch = [...pts.slice(0, k), near.at];
        trunk = [near.at, ...other.slice(near.seg + 1)];
        merged = true;
      }
    }
    const sm = resampleLine(chaikin(branch.map(round1), 2), 8).map(round1);
    sm[0] = round1([gt.x, gt.y]);
    own[gi] = sm;
    full[gi] = merged ? [...sm, ...trunk.slice(1).map(round1)] : sm;
    for (const p of full[gi]!) used[cellOf(p)] = 1;
  });
  full.forEach((r, i) => { routes[i] = r; });
  return { routes, own, plaza };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The street graph, its blocks

export type NetIn = {
  seed: number; ctr: Pt; ground: Pt[]; walled: boolean; wallWidth: number;
  inGround: (p: Pt) => boolean; wet: (p: Pt) => boolean;
  inner: { points: Pt[]; closed: boolean }[];
  /** The banks of rivers and the coast, which no block crosses. */
  water: Pt[][];
  zones: Zone[]; gateZones: Zone[];
  /** The part of each main street that is its own. */
  mains: Pt[][];
  plaza: Pt[] | null; marketZone?: Pt[]; gateSquares: Pt[][];
  /** The square before each temple and castle, with the landmark it stands before and the middle of its far edge, where a street joins it. */
  forecourts: { points: Pt[]; of: string; from: Pt }[];
  pattern: "organic" | "grid" | "radial" | "mixed";
  /** The lines of a grid (a pair of ends each, in sheet px) or the rings of a radial plan, laid when the author chose that plan. */
  lines: Pt[][];
  /** Ground where an organic core is kept (mixed plans). */
  core: (p: Pt) => boolean;
  /** How built-up the town is, 0.3 to 0.98: the denser, the closer its streets. */
  density: number;
  /** How much of the usual size a block may be before a lane splits it, at a point (1 where nothing is said). */
  split?: (p: Pt) => number;
};
/** A face too small to build on: a tiny garden with a tree, or a well in a paved nook. */
export type Pocket = { poly: Pt[]; at: Pt; kind: "tree" | "well" };
export type NetOut = { streets: Street[]; faces: Face[]; squares: Square[]; pockets: Pocket[] };

const SIDE_CAP = 700;

export function buildNet(inp: NetIn): NetOut {
  const { seed: S, ground } = inp, net = new Net(), streets: Street[] = [];
  const squares: Pt[][] = [...(inp.plaza ? [inp.plaza] : []), ...inp.gateSquares, ...inp.forecourts.map((f) => f.points)];
  const squareRegions = squares.map((s) => ({ s, has: (p: Pt) => inPoly(s, p[0], p[1]) }));
  const junctions: Square[] = [];
  const spacing = 1.5 - 0.7 * ((inp.density - 0.3) / 0.68);
  const blocked = (p: Pt) => !inp.inGround(p) || inp.wet(p) || inp.zones.some((z) => z.zone.has(p[0], p[1])) || squareRegions.some((q) => q.has(p));
  const record = (pts: Pt[], rank: 0 | 1 | 2) => streets.push({ points: pts.map(round1), rank, width: WIDTH[rank] });
  const stub = (p: Pt) => p;

  // boundaries first: the wall or outline, the grounds of landmarks, inner walls and the market's own shape
  net.commit(ground.map(stub), 3, inp.walled ? inp.wallWidth : 1, true);
  // houses face a quay and a park's fence across a lane's width; a castle's or temple's ground is not fronted
  for (const z of inp.zones) net.commit(z.area, z.kind === "harbour" ? 1 : 4, z.kind === "harbour" ? 1.2 : 2, true);
  for (const z of inp.gateZones) net.commit(z.area, 4, 2, true);
  // an inner wall that stops a few px short of the wall is taken to meet it
  for (const w of inp.inner) {
    let pts = w.points;
    if (!w.closed && pts.length > 1) {
      const meet = (p: Pt): Pt => { const near = nearestOnOutline(ground, p[0], p[1]); return near.d < 6 ? round1(near.at) : p; };
      pts = [meet(pts[0]), ...pts.slice(1, -1), meet(pts[pts.length - 1])];
    }
    net.commit(pts, 4, 4.5, w.closed, 14);
  }
  for (const line of inp.water) net.commit(line, 4, 1.5);
  // the squares are fronted by houses like streets: the market's edge as a main street's, the rest as side streets'
  if (inp.plaza) net.commit(inp.plaza, 0, 1.2, true);
  for (const q of inp.gateSquares) net.commit(q, 1, 1.2, true);
  // main streets
  inp.mains.forEach((line) => { if (line.length > 1) { net.commit(line, 0, WIDTH[0]); record(line, 0); } });
  // the wall lane: inside the wall, broken where a landmark or water stands
  if (inp.walled && inp.pattern !== "radial") {
    const inward = laneInside(ground, 16, inp);
    for (const run of inward) { if (pathLength(run) >= 30) { net.commit(run, 2, WIDTH[2]); record(run, 2); } }
  }

  const sides: { pts: Pt[]; gen: number }[] = [];
  const laid = (pts: Pt[], gen: number) => { net.commit(pts, 1, WIDTH[1]); record(pts, 1); sides.push({ pts, gen }); };

  if (inp.pattern === "grid" || inp.pattern === "mixed" || inp.pattern === "radial") {
    // a grid or rings: lines laid as chosen, where the ground allows; a mixed plan keeps its old core
    const keepOut = (p: Pt) => blocked(p) || (inp.pattern === "mixed" && inp.core(p));
    inp.lines.forEach((line) => {
      const run: Pt[][] = [];
      let cur: Pt[] = [];
      const sampled = inp.pattern === "radial" ? line : resampleLine(line, 8);
      for (const p of sampled) { if (!keepOut(p)) cur.push(p); else { if (cur.length > 2) run.push(cur); cur = []; } }
      if (cur.length > 2) run.push(cur);
      for (const r of run) {
        const ext = reachEnds(net, r, 14);
        if (pathLength(ext) < 22) continue;
        // a line that runs along a street already laid is not laid again
        const hugging = ext.filter((p) => { const hit = net.nearestEdge(p, 3); return hit && net.edges[hit.e].rank < 3; }).length;
        if (hugging > ext.length * 0.5) continue;
        net.commit(ext, 1, WIDTH[1]); record(ext, 1);
      }
    });
  }
  if (inp.pattern === "organic" || inp.pattern === "mixed") {
    // side streets grow off the main streets at an uneven spacing, then off those once more
    const sprout = (line: Pt[], gen: number, sid: number) => {
      const total = pathLength(line);
      let s = (gen === 0 ? 26 : 22) + hash2(sid, 1, S) * 22;
      for (let k = 0; s < total - 14 && k < 40; k++) {
        const { at, dir } = along(line, s);
        // beyond the core of a mixed town the grid decides
        if (inp.pattern === "mixed" && !inp.core(at)) { s += 30; continue; }
        for (const side of [1, -1]) {
          if (sides.length >= SIDE_CAP) return;
          if (gen > 0 && hash2(sid * 31 + k, 40 + side, S) < 0.3) continue;
          const key = sid * 977 + k * 2 + (side > 0 ? 1 : 0);
          const bearing = Math.atan2(dir[1], dir[0]) + side * Math.PI / 2 + (hash2(key, 2, S) - 0.5) * 0.52;
          const pts = growSide(net, at, bearing, key, S, gen, blocked, inp.pattern === "mixed" ? inp.core : undefined);
          if (pts) { laid(pts, gen + 1); }
        }
        s += (gen === 0 ? 28 + hash2(sid, k + 9, S) * 12 : 32 + hash2(sid, k + 9, S) * 16) * spacing;
      }
    };
    inp.mains.forEach((line, i) => { if (line.length > 1) sprout(line, 0, 100 + i); });
    const firsts = sides.filter((s) => s.gen === 1).slice();
    firsts.forEach((s, i) => { if (sides.length < SIDE_CAP) sprout(s.pts, 1, 600 + i); });
    const seconds = sides.filter((s) => s.gen === 2).slice();
    seconds.forEach((s, i) => { if (sides.length < SIDE_CAP) sprout(s.pts, 2, 1600 + i); });
  }

  // the forecourts: each is joined to the nearest street by a short lane, unless a main street ends on it
  const dryLine = (a: Pt, b: Pt) => {
    const steps = Math.max(1, Math.ceil(dist(a, b) / 3));
    for (let t = 1; t < steps; t++) { const q = lerp(a, b, t / steps); if (inp.wet(q) || !inp.inGround(q) || inp.zones.some((z) => z.zone.has(q[0], q[1]))) return false; }
    return true;
  };
  for (const f of inp.forecourts) {
    net.commit(f.points, 1, 1.2, true);
    const skip = (e: number) => { const E = net.edges[e]; return E.rank > 2 || (edgeDist(f.points, ...net.nodes[E.a]) < 1.5 && edgeDist(f.points, ...net.nodes[E.b]) < 1.5); };
    if (net.nearestEdge(f.from, 3, skip) || f.points.some((p) => net.nearestEdge(p, 2.5, skip))) continue;
    const hit = net.nearestEdge(f.from, 130, skip);
    if (hit && dryLine(f.from, hit.at)) { net.commit([f.from, hit.at], 1, WIDTH[1]); record([f.from, hit.at], 1); }
  }
  // busy junctions are carved out as tiny squares, with a well, a fountain or a tree
  {
    const ranks = (v: number) => net.incident[v].filter((e) => !net.edges[e].dead).map((e) => net.edges[e].rank);
    const radius = ground.reduce((sum, p) => sum + dist(p, inp.ctr), 0) / (ground.length || 1);
    const taken: Pt[][] = squares.map((q) => q);
    const cands: { v: number; score: number }[] = [];
    for (let v = 0; v < net.nodes.length && v < 4000; v++) {
      const rs = ranks(v), strong = rs.filter((r) => r <= 1).length, p = net.nodes[v], d = dist(p, inp.ctr);
      if (rs.length < 3 || strong < 2 || (rs.length < 4 && strong < 3 && rs.filter((r) => r === 0).length < 1)) continue;
      if (d < radius * 0.12 || d > radius * 0.72 || !inp.inGround(p) || inp.wet(p) || inp.zones.some((z) => z.zone.has(p[0], p[1]))) continue;
      cands.push({ v, score: rs.length * 10 + rs.filter((r) => r === 0).length * 5 + hash2(v, 3, S) * 4 });
    }
    cands.sort((a, b) => b.score - a.score || a.v - b.v);
    const want = inp.density > 0.55 ? 3 : 2, picked: Pt[] = [];
    for (const { v } of cands) {
      if (picked.length >= want) break;
      const p = net.nodes[v];
      if (picked.some((q) => dist(p, q) < 55) || taken.some((q) => inPoly(q, p[0], p[1]) || edgeDist(q, p[0], p[1]) < 20)) continue;
      const ring = smallSquare(p, 7 + hash2(v, 4, S) * 4, S + v, hash2(v, 6, S) * 3);
      if (ring.some((q) => inp.wet(q) || !inp.inGround(q) || inp.zones.some((z) => z.zone.has(q[0], q[1])))) continue;
      const kind = hash2(v, 5, S) < 0.4 ? "tree" : "well";
      net.commit(ring, 1, 1.2, true);
      junctions.push({ kind: "junction", points: ring, centre: { kind, x: f1(p[0]), y: f1(p[1]), r: kind === "well" ? 2.2 : 3 } });
      picked.push(p); squares.push(ring); squareRegions.push({ s: ring, has: (q: Pt) => inPoly(ring, q[0], q[1]) });
    }
  }

  // A ring that touches nothing (an inner wall that does not reach the wall, a landmark's ground) is joined to the rest by a short lane, so that the blocks round it are whole.
  for (let round = 0; round < 10; round++) {
    const root = Array.from({ length: net.nodes.length }, (_, i) => i), find = (i: number): number => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
    for (const e of net.edges) if (!e.dead) root[find(e.a)] = find(e.b);
    const main = find(0), loose = net.edges.find((e) => !e.dead && find(e.a) !== main);
    if (!loose) break;
    const comp = find(loose.a);
    let best: { from: Pt; to: Pt; d: number } | null = null;
    for (let i = 0; i < net.nodes.length; i += 1) {
      if (find(i) !== comp || !net.incident[i].length) continue;
      const hit = net.nearestEdge(net.nodes[i], 240, (e) => find(net.edges[e].a) !== main);
      if (!hit || (best && hit.d >= best.d)) continue;
      // a joining lane never runs over water
      const A = net.nodes[i], B = hit.at, steps = Math.max(1, Math.ceil(hit.d / 3));
      let dryWay = true;
      for (let t = 1; t < steps && dryWay; t++) { const q: Pt = [A[0] + (B[0] - A[0]) * t / steps, A[1] + (B[1] - A[1]) * t / steps]; if (inp.wet(q) || !inp.inGround(q)) dryWay = false; }
      if (dryWay) best = { from: A, to: B, d: hit.d };
    }
    if (!best) { for (const e of net.edges) if (!e.dead && find(e.a) === comp) e.dead = true; continue; }
    net.commit([best.from, best.to], 2, WIDTH[2]); record([best.from, best.to], 2);
  }
  // an inner wall is never crossed by a block (a block that would be is cut by a lane, or left out)
  const wallBoxes = inp.inner.map((w) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of w.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { w, x0, y0, x1, y1 }; });
  const crossesWall = (poly: Pt[]) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (const b of wallBoxes) {
      if (b.x1 < x0 || b.x0 > x1 || b.y1 < y0 || b.y0 > y1) continue;
      const pts = b.w.points;
      for (let i = 0; i < pts.length; i++) {
        const p0 = pts[i];
        // only the stretch of the wall that is within the block's box can touch it
        if (p0[0] < x0 - 14 || p0[0] > x1 + 14 || p0[1] < y0 - 14 || p0[1] > y1 + 14) continue;
        if (inPoly(poly, p0[0], p0[1])) return true;
        if (!b.w.closed && i === pts.length - 1) break;
        const q = pts[(i + 1) % pts.length];
        for (let k = 0; k < poly.length; k++) if (segX(poly[k], poly[(k + 1) % poly.length], p0, q)) return true;
      }
    }
    return false;
  };
  // The block of a face, pulled back from its streets: null where it is not ground to build on, "bad" where it could not be (it holds another ring, or folds over itself).
  const seen = new Map<string, Face | null | "bad">();
  const blockOf = (raw: { pts: Pt[]; es: number[] }): Face | null | "bad" => {
    // a face that no lane has touched is read once, not once a round
    const id = raw.es.join(",");
    const hit = seen.get(id);
    if (hit !== undefined) return hit;
    const got = readBlock(raw);
    seen.set(id, got);
    return got;
  };
  const readBlock = (raw: { pts: Pt[]; es: number[] }): Face | null | "bad" => {
    const a0 = signedArea(raw.pts);
    if (a0 < 14) return null;
    // a street that joins a ring to the rest runs along both sides of the same face: the face holds another ring
    if (new Set(raw.es).size !== raw.es.length) return a0 > 500 ? "bad" : null;
    const kinds = raw.es.map((e) => net.edges[e].rank), widths = raw.es.map((e) => net.edges[e].width);
    const simple = simplify(raw.pts, kinds, widths);
    const c = centroidIn(simple.pts);
    if (!inp.inGround(c) || inp.wet(c) || squareRegions.some((q) => q.has(c)) || inp.zones.some((z) => z.zone.has(c[0], c[1])) || inp.gateZones.some((z) => z.zone.has(c[0], c[1]))) return null;
    const pull = simple.kinds.map((k, i) => (k === 3 ? simple.widths[i] / 2 + 0.9 : k === 4 ? simple.widths[i] / 2 + 1.1 : simple.widths[i] / 2 + KERB));
    const poly = insetPoly(simple.pts, pull) ?? insetPoly(simple.pts, pull.map((d) => d * 0.5));
    if (!poly || crossesWall(poly)) return "bad";
    const area = signedArea(poly);
    if (area < 22) return null;
    return { poly: poly.map(round1), kinds: simple.kinds, area, key: Math.round(c[0] / 5) * 1031 + Math.round(c[1] / 5), outline: simple.kinds.includes(3) };
  };
  // lanes split blocks that are too big, or that cannot be read as one block (a ring of wall round another)
  for (let round = 0; round < 5; round++) {
    let added = 0;
    for (const f of net.faces()) {
      const a0 = signedArea(f.pts);
      const scale = inp.split ? inp.split(centreOf(f.pts)) : 1;
      if (a0 < 500 * scale) continue;
      const blk = blockOf(f);
      if (blk === null || (blk !== "bad" && a0 < 950 * scale)) continue;
      const lane = splitLane(f.pts);
      if (!lane) continue;
      // a lane is never laid over water
      let dryLane = true;
      for (let k = 1; k < lane.length && dryLane; k++) {
        const steps = Math.max(1, Math.ceil(dist(lane[k - 1], lane[k]) / 3));
        for (let t = 0; t <= steps && dryLane; t++) { const q = lerp(lane[k - 1], lane[k], t / steps); if (inp.wet(q)) dryLane = false; }
      }
      if (!dryLane) continue;
      net.commit(lane, 2, WIDTH[2]); record(lane, 2);
      added++;
      if (streets.length > 1600) break;
    }
    if (!added) break;
  }
  const faces: Face[] = [], pockets: Pocket[] = [];
  for (const raw of net.faces()) {
    const f = blockOf(raw);
    if (f && f !== "bad") { faces.push(f); continue; }
    // a face too small for a house is a nook: a tiny garden with a tree, or a well
    if (f !== null || pockets.length >= 60) continue;
    const a0 = signedArea(raw.pts);
    if (a0 < 9 || a0 > 420 || new Set(raw.es).size !== raw.es.length) continue;
    let per = 0;
    for (let i = 0; i < raw.pts.length; i++) per += dist(raw.pts[i], raw.pts[(i + 1) % raw.pts.length]);
    if (a0 / (per * per) < 0.03) continue;
    const c = centroidIn(raw.pts);
    if (!inp.inGround(c) || inp.wet(c) || squareRegions.some((q) => q.has(c)) || inp.zones.some((z) => z.zone.has(c[0], c[1])) || inp.gateZones.some((z) => z.zone.has(c[0], c[1])) || crossesWall(raw.pts)) continue;
    const poly = insetPoly(raw.pts, raw.es.map((e) => net.edges[e].width / 2 + 0.5));
    if (!poly) continue;
    pockets.push({ poly: poly.map(round1), at: round1(c), kind: hash2(Math.round(c[0]), Math.round(c[1]), S) < 0.35 ? "well" : "tree" });
  }
  // no street is drawn across a square: the pieces inside are left out
  const polys = squares, boxes = polys.map(boxOfPoly);
  const trimmed: Street[] = [];
  for (const st of streets) for (const piece of outsideSquares(st.points, polys, boxes)) trimmed.push({ ...st, points: piece });
  const outSquares: Square[] = [...(inp.plaza ? [{ kind: "market" as const, points: inp.plaza }] : []), ...inp.gateSquares.map((points) => ({ kind: "gate" as const, points })),
    ...inp.forecourts.map((f) => ({ kind: "forecourt" as const, points: f.points, of: f.of })), ...junctions];
  return { streets: trimmed, faces, squares: outSquares, pockets };
}

/** A line lengthened at each end up to `reach` px to the first street it meets, so a grid line that stops a few px short of another still joins it. */
function reachEnds(net: Net, line: Pt[], reach: number): Pt[] {
  const out = line.slice();
  const first = line[0], second = line[1], last = line[line.length - 1], before = line[line.length - 2];
  const push = (from: Pt, toward: Pt, front: boolean) => {
    const l = dist(from, toward) || 1, far: Pt = [from[0] + ((from[0] - toward[0]) / l) * reach, from[1] + ((from[1] - toward[1]) / l) * reach], x = net.firstCross(from, far);
    if (x) { if (front) out.unshift(x.at); else out.push(x.at); }
  };
  push(first, second, true);
  push(last, before, false);
  return out;
}

/** A street grown from a point: it sets off at `bearing` in steps of about 8 px, wanders a little, and ends where it meets a street (joining it), the wall, water, a landmark or a square. Null if it comes to nothing. */
function growSide(net: Net, start: Pt, bearing: number, key: number, S: number, gen: number, blocked: (p: Pt) => boolean, allow?: (p: Pt) => boolean): Pt[] | null {
  const STEP = 8, MAX = gen === 0 ? 36 : 24;
  const s0 = net.attach(start, 4, 2.5), origin = net.nodes[s0];
  const pts: Pt[] = [origin];
  let p = origin, a = bearing, end: Pt | null = null, stopped = "";
  for (let step = 1; step <= MAX; step++) {
    a += (hash2(key, step, S + 3) - 0.5) * 0.3 + (fbm(p[0] / 40, p[1] / 40, S + 5) - 0.5) * 0.12;
    a = Math.max(bearing - 0.5, Math.min(bearing + 0.5, a));
    const q: Pt = [p[0] + Math.cos(a) * STEP, p[1] + Math.sin(a) * STEP];
    const x = net.firstCross(p, q, step <= 2 ? s0 : -1);
    if (x) { end = x.at; stopped = "join"; break; }
    if (step >= 3) {
      const near = net.nearestEdge(q, 9, (e) => step < 7 && (net.edges[e].a === s0 || net.edges[e].b === s0));
      if (near) {
        const ahead = (near.at[0] - p[0]) * Math.cos(a) + (near.at[1] - p[1]) * Math.sin(a);
        if (ahead > 2) { end = near.at; stopped = "join"; break; }
      }
    }
    if (blocked(q) || (allow && !allow(q))) { stopped = "blocked"; break; }
    pts.push(q); p = q;
  }
  const length = pathLength(pts) + (end ? dist(p, end) : 0);
  if (end) pts.push(end);
  if (stopped === "join") return length >= 14 ? pts : null;
  // one that runs out against water or a landmark is kept if it is long enough to be a quay street
  return stopped === "blocked" && length >= 42 ? pts : null;
}

/** The wall pulled inward by `d`, cut where it would leave the ground or run into water or a landmark. */
function laneInside(ground: Pt[], d: number, inp: NetIn): Pt[][] {
  const n = ground.length, pts: Pt[] = [];
  const thin: Pt[] = [];
  for (const p of ground) if (!thin.length || dist(p, thin[thin.length - 1]) >= 8) thin.push(p);
  const m = thin.length;
  if (m < 6 || n < 6) return [];
  for (let i = 0; i < m; i++) {
    const a = thin[(i - 1 + m) % m], b = thin[(i + 1) % m], tx = b[0] - a[0], ty = b[1] - a[1], L = Math.hypot(tx, ty) || 1;
    pts.push([thin[i][0] + (ty / L) * d, thin[i][1] - (tx / L) * d]);
  }
  // pick the side that lies inside
  const flipped = pts.map((p, i): Pt => [2 * thin[i][0] - p[0], 2 * thin[i][1] - p[1]]);
  const okCount = (list: Pt[]) => list.filter((p) => inPoly(ground, p[0], p[1])).length;
  const lane = okCount(flipped) > okCount(pts) ? flipped : pts;
  const good = lane.map((p) => {
    if (!inPoly(ground, p[0], p[1]) || inp.wet(p) || inp.zones.some((z) => z.zone.has(p[0], p[1]))) return false;
    for (let k = 0; k < m; k++) if (distSeg(p, thin[k], thin[(k + 1) % m]) < d * 0.72) return false;
    return true;
  });
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  lane.forEach((p, i) => { if (good[i]) cur.push(p); else { if (cur.length > 2) runs.push(cur); cur = []; } });
  if (cur.length > 2) { if (runs.length && good[0]) runs[0] = [...cur, ...runs[0]]; else runs.push(cur); }
  return runs.map((r) => chaikin(r, 1));
}

function distSeg(p: Pt, a: Pt, b: Pt) {
  const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L));
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
}

const centreOf = (pts: Pt[]): Pt => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
/** A lane across a long block: through the middle of its long axis, along its short one, between two of its sides. Null where it would be short. */
function splitLane(poly: Pt[]): Pt[] | null {
  const n = poly.length;
  let cx = 0, cy = 0;
  for (const p of poly) { cx += p[0]; cy += p[1]; }
  cx /= n; cy /= n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of poly) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // the chord across the short axis at the middle of the long one; if that finds nothing, nearer the ends, then across the long axis
  for (const turn of [0, Math.PI / 2]) for (const frac of [0.5, 0.36, 0.64, 0.24, 0.76]) {
    const long: Pt = [Math.cos(th + turn), Math.sin(th + turn)], short: Pt = [-long[1], long[0]];
    let lo = Infinity, hi = -Infinity;
    for (const p of poly) { const u = (p[0] - cx) * long[0] + (p[1] - cy) * long[1]; lo = Math.min(lo, u); hi = Math.max(hi, u); }
    const mid = lo + (hi - lo) * frac, base: Pt = [cx + long[0] * mid, cy + long[1] * mid];
    const ts: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], sx = b[0] - a[0], sy = b[1] - a[1], den = cross2(short, [sx, sy]);
      if (Math.abs(den) < 1e-9) continue;
      const t = cross2([a[0] - base[0], a[1] - base[1]], [sx, sy]) / den, u = cross2([a[0] - base[0], a[1] - base[1]], short) / den;
      if (u >= 0 && u < 1) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    let best: [number, number] | null = null;
    for (let i = 0; i + 1 < ts.length; i += 2) if (!best || ts[i + 1] - ts[i] > best[1] - best[0]) best = [ts[i], ts[i + 1]];
    if (!best || best[1] - best[0] < 15) continue;
    const a: Pt = [base[0] + short[0] * best[0], base[1] + short[1] * best[0]], b: Pt = [base[0] + short[0] * best[1], base[1] + short[1] * best[1]];
    // a slight bend, so the lane is not ruled
    const mp: Pt = [(a[0] + b[0]) / 2 + long[0] * 2.4, (a[1] + b[1]) / 2 + long[1] * 2.4];
    return [a, mp, b];
  }
  return null;
}

const centroidIn = (poly: Pt[]): Pt => {
  let cx = 0, cy = 0;
  for (const p of poly) { cx += p[0]; cy += p[1]; }
  const c: Pt = [cx / poly.length, cy / poly.length];
  if (inPoly(poly, c[0], c[1])) return c;
  // not inside (a bent block): the middle of its widest chord through the mean
  for (let k = 0; k < poly.length; k++) {
    const m = lerp(poly[k], poly[(k + 2) % poly.length], 0.5);
    if (inPoly(poly, m[0], m[1])) return m;
  }
  return c;
};

/** Removes corners that lie on a straight run between two sides of the same kind. */
function simplify(pts: Pt[], kinds: number[], widths: number[]): { pts: Pt[]; kinds: number[]; widths: number[] } {
  let P = pts.slice(), K = kinds.slice(), Wd = widths.slice();
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < P.length && P.length > 3; i++) {
      const n = P.length, prev = (i - 1 + n) % n;
      // vertex i joins edge prev (P[prev]->P[i]) and edge i
      if (K[prev] !== K[i] || Math.abs(Wd[prev] - Wd[i]) > 0.01) continue;
      if (distSeg(P[i], P[prev], P[(i + 1) % n]) > 0.7) continue;
      P.splice(i, 1); K.splice(i, 1); Wd.splice(i, 1);
      // the edge now starting at `prev` is the one that started at i: keep its kind, which equals the removed one
      changed = true; i--;
    }
    if (!changed) break;
  }
  return { pts: P, kinds: K, widths: Wd };
}

/** The polygon with every side moved inward by its own distance; corners are mitred. Null where it folds over or crosses itself. */
export function insetPoly(pts: Pt[], d: number[]): Pt[] | null {
  const n = pts.length, orient = signedArea(pts) > 0 ? 1 : -1;
  const u: Pt[] = [], nrm: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], l = dist(a, b);
    if (l < 1e-6) return null;
    u.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
    nrm.push(orient > 0 ? [-u[i][1], u[i][0]] : [u[i][1], -u[i][0]]);
  }
  const out: Pt[] = [], dmax = Math.max(...d);
  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n, A: Pt = [nrm[p][0] * d[p], nrm[p][1] * d[p]], B: Pt = [nrm[i][0] * d[i], nrm[i][1] * d[i]], cr = cross2(u[p], u[i]);
    let q: Pt;
    if (Math.abs(cr) > 0.1) {
      const t = cross2([B[0] - A[0], B[1] - A[1]], u[i]) / cr;
      q = [pts[i][0] + A[0] + t * u[p][0], pts[i][1] + A[1] + t * u[p][1]];
      const away = dist(q, pts[i]);
      if (away > dmax * 3.5) { const k = (dmax * 3.5) / away; q = [pts[i][0] + (q[0] - pts[i][0]) * k, pts[i][1] + (q[1] - pts[i][1]) * k]; }
    } else q = [pts[i][0] + (A[0] + B[0]) / 2, pts[i][1] + (A[1] + B[1]) / 2];
    out.push(q);
  }
  for (let i = 0; i < n; i++) { const a = out[i], b = out[(i + 1) % n]; if ((b[0] - a[0]) * u[i][0] + (b[1] - a[1]) * u[i][1] <= 0.05) return null; }
  if (signedArea(out) * orient <= 4) return null;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segX(out[i], out[(i + 1) % n], out[j], out[(j + 1) % n])) return null;
  }
  // every new corner lies inside the old block and no nearer to its sides than the least that was asked
  const least = Math.min(...d) * 0.55;
  for (const q of out) {
    if (!inPoly(pts, q[0], q[1])) return null;
    for (let i = 0; i < n; i++) if (distSeg(q, pts[i], pts[(i + 1) % n]) < least) return null;
  }
  return orient > 0 ? out : out.reverse();
}

export { f1 };
