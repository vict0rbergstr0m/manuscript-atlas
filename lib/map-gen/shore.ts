import { LIGHT } from "../map-style/palette";
import { chaikin, resample, ribbon, smooth, wobble } from "../map-style/hand";
import { f1, type Pt } from "./geometry";
import { fieldLines } from "./union";

/**
 * The water of a world, from its coast: how far every point of the sheet is from the shore (a grid, signed: positive on water), the ripple lines
 * that follow the coast out to sea, the coast as a hand-inked line, and the rivers as ribbons. It depends on the ground alone, so it is made once
 * per ground (see world.ts) and the painted base reads the distance grid (lib/map-style/wash.ts).
 */

/** How far from the shore the grid measures, in sheet px; a point further out is just this far. */
export const SHORE_RANGE = 64;

/**
 * The signed distance from each sample of a grid (`cols` x `rows`, `step` apart) to the nearest of `segs`, the shore's segments: positive where
 * `wet` says there is water, negative on land, and `SHORE_RANGE` either way beyond that reach. Each segment is spread over the samples near it,
 * so the work grows with the length of the coast, not the size of the sheet.
 */
export function shoreField(segs: readonly (readonly [Pt, Pt])[], wet: ArrayLike<number>, cols: number, rows: number, step: number, range = SHORE_RANGE): Float32Array {
  const count = cols * rows, near = new Float32Array(count).fill(range * range), reach = Math.ceil(range / step);
  for (const [[ax, ay], [bx, by]] of segs) {
    const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx) / step) - reach), c1 = Math.min(cols - 1, Math.ceil(Math.max(ax, bx) / step) + reach);
    const r0 = Math.max(0, Math.floor(Math.min(ay, by) / step) - reach), r1 = Math.min(rows - 1, Math.ceil(Math.max(ay, by) / step) + reach);
    for (let r = r0; r <= r1; r++) {
      const y = r * step - ay;
      for (let c = c0; c <= c1; c++) {
        const x = c * step - ax, t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
        const ex = x - dx * t, ey = y - dy * t, d2 = ex * ex + ey * ey, k = r * cols + c;
        if (d2 < near[k]) near[k] = d2;
      }
    }
  }
  const out = new Float32Array(count);
  for (let k = 0; k < count; k++) out[k] = wet[k] ? Math.sqrt(near[k]) : -Math.sqrt(near[k]);
  return out;
}

/** The biggest lake, as how far its middle is from its shore: a stretch of water that never gets deeper than this, and does not reach the sheet's edge, is a lake. */
const LAKE_REACH = 40;
/** Which samples are a lake's (1) and which the sea's or land (0): a body of water that does not touch the sheet's edge and has no point further than `LAKE_REACH` from its shore. */
export function lakeMask(shore: Float32Array, cols: number, rows: number): Uint8Array {
  const count = cols * rows, label = new Int32Array(count), mask = new Uint8Array(count), queue = new Int32Array(count);
  let next = 0;
  for (let start = 0; start < count; start++) {
    if (shore[start] <= 0 || label[start]) continue;
    const id = ++next;
    let head = 0, tail = 0, deepest = 0, edge = false;
    queue[tail++] = start; label[start] = id;
    while (head < tail) {
      const k = queue[head++], c = k % cols, r = (k - c) / cols;
      if (shore[k] > deepest) deepest = shore[k];
      if (c === 0 || r === 0 || c === cols - 1 || r === rows - 1) edge = true;
      for (const m of [c > 0 ? k - 1 : -1, c < cols - 1 ? k + 1 : -1, r > 0 ? k - cols : -1, r < rows - 1 ? k + cols : -1]) if (m >= 0 && shore[m] > 0 && !label[m]) { label[m] = id; queue[tail++] = m; }
    }
    if (!edge && deepest < LAKE_REACH) for (let i = 0; i < tail; i++) mask[queue[i]] = 1;
  }
  return mask;
}

/** The distance grid of a ground as the painted base and the ink need it. */
export type ShoreGrid = { step: number; cols: number; rows: number; shore: Float32Array; lake: Uint8Array };

/** The signed distance at (x, y), by interpolating the grid. */
export function shoreAt(g: Pick<ShoreGrid, "step" | "cols" | "rows" | "shore">, x: number, y: number): number {
  const gx = Math.max(0, Math.min(g.cols - 1, x / g.step)), gy = Math.max(0, Math.min(g.rows - 1, y / g.step));
  const c0 = gx | 0, r0 = gy | 0, c1 = c0 + 1 < g.cols ? c0 + 1 : c0, r1 = r0 + 1 < g.rows ? r0 + 1 : r0, fx = gx - c0, fy = gy - r0, s = g.shore;
  return (s[r0 * g.cols + c0] * (1 - fx) + s[r0 * g.cols + c1] * fx) * (1 - fy) + (s[r1 * g.cols + c0] * (1 - fx) + s[r1 * g.cols + c1] * fx) * fy;
}

