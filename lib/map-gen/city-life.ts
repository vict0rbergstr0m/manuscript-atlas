import type { CityMap } from "./types";
import { segDist, type Pt } from "./geometry";
import { FRAME_INSET } from "./sea-life";
import { hash2, idNum, rng } from "./noise";
import { cycleOf, K, LifeBuilder, lengthOf, type Kind, type Life } from "./life";

/**
 * The life of a city sheet, made from the city the way `worldLife` is made from a world: pure, deterministic, into the same flat arrays, so the same
 * canvas draws it. People walk the main streets, the gate streets and the ring streets (in and out through the gates), and the lanes round the blocks;
 * a crowd mills in a market square, a few stand at a temple door; guards pace at the gates and the wall and before the keep; dogs trot, cats sit on
 * roofs and in yards, hens peck in a few yards, pigeons settle in the squares and rise together now and then; boats lie at the piers and a few row
 * along the river and the coast, gulls wheel over the harbour; sheep and cattle graze in the fields outside the walls.
 *
 * What there is follows the size of the city (its houses), so a hamlet is calm and a great city busy, and never more than a couple of hundred in all.
 */

/** How big the city's creatures are drawn, and how much nearer the camera must be before each shows: a city's sheet shows a few hundred metres, not a road. */
export const CITY_UNIT = 0.75, CITY_REVEAL = 0.75, CITY_SHRINK = -0.4;

const TOWN = [K.TOWN1, K.TOWN2, K.TOWN3] as const;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** An expected count as a whole one: its integer part, and one more with the chance of its remainder. */
const whole = (expected: number, r: () => number) => Math.floor(expected) + (r() < expected - Math.floor(expected) ? 1 : 0);

function inside(poly: readonly Pt[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const areaOf = (poly: readonly Pt[]) => { let a = 0; for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a) / 2; };
function centroidOf(poly: readonly Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], k = x0 * y1 - x1 * y0; a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k; }
  if (Math.abs(a) < 1e-6) return [poly.reduce((s, p) => s + p[0], 0) / (poly.length || 1), poly.reduce((s, p) => s + p[1], 0) / (poly.length || 1)];
  return [cx / (3 * a), cy / (3 * a)];
}
const boxOf = (poly: readonly Pt[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return [x0, y0, x1, y1] as const; };
/** How far a point is from the edge of a polygon. */
const edgeDist = (poly: readonly Pt[], x: number, y: number) => { let d = Infinity; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1])); } return d; };

/** The parts of a polyline inside a box, each a run of points (a segment that crosses the box's edge is cut there). */
export function clipRuns(points: readonly Pt[], x0: number, y0: number, x1: number, y1: number): Pt[][] {
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1], dx = bx - ax, dy = by - ay;
    let lo = 0, hi = 1, ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p;
      if (p < 0) { if (t > hi) { ok = false; break; } if (t > lo) lo = t; } else { if (t < lo) { ok = false; break; } if (t < hi) hi = t; }
    }
    if (!ok || lo > hi) { if (run.length > 1) runs.push(run); run = []; continue; }
    if (run.length === 0) run.push([ax + dx * lo, ay + dy * lo]);
    run.push([ax + dx * hi, ay + dy * hi]);
    if (hi < 1) { runs.push(run); run = []; }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** The part of a polyline from distance `from` to `to` along it. */
export function sliceOf(points: readonly Pt[], from: number, to: number): Pt[] {
  const out: Pt[] = [];
  let at = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (at + len > from && at < to && len > 0) {
      const t0 = Math.max(0, (from - at) / len), t1 = Math.min(1, (to - at) / len);
      if (out.length === 0) out.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
      out.push([a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]);
    }
    at += len;
  }
  return out;
}

/** The point of a polyline nearest to (x, y): which segment, where, and how far. */
function nearestOn(points: readonly Pt[], x: number, y: number) {
  let best = { seg: 0, x: points[0][0], y: points[0][1], d: Infinity };
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1) : 0, px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { seg: i, x: px, y: py, d };
  }
  return best;
}

