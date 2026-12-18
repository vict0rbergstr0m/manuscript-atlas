import { W, dist, f1, round1, segDist, type Pt } from "./geometry";
import { Heap } from "./heap";
import { cellsPath, cellsWhere, finder, type Mesh } from "./mesh";
import { fbm, hash2, rng } from "./noise";
import { HILL_VARIANTS, hillIcon, hillWidth, peakIcon, peakWidth, peaksOfClass, type PeakClass } from "../map-style/peaks";

/** Ground above this, where mountains lend height, is peak country; above FOOT is hill country. */
const HIGH = 0.62, FOOT = 0.5;
/** How far apart neighbouring glyphs stand, as a share of their width: peaks overlap (about 60%, so a range reads as one body), hills only touch. */
const PEAK_APART = 0.62, HILL_APART = 0.95;
/** Ground higher than this keeps snow on its tallest peaks. */
const SNOW_LINE = 0.82;
/** Glyphs keep this far from a river's line, so rivers run through valleys. */
export const RIVER_CLEAR = 6;

export type Relief = {
  glyphs: [number, number, string, number][];
  /** Ridge lines (px), smoothed; the longest of each range first, its spur after. */
  spines: Pt[][];
  /** Cells that face away from the light (dark) and towards it (light), more strongly with each entry. */
  shade: { dark: string[]; light: string[] };
};

export type Ground = {
  mesh: Mesh; seed: number;
  /** Elevation per cell, and the share of it that mountains lend. */ e: Float32Array; mt: Float32Array;
  fw: Float32Array; /** Marsh weight; the woods put dead trees where it is high. */ mw?: Float32Array; water: Uint8Array; blocked: Uint8Array; onRoad: Uint8Array;
  rivers: Pt[][];
  /** Elevation at a point, smoothed over the cell and its neighbours. */ elevation: (x: number, y: number) => number;
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The connected groups of cells for which `has` holds, by mesh adjacency. */
export function groups(mesh: Mesh, has: (c: number) => boolean) {
  const label = new Int32Array(mesh.n).fill(-1), out: number[][] = [];
  for (let s = 0; s < mesh.n; s++) {
    if (label[s] >= 0 || !has(s)) continue;
    const list = [s];
    label[s] = out.length;
    for (let i = 0; i < list.length; i++) for (const m of mesh.nb[list[i]]) if (label[m] < 0 && has(m)) { label[m] = out.length; list.push(m); }
    out.push(list);
  }
  return out;
}

/** Hops from the sources to every reachable member cell, -1 elsewhere. */
function hops(mesh: Mesh, sources: number[], member: (c: number) => boolean) {
  const d = new Int32Array(mesh.n).fill(-1), queue = [...sources];
  for (const s of sources) d[s] = 0;
  for (let i = 0; i < queue.length; i++) for (const m of mesh.nb[queue[i]]) if (d[m] < 0 && member(m)) { d[m] = d[queue[i]] + 1; queue.push(m); }
  return { d, queue };
}

/** The cheapest way over member cells, which prefers the highest ground. */
function ridgePath(mesh: Mesh, e: Float32Array, from: number, to: number, member: (c: number) => boolean) {
  const { pts, nb, n } = mesh, D = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), q = new Heap();
  D[from] = 0; q.push(0, from);
  while (q.size) {
    const c = q.pop();
    if (c === to) break;
    for (const m of nb[c]) {
      if (!member(m)) continue;
      const nd = D[c] + Math.hypot(pts[m][0] - pts[c][0], pts[m][1] - pts[c][1]) * Math.max(0.05, 1.3 - e[m]) ** 2;
      if (nd < D[m]) { D[m] = nd; prev[m] = c; q.push(nd, m); }
    }
  }
  if (!Number.isFinite(D[to])) return [];
  const path: number[] = [];
  for (let c = to; c !== -1; c = prev[c]) path.push(c);
  return path.reverse();
}

/** Corner-cutting: each pass rounds the line, keeping its ends. */
function chaikin(line: Pt[], times: number) {
  for (let t = 0; t < times; t++) {
    const next: Pt[] = [line[0]];
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    line = [...next, line[line.length - 1]];
  }
  return line;
}

const smooth = (cells: number[], pts: Pt[]) => {
  const line = cells.map((c) => pts[c]);
  // One averaging pass first takes the mesh's zigzag out.
  const soft = line.map((p, i): Pt => i && i < line.length - 1 ? [(line[i - 1][0] + 2 * p[0] + line[i + 1][0]) / 4, (line[i - 1][1] + 2 * p[1] + line[i + 1][1]) / 4] : p);
  return chaikin(soft, 2);
};