/** Whether (x, y) is in a lake's water. */
export const lakeAt = (g: Pick<ShoreGrid, "step" | "cols" | "rows" | "lake">, x: number, y: number) =>
  g.lake[Math.round(Math.min(g.rows - 1, Math.max(0, y / g.step))) * g.cols + Math.round(Math.min(g.cols - 1, Math.max(0, x / g.step)))] === 1;

/** The way toward deeper water at (x, y), as a unit vector, or null where the grid is flat (far from any shore). */
export function seaward(g: Pick<ShoreGrid, "step" | "cols" | "rows" | "shore">, x: number, y: number, d = 2): Pt | null {
  const gx = shoreAt(g, x + d, y) - shoreAt(g, x - d, y), gy = shoreAt(g, x, y + d) - shoreAt(g, x, y - d), length = Math.hypot(gx, gy);
  return length < 1e-6 ? null : [gx / length, gy / length];
}

/** A line of ripples, `level` px from the shore: a wave of the water, drawn fainter the further it is out. */
export type Ripple = { points: Pt[]; closed: boolean; level: number };
/** How far from the shore each ripple runs, nearest first. A lake has only the first two. */
export const RIPPLE_LEVELS = [5, 10, 16, 23, 31] as const;
const LAKE_RIPPLES = 2;
/** Ripples shorter than this are dropped, closed (a ring) or not. */
const RIPPLE_MIN = { closed: 42, open: 30 };

const lengthOf = (points: Pt[], closed: boolean) => {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  if (closed && points.length > 1) total += Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]);
  return total;
};

/** Points about `spacing` apart along a line, closed or not (a closed one is not repeated at its end). */
const evenly = (points: Pt[], spacing: number, closed: boolean): Pt[] => {
  if (!closed) return resample(points, spacing);
  const run = resample([...points, points[0]], spacing);
  return run.length > 3 ? run.slice(0, -1) : run;
};

/**
 * The ripples of a distance grid: for each level, the contour of that distance on the water side, smoothed and given a slight wander. Lines that
 * run off the sheet are kept; bits too short to read are dropped. Lakes get the nearest levels only.
 */
export function ripplesOf(grid: ShoreGrid, seed: number, levels: readonly number[] = RIPPLE_LEVELS): Ripple[] {
  const { cols, rows, step, shore, lake } = grid, out: Ripple[] = [], field = new Float32Array(cols * rows);
  levels.forEach((level, index) => {
    for (let k = 0; k < field.length; k++) field[k] = shore[k] > 0 && !(lake[k] && index >= LAKE_RIPPLES) ? shore[k] - level : -1;
    for (const line of fieldLines(field, cols, rows, 0, 0, step)) {
      const closed = line.closed, base = closed ? line.pts.slice(0, -1) : line.pts;
      if (base.length < 3 || lengthOf(base, closed) < (closed ? RIPPLE_MIN.closed : RIPPLE_MIN.open)) continue;
      const even = evenly(chaikin(base, closed), 4.5, closed);
      // The further out, the less the line keeps to the coast's own turns.
      const points = wobble(even, 0.5 + index * 0.25, 1 / 34, seed + 61 + index, closed).map(([x, y]): Pt => [f1(x), f1(y)]);
      out.push({ points, closed, level });
    }
  });
  return out;
}

/** The coast as a pen draws it: the line, the weight it gains on shores away from the light, and the pale rim of beach inside it. */
export type InkCoast = { points: Pt[]; closed: boolean;
  /** Closed shapes that thicken the line on the runs that face away from the light, tapering to nothing at each end. */ shade: Pt[][];
  /** The line moved a little inland, for the pale rim. */ rim: Pt[] };

/** How far the shaded runs bulge out from the line at their widest, and how far the rim lies inland. */
const SHADE_WIDTH = 1.5, RIM_OFFSET = 1.9;

const smoothed = (values: number[], closed: boolean, radius: number) => values.map((_, i) => {
  let sum = 0, count = 0;
  for (let k = -radius; k <= radius; k++) {
    const j = closed ? (i + k + values.length) % values.length : i + k;
    if (j >= 0 && j < values.length) { sum += values[j]; count++; }
  }
  return sum / count;
});