/** The houses, indexed by a grid, so "is anything built here" is a lookup. */
class Houses {
  private cells = new Map<number, number[]>();
  private boxes: Float32Array;
  constructor(private polys: readonly (readonly Pt[])[]) {
    this.boxes = new Float32Array(4 * polys.length);
    polys.forEach((poly, i) => {
      const [x0, y0, x1, y1] = boxOf(poly);
      this.boxes.set([x0, y0, x1, y1], 4 * i);
      for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        const key = cy * 4096 + cx, list = this.cells.get(key);
        if (list) list.push(i); else this.cells.set(key, [i]);
      }
    });
  }
  /** Whether (x, y) is in a house or within `pad` of one. */
  near(x: number, y: number, pad = 0) {
    for (let cy = Math.floor((y - pad) / CELL); cy <= Math.floor((y + pad) / CELL); cy++) for (let cx = Math.floor((x - pad) / CELL); cx <= Math.floor((x + pad) / CELL); cx++) {
      const list = this.cells.get(cy * 4096 + cx);
      if (!list) continue;
      for (const i of list) {
        const b = this.boxes;
        if (x < b[4 * i] - pad || x > b[4 * i + 2] + pad || y < b[4 * i + 1] - pad || y > b[4 * i + 3] + pad) continue;
        if (inside(this.polys[i], x, y) || (pad > 0 && edgeDist(this.polys[i], x, y) < pad)) return true;
      }
    }
    return false;
  }
}
const CELL = 24;