const length = (line: Pt[]) => line.reduce((s, p, i) => s + (i ? dist(p, line[i - 1]) : 0), 0);

/** A range's backbone: the longest run of high ground, held to its highest cells, with one spur off its top if there is room. */
function spinesOf(mesh: Mesh, e: Float32Array, cells: number[], member: (c: number) => boolean) {
  const top = cells.reduce((a, b) => (e[b] > e[a] ? b : a));
  const far = (from: number[]) => { const { d, queue } = hops(mesh, from, member); return queue.reduce((a, b) => (d[b] > d[a] ? b : a)); };
  const a = far([top]), b = far([a]);
  const path = ridgePath(mesh, e, a, b, member);
  if (path.length < 3) return [];
  const spine = smooth(path, mesh.pts), out = [spine];
  if (length(spine) < 120) return out;
  // The spur leaves the spine's highest point for the cell farthest from the spine.
  const on = new Set(path), { d, queue } = hops(mesh, path, member), tip = queue.reduce((x, y) => (d[y] > d[x] ? y : x));
  if (d[tip] < 4) return out;
  const peak = path.reduce((x, y) => (e[y] > e[x] ? y : x));
  const way = ridgePath(mesh, e, peak, tip, member);
  let k = 0;
  while (k + 1 < way.length && on.has(way[k + 1])) k++;
  const spur = way.slice(k);
  if (spur.length >= 3) { const line = smooth(spur, mesh.pts); if (length(line) >= 40) out.push(line); }
  return out;
}

/** Segments of lines in coarse buckets, to ask how near a point is to any of them. */
export function nearLines(lines: Pt[][], within: number) {
  const size = 24, key = (gx: number, gy: number) => gx * 4096 + gy, buckets = new Map<number, [Pt, Pt][]>();
  for (const line of lines) for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const x0 = Math.floor((Math.min(a[0], b[0]) - within) / size), x1 = Math.floor((Math.max(a[0], b[0]) + within) / size);
    const y0 = Math.floor((Math.min(a[1], b[1]) - within) / size), y1 = Math.floor((Math.max(a[1], b[1]) + within) / size);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) { const list = buckets.get(key(gx, gy)); if (list) list.push([a, b]); else buckets.set(key(gx, gy), [[a, b]]); }
  }
  return (x: number, y: number) => (buckets.get(key(Math.floor(x / size), Math.floor(y / size))) ?? []).some(([a, b]) => segDist(x, y, a[0], a[1], b[0], b[1]) < within);
}

/** Points that keep apart by the mean of their two radii, which vary with place. */
export function scatter(width: number, height: number, widest: number) {
  const cell = 6, cols = Math.ceil(width / cell), span = Math.ceil(widest / cell);
  const xs: number[] = [], ys: number[] = [], rs: number[] = [], grid = new Map<number, number[]>();
  const at = (v: number) => Math.floor(v / cell);
  return {
    xs, ys, rs, height,
    free(x: number, y: number, r: number, k = 1) {
      for (let gy = at(y) - span; gy <= at(y) + span; gy++) for (let gx = at(x) - span; gx <= at(x) + span; gx++)
        for (const i of grid.get(gy * cols + gx) ?? []) if (Math.hypot(x - xs[i], y - ys[i]) < k * (r + rs[i]) / 2) return false;
      return true;
    },
    add(x: number, y: number, r: number) {
      const i = xs.length, key = at(y) * cols + at(x);
      xs.push(x); ys.push(y); rs.push(r);
      const list = grid.get(key);
      if (list) list.push(i); else grid.set(key, [i]);
      return i;
    },
  };
}

/** Bridson's sampling from the active points outwards: each tries a few spots one to two radii away. `probe` gives the scale a spot would have, or null if nothing may stand there. */
export function grow(set: ReturnType<typeof scatter>, active: number[], R: () => number, gap: number, probe: (x: number, y: number) => number | null, made: (x: number, y: number, scale: number) => void) {
  while (active.length) {
    const k = Math.floor(R() * active.length), i = active[k];
    let hit = false;
    for (let t = 0; t < 14 && !hit; t++) {
      const a = R() * Math.PI * 2, d = set.rs[i] * (1 + R()), x = set.xs[i] + Math.cos(a) * d, y = set.ys[i] + Math.sin(a) * d;
      if (x < 8 || y < 8 || x > W - 8 || y > set.height - 8) continue;
      const scale = probe(x, y);
      if (scale === null || !set.free(x, y, gap * scale)) continue;
      active.push(set.add(x, y, gap * scale)); made(x, y, scale); hit = true;
    }
    if (!hit) { active[k] = active[active.length - 1]; active.pop(); }
  }
}