/** The coast lines of a world, smoothed through their points and given a small wander, with the shade and rim worked out from which way the water lies. */
export function inkCoast(coast: readonly { points: Pt[]; closed: boolean }[], grid: ShoreGrid | ((x: number, y: number) => number), seed: number): InkCoast[] {
  // `grid` is a distance grid, or a function that is positive on water and negative on land (a city has no grid)
  const sideAt = typeof grid === "function" ? grid : (x: number, y: number) => shoreAt(grid, x, y);
  const lines: InkCoast[] = [];
  for (const { points: raw, closed } of coast) {
    if (raw.length < 3) continue;
    const points = wobble(smooth(raw, 3.5, closed), 0.9, 1 / 16, seed + 71, closed), n = points.length;
    // The water-ward unit normal at each point: the line's own normal, turned to the side the grid says is water.
    const side: number[] = [], normal: Pt[] = points.map((p, i) => {
      const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1, nx = dy / length, ny = -dx / length;
      side.push(sideAt(p[0] + nx * 2.5, p[1] + ny * 2.5) - sideAt(p[0] - nx * 2.5, p[1] - ny * 2.5));
      return [nx, ny];
    });
    // One chain can wind either way, but a short stretch of it cannot: the side is the sign of the sum over its neighbours.
    const vote = smoothed(side.map((v) => Math.sign(v)), closed, 5);
    const water = normal.map(([nx, ny], i): Pt => vote[i] >= 0 ? [nx, ny] : [-nx, -ny]);
    // Away from the light is where the line gains weight: the water-ward normal points down and to the right.
    const away = smoothed(water.map(([nx, ny]) => Math.max(0, Math.min(1, (-(nx * LIGHT[0] + ny * LIGHT[1]) - 0.2) / 0.8))), closed, 3);
    const shade: Pt[][] = [];
    let i = 0;
    while (i < n) {
      if (away[i] < 0.1) { i++; continue; }
      let j = i;
      while (j + 1 < n && away[j + 1] >= 0.1) j++;
      if (j - i >= 4) {
        const run = points.slice(i, j + 1), len = run.length;
        const edge = run.map(([x, y], k): Pt => { const t = Math.sin(Math.PI * (k / (len - 1))) ** 0.7, w = SHADE_WIDTH * away[i + k] * t; return [f1(x + water[i + k][0] * w), f1(y + water[i + k][1] * w)]; });
        shade.push([...run.map(([x, y]): Pt => [f1(x), f1(y)]), ...edge.reverse()]);
      }
      i = j + 1;
    }
    lines.push({ points: points.map(([x, y]): Pt => [f1(x), f1(y)]), closed, shade, rim: points.map(([x, y], k): Pt => [f1(x - water[k][0] * RIM_OFFSET), f1(y - water[k][1] * RIM_OFFSET)]) });
  }
  return lines;
}

/** A river as a ribbon: the filled shape, and its two banks as open lines (so the mouth is not closed off with a line). */
export type InkRiver = { fill: Pt[]; banks: [Pt[], Pt[]]; points: Pt[] };

/** How wide a river is at its source and at its mouth, as multiples of its own width: wider where it runs into water. */
const RIVER = { source: 0.45, sea: 2.25, other: 1.35 };

/** Rivers as ribbons that swell from source to mouth. A river that ends at water is carried on to the shore and flares there. */
export function inkRivers(rivers: readonly { points: Pt[]; width: number }[], grid: ShoreGrid, seed: number): InkRiver[] {
  return rivers.flatMap(({ points: raw, width }, index): InkRiver[] => {
    if (raw.length < 2) return [];
    let line = raw.map(([x, y]): Pt => [x, y]);
    const last = line[line.length - 1], gap = shoreAt(grid, last[0], last[1]);
    // The river's last point is a cell's middle, some way short of the water: it goes on to the shore.
    const toSea = gap < 0 && gap > -SEA_REACH;
    if (toSea) {
      let p: Pt = last;
      for (let step = 0; step < 8 && shoreAt(grid, p[0], p[1]) < 0.8; step++) {
        const way = seaward(grid, p[0], p[1]);
        if (!way) break;
        p = [p[0] + way[0] * 2, p[1] + way[1] * 2];
        line.push(p);
      }
    }
    line = wobble(smooth(line, 3), 0.55, 1 / 14, seed + 81 + index);
    const shape = ribbon(line, Math.max(0.6, width * RIVER.source), width * (toSea ? RIVER.sea : RIVER.other), 1.4), half = shape.length / 2;
    const round = (list: Pt[]) => list.map(([x, y]): Pt => [f1(x), f1(y)]);
    return [{ fill: round(shape), banks: [round(shape.slice(0, half)), round(shape.slice(half).reverse())], points: round(line) }];
  });
}
/** A river that ends this near the water (px) is taken to run into it. */
const SEA_REACH = 16;

/** Everything drawn of the water, for a world: made once per ground. `key` names the ground, so a view can keep what it built from it. */
export type Shore = { key: string; ripples: Ripple[]; coast: InkCoast[]; rivers: InkRiver[] };

const shores = new WeakMap<object, Shore>();
/** The shore of a ground that is the same as before comes back as it was; it is never written to afterwards. `owner` is the ground's own cached object (its relief grid). */
export function shoreOf(owner: object, make: () => Shore): Shore {
  const hit = shores.get(owner);
  if (hit) return hit;
  const made = make();
  shores.set(owner, made);
  return made;
}