/** Where the water is, from the cells and the river's ribbon the sheet is inked with: lazily made, only for a city that has boats to place. The cells' path is read straight into flat arrays, and a test is a scan of their boxes (a city asks a few hundred times). */
function waterTest(city: CityMap): (x: number, y: number) => boolean {
  const xy: number[] = [], start: number[] = [], box: number[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const close = () => {
    if (xy.length / 2 - (start.length ? start[start.length - 1] : 0) > 2 && Number.isFinite(x0)) box.push(x0, y0, x1, y1); else { xy.length = start.length ? start.pop()! * 2 : 0; }
    x0 = y0 = Infinity; x1 = y1 = -Infinity;
  };
  const point = (x: number, y: number) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; xy.push(x, y); };
  const begin = () => start.push(xy.length / 2);
  for (const d of [city.areas.water, city.areas.lake ?? ""]) {
    const n = d.length;
    let i = 0, opened = false;
    const num = () => { const from = i; for (; i < n; i++) { const c = d.charCodeAt(i); if (!((c >= 48 && c <= 57) || c === 46 || c === 45)) break; } return +d.slice(from, i); };
    while (i < n) {
      const c = d.charCodeAt(i);
      if (c === 77 || c === 76) { if (!opened) { begin(); opened = true; } i++; const x = num(); i++; point(x, num()); }
      else { if (c === 90 && opened) { close(); opened = false; } i++; }
    }
  }
  for (const river of city.shore.rivers) { begin(); for (const [x, y] of river.fill) point(x, y); close(); }
  start.push(xy.length / 2);
  const count = box.length / 4;
  return (x, y) => {
    for (let k = 0; k < count; k++) {
      if (x < box[4 * k] || x > box[4 * k + 2] || y < box[4 * k + 1] || y > box[4 * k + 3]) continue;
      let c = false;
      for (let e = start[k + 1] - 1, j = e, q = start[k]; q <= e; j = q++) {
        const xi = xy[2 * q], yi = xy[2 * q + 1], xj = xy[2 * j], yj = xy[2 * j + 1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      if (c) return true;
    }
    return false;
  };
}

/** Closed or open, the ring of a polygon without its repeated last point. */
const unclosed = (ring: readonly Pt[]) => ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;

/** A ring moved outward by `by` (the way off its inside), each corner along the mean of its two edges' normals. */
function outward(ring: readonly Pt[], by: number): Pt[] {
  const n = ring.length, out: Pt[] = [];
  // Which way is out: the side of the first edge's middle that is not in the ring.
  const [ax, ay] = ring[0], [bx, by2] = ring[1], len = Math.hypot(bx - ax, by2 - ay) || 1;
  const nx = -(by2 - ay) / len, ny = (bx - ax) / len, mx = (ax + bx) / 2, my = (ay + by2) / 2;
  const sign = inside(ring, mx + nx * 0.6, my + ny * 0.6) ? -1 : 1;
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
    const l0 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, l1 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
    const n0x = (-(c[1] - p[1]) / l0) * sign, n0y = ((c[0] - p[0]) / l0) * sign, n1x = (-(q[1] - c[1]) / l1) * sign, n1y = ((q[0] - c[0]) / l1) * sign;
    let mxn = n0x + n1x, myn = n0y + n1y;
    const l = Math.hypot(mxn, myn) || 1;
    mxn /= l; myn /= l;
    // A sharp corner would throw the point far out; keep it within twice the distance.
    const k = by / Math.max(0.5, mxn * n0x + myn * n0y);
    out.push([c[0] + mxn * k, c[1] + myn * k]);
  }
  return out;
}

const centreOf = (poly: readonly Pt[]) => { const c = centroidOf(poly); return inside(poly, c[0], c[1]) ? c : poly[0]; };

/**
 * The life of a city's sheet. `seed` varies it (the same city and seed always give the same life).
 * The people and animals keep to the sheet inside its frame; whatever walks off the end of a street fades there and comes back later.
 */
export function cityLife(city: CityMap, seed = 0): Life {
  const b = new LifeBuilder(), W = city.width, H = city.height, E = FRAME_INSET + 3;
  const stream = (a: number, c = 0) => rng(Math.floor(hash2(a, c, seed + 29) * 2147483000) + 1);
  const nb = city.buildings.length;
  // How lively: 0.5 for a hamlet's few houses, 1 for about seven hundred, up to 1.4 for the biggest.
  const size = clamp(Math.sqrt(nb / 700), 0.5, 1.4);
  const houses = new Houses(city.buildings.map((h) => h.points));
  let wetAt: ((x: number, y: number) => boolean) | undefined;
  const wet = (x: number, y: number) => (wetAt ??= waterTest(city))(x, y);
  /** Open water round (x, y), not only at it: no boat sits on the shore. */
  const openWater = (x: number, y: number, r = 3) => wet(x, y) && wet(x + r, y) && wet(x - r, y) && wet(x, y + r) && wet(x, y - r);
  const free = (x: number, y: number) => x > E && y > E && x < W - E && y < H - E;
  /** The parts of a line that keep `pad` clear of every house, as runs of at least `min` long: a street's drawn curve is not quite its points, so where it brushes a house nobody walks. */
  const clearRuns = (line: readonly Pt[], pad: number, min: number): Pt[][] => {
    const out: Pt[][] = [];
    let run: Pt[] = [];
    const flush = () => { if (run.length > 1 && lengthOf(run) >= min) out.push(run); run = []; };
    for (let k = 0; k < line.length - 1; k++) {
      const [ax, ay] = line[k], [bx, by] = line[k + 1], steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3));
      for (let q = k === 0 ? 0 : 1; q <= steps; q++) {
        const x = ax + ((bx - ax) * q) / steps, y = ay + ((by - ay) * q) / steps;
        if (houses.near(x, y, pad)) flush(); else run.push([x, y]);
      }
    }
    flush();
    return out;
  };
  const town = (r: () => number): Kind => TOWN[Math.floor(r() * 3)];
  const sizeOf = (r: () => number) => 0.95 + r() * 0.12;
  const cycles = (length: number, speed: number, r: () => number) => r() * cycleOf(length, speed);

  // ---------------------------------------------------------------- the streets
  // The main streets run from the city's heart out to the edge of the sheet: inside the walls along the gate's street, outside along the road.
  const streets: Pt[][] = [], usedGates = new Set<number>();
  for (const road of city.roads) {
    let points: Pt[] = road.points;
    const gate = city.gates.findIndex((g, k) => !usedGates.has(k) && g.street && g.street.length > 1 && (g.toId === road.toId || g.toId === road.fromId) && nearestOn(road.points, g.x, g.y).d < 40);
    if (gate >= 0) {
      const g = city.gates[gate], street = g.street!, heart = street[street.length - 1], at = nearestOn(road.points, g.x, g.y);
      const here: Pt = [at.x, at.y], before: Pt[] = [...road.points.slice(0, at.seg + 1), here].reverse(), after: Pt[] = [here, ...road.points.slice(at.seg + 1)];
      const far = (part: Pt[]) => Math.hypot(part[part.length - 1][0] - heart[0], part[part.length - 1][1] - heart[1]);
      points = [...street.slice().reverse(), ...(far(after) >= far(before) ? after : before).slice(1)];
      usedGates.add(gate);
    }
    streets.push(points);
  }
  city.gates.forEach((g, k) => { if (!usedGates.has(k) && g.street && g.street.length > 1) streets.push(g.street.slice().reverse()); });
  const rings = (city.plan?.rings ?? []).filter((ring) => ring.length > 2);

  const runs: Pt[][] = [];
  for (const line of streets) for (const cut of clipRuns(line, E, E, W - E, H - E)) for (const run of clearRuns(cut, 2, 22)) runs.push(run);

  let walkers = 0, carts = 0, riders = 0;
  const WALKERS = Math.round(46 * size), CARTS = Math.round(10 * size), RIDERS = Math.round(4 * size);
  runs.forEach((run, k) => {
    const length = lengthOf(run), r = stream(100 + k, Math.round(run[0][0]));
    const path = b.path(run);
    if (path < 0) return;
    const per = (length / 100) * size, people = Math.max(length >= 36 ? 1 : 0, whole(per * 2.3, r));
    for (let n = 0; n < people && walkers < WALKERS; n++, walkers++) { const speed = 2.3 * (0.85 + r() * 0.3); b.walker(town(r), path, speed, cycles(length, speed, r), { side: 1.3, size: sizeOf(r) }); }
    for (let n = whole(per * 0.5, r); n > 0 && carts < CARTS; n--, carts++) { const speed = 3.3 * (0.85 + r() * 0.3); b.walker(K.CART, path, speed, cycles(length, speed, r), { side: 1.7, size: sizeOf(r) }); }
    for (let n = whole(per * 0.2, r); n > 0 && riders < RIDERS; n--, riders++) { const speed = 5.2 * (0.85 + r() * 0.3); b.walker(K.RIDER, path, speed, cycles(length, speed, r), { side: 1.8, size: sizeOf(r) }); }
  });
  // The ring streets are loops, walked round by a few.
  rings.forEach((ring, k) => {
    const r = stream(200 + k), closed = [...ring, ring[0]];
    for (const run of clearRuns(closed, 2, 40)) {
      if (!run.every(([x, y]) => free(x, y))) continue;
      const length = lengthOf(run), path = b.path(run);
      if (path < 0) continue;
      for (let n = Math.max(1, whole((length / 100) * size * 1.2, r)); n > 0; n--) { const speed = 2.1 * (0.85 + r() * 0.3); b.walker(town(r), path, speed, cycles(length, speed, r), { side: 1.2, size: sizeOf(r) }); }
    }
  });

  // ---------------------------------------------------------------- the lanes round the blocks
  // The street between blocks is the gap between their outlines, so a run of a block's edge, moved a little out, is a lane that no house stands in.
  const lanes: Pt[][] = [];
  {
    const want = clamp(Math.round(nb / 48), 0, 38), order = city.blocks.map((_, i) => i).sort((a, c) => hash2(a, 3, seed + 5) - hash2(c, 3, seed + 5));
    for (const bi of order) {
      if (lanes.length >= want) break;
      const ring = unclosed(city.blocks[bi]);
      if (ring.length < 3 || areaOf(ring) < 150) continue;
      const r = stream(300 + bi), off = outward(ring, 1.8), n = off.length, start = Math.floor(r() * n), target = 34 + r() * 70;
      const run: Pt[] = [off[start]];
      let total = 0;
      for (let k = 1; k <= Math.min(5, n - 1) && total < target; k++) { const a = off[(start + k - 1) % n], c = off[(start + k) % n]; total += Math.hypot(c[0] - a[0], c[1] - a[1]); run.push(c); }
      if (total < 22) continue;
      // Every few px along it must be clear of houses and of the frame.
      let clear = true;
      for (let k = 0; k < run.length - 1 && clear; k++) {
        const [ax, ay] = run[k], [cx, cy] = run[k + 1], steps = Math.max(1, Math.ceil(Math.hypot(cx - ax, cy - ay) / 2.5));
        for (let s = 0; s <= steps; s++) { const x = ax + ((cx - ax) * s) / steps, y = ay + ((cy - ay) * s) / steps; if (!free(x, y) || houses.near(x, y, 0.5)) { clear = false; break; } }
      }
      if (clear) lanes.push(run);
    }
    lanes.forEach((run, k) => {
      const r = stream(400 + k), length = lengthOf(run), path = b.path(run);
      if (path < 0) return;
      for (let n = r() < 0.3 ? 2 : 1; n > 0; n--) { const speed = 2 * (0.85 + r() * 0.3); b.walker(town(r), path, speed, cycles(length, speed, r), { size: sizeOf(r) }); }
    });
  }

  // ---------------------------------------------------------------- dogs and cats
  {
    const stretches = [...lanes, ...runs.filter((run) => lengthOf(run) >= 40)];
    const slice = (r: () => number, min: number, max: number) => {
      if (!stretches.length) return { path: -1, length: 0 };
      const line = stretches[Math.floor(r() * stretches.length)], length = lengthOf(line), span = Math.min(length, min + r() * (max - min));
      if (span < 10) return { path: -1, length: 0 };
      const from = r() * (length - span);
      return { path: b.path(sliceOf(line, from, from + span)), length: span };
    };
    const dogs = nb > 120 ? Math.round(nb / 170) : 0;
    for (let k = 0; k < dogs; k++) {
      const r = stream(500 + k), { path, length } = slice(r, 28, 68);
      if (path < 0) continue;
      const speed = 6.4 + r() * 2.2;
      b.pacer(K.DOG, path, speed, r() * 2 * (length + 10 * speed), 5 + r() * 9, { size: 0.95 + r() * 0.15 });
    }
    // Sitting cats: on a roof's ridge or at the edge of a yard.
    const cats = nb > 120 ? Math.round(nb / 150) : 0;
    for (let k = 0; k < cats; k++) {
      const r = stream(600 + k), onRoof = r() < 0.55 || city.courtyards.length === 0, angle = r() * Math.PI * 2;
      let at: Pt | undefined;
      if (onRoof) {
        const house = city.buildings[Math.floor(r() * nb)], [p, q] = house.ridge, t = 0.3 + r() * 0.4;
        at = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      } else {
        const yard = city.courtyards[Math.floor(r() * city.courtyards.length)], c = centreOf(yard), v = yard[Math.floor(r() * yard.length)];
        at = [v[0] + (c[0] - v[0]) * 0.18, v[1] + (c[1] - v[1]) * 0.18];
      }
      if (!free(at[0], at[1])) continue;
      b.bobber(K.CATSIT, at, 0, 0, 0.5, r() * 6.28, angle, 0.95 + r() * 0.1);
    }
    for (let k = 0, walking = nb > 400 ? Math.round(nb / 600) : 0; k < walking; k++) {
      const r = stream(700 + k), { path, length } = slice(r, 14, 28);
      if (path < 0) continue;
      const speed = 1.5 + r() * 0.5;
      b.pacer(K.CAT, path, speed, r() * 2 * (length + 15 * speed), 10 + r() * 10, { size: 0.95 + r() * 0.1 });
    }
  }

  // ---------------------------------------------------------------- hens in the yards
  {
    const yards = city.courtyards.map((poly, i) => ({ poly, i, area: areaOf(poly) })).filter((y) => y.area > 36 && free(...centreOf(y.poly))).sort((a, c) => hash2(a.i, 7, seed + 9) - hash2(c.i, 7, seed + 9));
    const farms = Math.min(yards.length, clamp(Math.round(city.courtyards.length / 14), 0, 8));
    for (let f = 0; f < farms; f++) {
      const { poly, i } = yards[f], r = stream(800 + i), c = centreOf(poly), hens = 2 + Math.floor(r() * 3);
      for (let k = 0; k < hens; k++) {
        let at: Pt = c;
        for (let tries = 0; tries < 12; tries++) { const x = c[0] + (r() - 0.5) * 7, y = c[1] + (r() - 0.5) * 7; if (inside(poly, x, y) && edgeDist(poly, x, y) > 1.2) { at = [x, y]; break; } }
        b.bobber(K.CHICKEN, at, 0.5 + r() * 0.5, 0.35 + r() * 0.4, 1.8 + r() * 1.6, r() * 6.28, r() * Math.PI * 2, 0.95 + r() * 0.1);
      }
    }
  }

  // ---------------------------------------------------------------- the landmarks
  const squares: { at: Pt; room: number; poly?: Pt[] }[] = [];
  city.landmarks.forEach((lm, li) => {
    const r = stream(900 + li, idNum(lm.id)), heading = (lm.angle * Math.PI) / 180, out: Pt = [Math.cos(heading), Math.sin(heading)], side: Pt = [-out[1], out[0]];
    const ground = lm.ground[0], middle: Pt = ground && ground.length > 2 ? centreOf(ground) : [lm.x, lm.y];
    /** A spot in the ground, away from stalls and wells, near `want` if given. */
    const spot = (keep: number, tries = 40): Pt | undefined => {
      if (!ground || ground.length < 3) return undefined;
      const [x0, y0, x1, y1] = boxOf(ground);
      for (let t = 0; t < tries; t++) {
        const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
        if (!inside(ground, x, y) || edgeDist(ground, x, y) < 2.5 || !free(x, y)) continue;
        if (lm.buildings.some((bd) => (bd.kind === "stall" || bd.kind === "hall" || bd.kind === "keep") && (inside(bd.points, x, y) || edgeDist(bd.points, x, y) < keep))) continue;
        if (lm.dots.some((d) => Math.hypot(d.x - x, d.y - y) < d.r + keep)) continue;
        return [x, y];
      }
      return undefined;
    };
    if (lm.kind === "market") {
      squares.push({ at: middle, room: lm.r, poly: ground });
      const crowd = clamp(Math.round(4 + lm.r * 0.18 + r() * 5), 8, 20);
      for (let k = 0; k < crowd; k++) { const at = spot(2.4); if (at) b.wanderer(town(r), at, 1.1 + r() * 1.5, 0.9 + r() * 1.1, 0.5 + r() * 0.4, r() * 6.28, sizeOf(r)); }
      if (r() < 0.6) { const at = spot(5); if (at) b.wanderer(K.CART, at, 0, 0, 0, 0, 1); }
    } else if (lm.kind === "temple") {
      squares.push({ at: middle, room: lm.r * 0.5, poly: ground });
      for (let k = 0, n = 3 + (r() < 0.5 ? 1 : 0); k < n; k++) { const at = spot(1.5) ?? middle; b.wanderer(town(r), at, 1.2 + r(), 0.9 + r() * 0.6, 0.2 + r() * 0.15, r() * 6.28, sizeOf(r)); }
    } else if (lm.kind === "castle") {
      const gate = lm.buildings.find((bd) => bd.kind === "gatehouse"), gp: Pt = gate ? centroidOf(gate.points) : [lm.x + out[0] * lm.r * 0.5, lm.y + out[1] * lm.r * 0.5];
      const front: Pt = [gp[0] + out[0] * 7, gp[1] + out[1] * 7];
      // A pair on the causeway before the gate, each pacing a short beat on his own side.
      for (const s of [-1, 1]) {
        const a: Pt = [front[0] - out[0] * 3.5 + side[0] * 3.8 * s, front[1] - out[1] * 3.5 + side[1] * 3.8 * s], c: Pt = [front[0] + out[0] * 3.5 + side[0] * 3.8 * s, front[1] + out[1] * 3.5 + side[1] * 3.8 * s];
        const path = b.path([a, c]);
        if (path >= 0) b.pacer(K.GUARD, path, 1.3, r() * 40, 4 + r() * 4, { size: 1 });
      }
      for (let k = 0; k < 2; k++) b.wanderer(town(r), [gp[0] + out[0] * 15 + side[0] * (k ? 3 : -3), gp[1] + out[1] * 15 + side[1] * (k ? 3 : -3)], 1.6, 1.2, 0.25, r() * 6.28, sizeOf(r));
      squares.push({ at: middle, room: lm.r * 0.4, poly: ground });
      // A sentry or two pacing a stretch of the bailey wall.
      const wall = lm.walls[0] ? unclosed(lm.walls[0]) : [];
      for (let k = 0; k < 2 && wall.length > 3; k++) {
        const e = Math.floor(r() * wall.length), p = wall[e], q = wall[(e + 1) % wall.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 16 || (gate && edgeDist(gate.points, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2) < 12)) continue;
        const path = b.path(sliceOf([p, q], len * 0.15, len * 0.85));
        if (path >= 0) b.pacer(K.GUARD, path, 1.2, r() * 60, 6 + r() * 6);
      }
    } else if (lm.kind === "park") {
      for (let k = 0, n = 3 + Math.floor(r() * 3); k < n; k++) {
        const at = spot(3.5); if (!at) continue;
        // Strolling: a slow wander over a wider patch than a crowd's, and not through the trees.
        b.wanderer(town(r), at, 4 + r() * 3, 3 + r() * 2.5, 0.12 + r() * 0.08, r() * 6.28, sizeOf(r));
      }
      const pond = lm.dots.find((d) => d.kind === "pond");
      if (pond) for (let k = 0, n = 2 + Math.floor(r() * 2); k < n; k++) b.wanderer(K.DUCK, [pond.x + (r() - 0.5) * pond.r * 0.6, pond.y + (r() - 0.5) * pond.r * 0.6], pond.r * 0.35, pond.r * 0.25, 0.15 + r() * 0.1, r() * 6.28, 0.8 + r() * 0.2);
    } else if (lm.kind === "harbour") {
      // Dockhands about the quay.
      for (let k = 0, n = 3 + Math.floor(r() * 3); k < n; k++) { const at = spot(2) ?? middle; b.wanderer(town(r), at, 2 + r() * 2, 1.2 + r(), 0.35 + r() * 0.2, r() * 6.28, sizeOf(r)); }
    }
  });

  // ---------------------------------------------------------------- pigeons: a flock in each square settles, rises together and settles again
  {
    const spots = squares.slice(0, 3);
    if (!spots.length && city.courtyards.length) {
      const big = city.courtyards.map((poly) => ({ poly, area: areaOf(poly) })).sort((a, c) => c.area - a.area)[0];
      if (big.area > 80) spots.push({ at: centreOf(big.poly), room: 20, poly: big.poly });
    }
    spots.forEach((sq, k) => {
      const r = stream(1000 + k, Math.round(sq.at[0])), n = 4 + Math.floor(r() * 3), period = 36 + r() * 26, flight = 7 + r() * 3, start = r() * period;
      for (let p = 0; p < n; p++) {
        let at: Pt = sq.at;
        for (let tries = 0; tries < 12; tries++) { const x = sq.at[0] + (r() - 0.5) * Math.min(14, sq.room * 0.5), y = sq.at[1] + (r() - 0.5) * Math.min(10, sq.room * 0.4); if ((!sq.poly || inside(sq.poly, x, y)) && free(x, y)) { at = [x, y]; break; } }
        b.hopper(K.PIGEON, at, 14 + r() * 8, 8 + r() * 5, period, flight, start + (r() - 0.5) * 1.6, r() * Math.PI * 2, 0.9 + r() * 0.2);
      }
    });
  }

  // ---------------------------------------------------------------- the guards of the gates and the wall
  if (city.walled && city.plan?.wall !== "palisade") {
    city.gates.slice(0, 6).forEach((g, k) => {
      const r = stream(1100 + k), a = (g.angle * Math.PI) / 180, u: Pt = [Math.cos(a), Math.sin(a)], v: Pt = [-u[1], u[0]];
      for (const d of [13, 17, 22]) {
        const base: Pt = [g.x - u[0] * d, g.y - u[1] * d], beats = [[3, 9], [-9, -3]].map(([s0, s1]): [Pt, Pt] => [[base[0] + v[0] * s0, base[1] + v[1] * s0], [base[0] + v[0] * s1, base[1] + v[1] * s1]]);
        if (!beats.every(([p, q]) => [p, q, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Pt].every(([x, y]) => free(x, y) && !houses.near(x, y, 0.8)))) continue;
        for (const [p, q] of beats) { const path = b.path([p, q]); if (path >= 0) b.pacer(K.GUARD, path, 1.3, r() * 40, 4 + r() * 5); }
        break;
      }
    });
    const ring = unclosed(city.wall), perimeter = lengthOf([...ring, ring[0]]);
    if (ring.length > 8) {
      const sentries = clamp(Math.round(nb / 260), 2, 6), r = stream(1200);
      for (let k = 0; k < sentries; k++) {
        const from = ((k + 0.2 + r() * 0.6) / sentries) * perimeter, loop = [...ring, ...ring, ring[0]], stretch = sliceOf(loop, from, from + 24 + r() * 14);
        if (stretch.length < 2 || !stretch.every(([x, y]) => free(x, y))) continue;
        const path = b.path(stretch);
        if (path >= 0) b.pacer(K.GUARD, path, 1.2 + r() * 0.3, r() * 80, 7 + r() * 8);
      }
    }
  }

  // ---------------------------------------------------------------- boats, gulls and the people at the piers
  {
    let boats = 0, hands = 0;
    const tips: Pt[] = [];
    /** Boats at a pier: its head and its two sides, those with open water. `u` runs out along the pier. */
    const moor = (start: Pt, length: number, u: Pt, r: () => number, chance: number) => {
      const v: Pt = [-u[1], u[0]], a = Math.atan2(u[1], u[0]), tip: Pt = [start[0] + u[0] * length, start[1] + u[1] * length];
      tips.push(tip);
      const berths: Pt[] = [[tip[0] + u[0] * 6.5, tip[1] + u[1] * 6.5], [start[0] + u[0] * length * 0.72 + v[0] * 6.4, start[1] + u[1] * length * 0.72 + v[1] * 6.4], [start[0] + u[0] * length * 0.72 - v[0] * 6.4, start[1] + u[1] * length * 0.72 - v[1] * 6.4]];
      let here = 0;
      for (const [x, y] of berths) {
        if (boats >= 18 || here >= 2 || r() > chance || !free(x, y) || !openWater(x, y, 3.4)) continue;
        b.bobber(K.MOORED, [x, y], 0.3 + r() * 0.2, 0.4 + r() * 0.3, 0.6 + r() * 0.4, r() * 6.28, r() < 0.5 ? a : a + Math.PI, 1.35 + r() * 0.2);
        boats++; here++;
      }
    };
    city.piers.forEach((p, i) => {
      const r = stream(1300 + i, Math.round(p.x)), a = (p.angle * Math.PI) / 180;
      moor([p.x, p.y], 30 * (p.scale ?? 1), [Math.cos(a), Math.sin(a)], r, 0.7);
    });
    city.landmarks.forEach((lm, li) => {
      if (lm.kind !== "harbour") return;
      const r = stream(1400 + li), [qx, qy] = centreOf(lm.ground[0] ?? [[lm.x, lm.y]]);
      for (const pier of lm.buildings.filter((bd) => bd.kind === "pier")) {
        // The pier is a long rectangle: its far end is the short edge furthest from the quay's middle.
        const c = centroidOf(pier.points), edges = pier.points.map((p, k): [Pt, Pt] => [p, pier.points[(k + 1) % pier.points.length]]).map(([p, q]) => ({ mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Pt, len: Math.hypot(q[0] - p[0], q[1] - p[1]) }));
        edges.sort((e, f) => Math.hypot(f.mid[0] - qx, f.mid[1] - qy) - Math.hypot(e.mid[0] - qx, e.mid[1] - qy));
        const far = edges[0].mid, d = Math.hypot(far[0] - c[0], far[1] - c[1]) || 1, u: Pt = [(far[0] - c[0]) / d, (far[1] - c[1]) / d], length = 2 * d;
        moor([c[0] - u[0] * d, c[1] - u[1] * d], length, u, r, 0.75);
      }
    });
    // One man at the head of a few piers, with a line.
    tips.forEach((tip, i) => {
      const r = stream(1500 + i);
      if (hands >= 6 || r() > 0.4 || !free(tip[0], tip[1])) return;
      b.bobber(town(r), [tip[0], tip[1]], 0.05, 0.05, 0.4, r() * 6.28, r() < 0.5 ? 0 : Math.PI, sizeOf(r));
      hands++;
    });
    // Gulls wheel over the harbour: up to three groups, over the heads of piers.
    const groups = Math.min(3, Math.ceil(tips.length / 4));
    for (let g = 0; g < groups; g++) {
      const r = stream(1600 + g), tip = tips[Math.floor((g * tips.length) / groups)];
      for (let k = 0, n = 2 + Math.floor(r() * 2); k < n; k++) b.orbiter(K.GULL, [tip[0] + (r() - 0.5) * 8, tip[1] + (r() - 0.5) * 8], 11 + r() * 12, 7 + r() * 6, (0.4 + r() * 0.25) * (r() < 0.5 ? 1 : -1), r() * 6.28, 0.9 + r() * 0.2);
    }

    // A few small boats row along the river and the coast, inside the sheet.
    let rowing = 0;
    const row = (line: Pt[], r: () => number, closed = false) => {
      if (rowing >= 4) return;
      const path = b.path(line, closed), length = path >= 0 ? lengthOf(line) + (closed ? Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) : 0) : 0;
      if (path < 0 || length < 60) return;
      const speed = (closed ? 1.7 : 1.9) * (0.85 + r() * 0.3) * (r() < 0.5 ? 1 : -1);
      if (closed) b.walker(K.ROWBOAT, path, speed, r() * length, { loop: true, size: 1.3 + r() * 0.15 });
      else b.walker(K.ROWBOAT, path, Math.abs(speed), cycles(length, Math.abs(speed), r), { size: 1.3 + r() * 0.15 });
      rowing++;
    };
    city.shore.rivers.forEach((river, i) => {
      const r = stream(1700 + i);
      for (const run of clipRuns(river.points, E, E, W - E, H - E).sort((a, c) => lengthOf(c) - lengthOf(a)).slice(0, 1)) if (lengthOf(run) >= 90) row(run, r);
    });
    // Along the coast a little way out, on the outermost of its ripples, where the water is open.
    const ripples = city.shore.ripples.filter((rip) => rip.level >= 16);
    ripples.sort((a, c) => lengthOf(c.points) - lengthOf(a.points)).slice(0, 2).forEach((rip, i) => {
      const r = stream(1800 + i);
      if (rip.closed) { if (rip.points.every(([x, y], k) => free(x, y) && (k % 5 || wet(x, y)))) row(rip.points, r, true); return; }
      for (const run of clipRuns(rip.points, E, E, W - E, H - E).sort((a, c) => lengthOf(c) - lengthOf(a)).slice(0, 1)) {
        if (lengthOf(run) >= 90 && run.every(([x, y], k) => k % 5 || wet(x, y))) row(run, r);
      }
    });
  }

  // ---------------------------------------------------------------- the fields outside the walls
  {
    let grazing = 0;
    const fields = city.fields.map((f, i) => ({ f, i, c: centroidOf(f.points), area: areaOf(f.points) })).filter(({ c, area }) => area > 90 && free(c[0], c[1]))
      .sort((a, c) => hash2(a.i, 9, seed + 13) - hash2(c.i, 9, seed + 13));
    for (const { f, i, c, area } of fields) {
      if (grazing >= Math.round(16 * size)) break;
      const r = stream(1900 + i), kind = r() < 0.65 ? K.SHEEP : K.COW, room = clamp(Math.sqrt(area) * 0.18, 1.5, 5);
      for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) {
        const x = c[0] + (r() - 0.5) * room * 2, y = c[1] + (r() - 0.5) * room * 2;
        if (!inside(f.points, x, y)) continue;
        b.wanderer(kind, [x, y], room * 0.7, room * 0.5, 0.1 + r() * 0.1, r() * 6.28, kind === K.COW ? 0.95 : 0.9 + r() * 0.2);
        grazing++;
      }
    }
  }
  return b.build({ unit: CITY_UNIT, reveal: CITY_REVEAL, shrink: CITY_SHRINK });
}

const lives = new WeakMap<CityMap, Life>();
/** The seed of a city's life: from what it is called, so the same city always has the same one. */
const seedOf = (city: CityMap) => idNum(city.roads[0]?.fromId ?? city.labels[0]?.id ?? city.landmarks[0]?.id ?? "city") + city.buildings.length;
/** `cityLife` made once per city (the same object), so a redraw never makes it again. */
export function cityLifeOf(city: CityMap): Life {
  let life = lives.get(city);
  if (!life) { life = cityLife(city, seedOf(city)); lives.set(city, life); }
  return life;
}