/** Light from the north-west: cells whose ground rises towards the south-east catch it, the others fall into shade. */
function hillshade(g: Ground) {
  const { mesh, e, water } = g, strength = new Float32Array(mesh.n);
  for (let i = 0; i < mesh.n; i++) {
    if (water[i] || e[i] < 0.45) continue;
    let xx = 0, yy = 0, xy = 0, xe = 0, ye = 0;
    for (const j of mesh.nb[i]) {
      const dx = mesh.pts[j][0] - mesh.pts[i][0], dy = mesh.pts[j][1] - mesh.pts[i][1], de = e[j] - e[i];
      xx += dx * dx; yy += dy * dy; xy += dx * dy; xe += dx * de; ye += dy * de;
    }
    const det = xx * yy - xy * xy;
    if (det < 1e-6) continue;
    const gx = (xe * yy - ye * xy) / det, gy = (ye * xx - xe * xy) / det;
    strength[i] = (60 * (gx + gy)) / Math.SQRT2;
  }
  const steps = [0.14, 0.32];
  return {
    dark: steps.map((t) => cellsPath(mesh, cellsWhere(mesh.n, (i) => strength[i] <= -t))),
    light: steps.map((t) => cellsPath(mesh, cellsWhere(mesh.n, (i) => strength[i] >= t))),
  };
}

/** Mountains and hills as the map's relief: ridges first, peaks strung along them, hills fading out from their feet, and the ground shaded. All of it comes from one seed. */
export function buildRelief(g: Ground): Relief {
  const { mesh, e, mt, fw, water, blocked, onRoad, seed, elevation } = g, { pts, height } = mesh, nearOpen = finder(mesh), nearPeak = finder(mesh);
  const glyphs: Relief["glyphs"] = [];
  const high = (c: number) => !water[c] && e[c] > HIGH && mt[c] > 0.25;
  const nearRiver = nearLines(g.rivers, RIVER_CLEAR);
  const open = (x: number, y: number) => { const c = nearOpen(x, y); return !water[c] && !blocked[c] && !onRoad[c] && fw[c] <= 0.28 ? c : -1; };

  // The seed of a range or a stretch of hill country is where it is, not what came before it, so an edit elsewhere leaves it as it was.
  const placeRng = (x: number, y: number, k: number) => rng(Math.floor(hash2(Math.round(x), Math.round(y), seed + k) * 2147483646) + 1);

  // ridges, one range per connected stretch of high ground
  const ranges = groups(mesh, high), spines: Pt[][] = [], reach: number[] = [], rangeLines: Pt[][][] = [];
  for (const cells of ranges) {
    const lines = cells.length > 3 ? spinesOf(mesh, e, cells, high) : [];
    // How far from its ridge the range spreads, which sets how fast glyphs shrink outwards.
    const far = Math.max(12, ...cells.map((c) => Math.min(...lines.map((line) => Math.min(...line.map((p) => Math.hypot(p[0] - pts[c][0], p[1] - pts[c][1])))), Infinity)).filter(Number.isFinite));
    for (const line of lines) { spines.push(line); reach.push(far); }
    rangeLines.push(lines);
  }
  const awayFromSpine = (x: number, y: number) => {
    let t = spines.length ? 1 : 0.5;
    spines.forEach((line, k) => { for (let i = 0; i + 1 < line.length; i++) t = Math.min(t, segDist(x, y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) / reach[k]); });
    return clamp(t, 0, 1);
  };

  // peaks: the biggest on the spine, smaller to either side, foothills at the edge of the range, and snow on the highest
  const peaks = scatter(W, height, 40);
  type Spec = { r: number; icon: string; scale: number };
  const peakSpec = (x: number, y: number): Spec | null => {
    const c = nearPeak(x, y);
    if (!high(c) || blocked[c] || onRoad[c] || (fw[c] > 0.28 && e[c] < 0.68) || nearRiver(x, y)) return null;
    const ev = elevation(x, y), kx = Math.round(x * 10), ky = Math.round(y * 10);
    const strength = 0.55 * (1 - awayFromSpine(x, y)) + 0.45 * clamp((ev - HIGH) / 0.28, 0, 1) + (hash2(kx, ky, seed + 5) - 0.5) * 0.24;
    const cls: PeakClass = strength > 0.62 ? 2 : strength > 0.36 ? 1 : 0, snow = cls > 0 && ev > SNOW_LINE;
    const list = peaksOfClass(cls, snow), n = list[Math.floor(hash2(kx, ky, seed + 1) * list.length)];
    const scale = (0.85 + 0.3 * hash2(kx, ky, seed + 6)) * (cls === 0 ? 1 : 0.95 + 0.1 * clamp((ev - HIGH) / 0.25, 0, 1));
    return { r: PEAK_APART * peakWidth(n) * scale, icon: peakIcon(n, snow), scale };
  };
  // `grow` asks for a scale and then reports the spot it made: the spec of the last spot probed is the one that was made.
  let last: Spec | null = null;
  const probePeak = (x: number, y: number) => (last = peakSpec(x, y))?.r ?? null;
  const putPeak = (x: number, y: number) => { if (last) glyphs.push([x, y, last.icon, last.scale]); };
  const rangePeaks: number[][] = [];
  ranges.forEach((cells, k) => {
    const mine: number[] = [], first = peaks.xs.length, top = cells.reduce((a, b) => (e[b] > e[a] ? b : a)), R = placeRng(pts[top][0], pts[top][1], 40);
    const place = (x: number, y: number) => {
      const spec = peakSpec(x, y);
      if (!spec || !peaks.free(x, y, spec.r)) return spec ? spec.r : 6;
      last = spec; mine.push(peaks.add(x, y, spec.r)); putPeak(x, y);
      return spec.r;
    };
    for (const line of rangeLines[k]) {
      // Peaks at an even step along the ridge, so it never breaks.
      let into = 0;
      for (let i = 0; i + 1 < line.length; i++) {
        const len = dist(line[i], line[i + 1]);
        while (into <= len) into += place(line[i][0] + ((line[i + 1][0] - line[i][0]) * into) / len, line[i][1] + ((line[i + 1][1] - line[i][1]) * into) / len) * 0.95;
        into -= len;
      }
    }
    // A range with no ridge (a few cells) still gets a peak at its top.
    place(pts[top][0], pts[top][1]);
    grow(peaks, mine, R, 1, probePeak, (x, y) => { putPeak(x, y); });
    rangePeaks.push(Array.from({ length: peaks.xs.length - first }, (_, i) => first + i));
  });

  // hills: from the feet of the ranges outwards, and over hill country of their own, smaller towards the edge
  const hillScale = (x: number, y: number) => {
    const c = open(x, y), ev = c < 0 ? 0 : elevation(x, y);
    if (c < 0 || high(c) || nearRiver(x, y) || ev <= 0.42) return null;
    if (ev > FOOT) return clamp(0.6 + (ev - FOOT) * 2.4, 0.55, 1.05);
    // A few small hills past the foot, where noise says so, so a range fades rather than stops.
    return fbm(x / 35, y / 35, seed + 21) > 0.58 ? 0.5 : null;
  };
  const hills = scatter(W, height, 40);
  const hillOf = (x: number, y: number) => Math.floor(hash2(Math.round(x * 10), Math.round(y * 10), seed + 2) * HILL_VARIANTS);
  let lastHill = 0;
  const probeHill = (x: number, y: number) => { const s = hillScale(x, y); if (s === null) return null; lastHill = s; return HILL_APART * hillWidth(hillOf(x, y)) * s; };
  const pushHill = (x: number, y: number) => glyphs.push([x, y, hillIcon(hillOf(x, y)), lastHill]);
  peaks.xs.forEach((x, i) => { hills.add(x, peaks.ys[i], peaks.rs[i]); });
  const seedHill = (x: number, y: number, live: number[]) => {
    const r = probeHill(x, y);
    if (r !== null && hills.free(x, y, r)) { live.push(hills.add(x, y, r)); pushHill(x, y); }
  };
  // Hills grow from the peaks of each range, and from the highest cell of hill country that has no range in it.
  ranges.forEach((cells, k) => {
    const top = cells.reduce((a, b) => (e[b] > e[a] ? b : a));
    grow(hills, [...rangePeaks[k]], placeRng(pts[top][0], pts[top][1], 41), 1, probeHill, pushHill);
  });
  for (const cells of groups(mesh, (c) => !water[c] && e[c] > FOOT && !high(c))) {
    const top = cells.reduce((a, b) => (e[b] > e[a] ? b : a)), live: number[] = [];
    seedHill(pts[top][0], pts[top][1], live);
    grow(hills, live, placeRng(pts[top][0], pts[top][1], 42), 1, probeHill, pushHill);
  }

  return { glyphs: glyphs.map(([x, y, icon, s]): [number, number, string, number] => [f1(x), f1(y), icon, Math.round(s * 100) / 100]), spines: spines.map((line) => line.map(round1)), shade: hillshade(g) };
}
