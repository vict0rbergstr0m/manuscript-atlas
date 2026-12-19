import type { Glyph, World } from "./types";
import type { Pt } from "./geometry";
import type { Box } from "./sea-life";
import { hash2, idNum, rng } from "./noise";
import { shoreAt } from "./shore";

/**
 * The life of a sheet: carts and walkers on the roads, ships and boats on the water, flocks in the air, animals in the woods and the fields.
 *
 * Every creature is a pure function of time: `poseAt(life, i, t)` gives where it is and which way it faces, from numbers fixed when the life is
 * made (a path and a place along it, a home and how far it wanders, an orbit). Nothing is simulated and nothing is kept per frame, so a frame at
 * any time costs the same and a still frame (reduced motion) is the same call with a fixed time. A life is made once per world, from the map's
 * seed and the ids of what it stands on, into flat typed arrays; the same ground always gives the same life. Nothing here knows about the page, so
 * the city sheet can make a life of its own with the same pieces (`LifeBuilder`).
 */

/** What a creature is; the sprite, speed and the zoom it shows at follow from it (`KINDS`). */
export const K = {
  CART: 0, RIDER: 1, WALKER: 2, WAGON: 3, SHEPHERD: 4, SHEEP: 5, SHIP1: 6, SHIP2: 7, SHIP3: 8, FISHER: 9, BARGE: 10,
  FLOCK5: 11, FLOCK7: 12, FLOCK9: 13, GULL: 14, DEER: 15, WOLF: 16, GOAT: 17, DUCK: 18, COW: 19,
  // The city sheet's own: townsfolk in three cloaks, a guard, a dog, a cat (walking and sitting), a hen, a pigeon (on the ground and in the air), a rowing boat and a moored one.
  TOWN1: 20, TOWN2: 21, TOWN3: 22, GUARD: 23, DOG: 24, CAT: 25, CATSIT: 26, CHICKEN: 27, PIGEON: 28, PIGEONFLY: 29, ROWBOAT: 30, MOORED: 31,
  // A crow (on the ground and in the air): what lives in ruins.
  CROW: 32, CROWFLY: 33,
} as const;
export type Kind = (typeof K)[keyof typeof K];

export type KindInfo = {
  name: string;
  /** The camera zoom at and above which the creature is fully shown; it fades out over `FADE_RANGE` below that, so from far out only the birds and ships remain. */
  full: number;
  /** Frames of the gait a second: 0 for a creature with one picture. */
  gait: number;
  /** In the air: drawn over the rest, with a shadow on the ground. */
  air?: boolean;
  /** Turns by narrowing (a boat comes about) rather than flipping at once. */
  turns?: boolean;
  /** Drawn turned to face where it is heading (a boat along a river or a pier), not only flipped. */
  tilts?: boolean;
  /** What it is drawn as while it is in the air (a pigeon that has taken off). */
  flies?: Kind;
};
export const FADE_RANGE = 0.3;
export const KINDS: readonly KindInfo[] = [
  { name: "cart", full: 1, gait: 3 }, { name: "rider", full: 1, gait: 4 }, { name: "walker", full: 1.1, gait: 2 }, { name: "wagon", full: 1, gait: 3 },
  { name: "shepherd", full: 1.1, gait: 2 }, { name: "sheep", full: 1.1, gait: 2.4 },
  { name: "ship1", full: 0.5, gait: 0, turns: true }, { name: "ship2", full: 0.5, gait: 0, turns: true }, { name: "ship3", full: 0.5, gait: 0, turns: true },
  { name: "fisher", full: 0.8, gait: 0, turns: true }, { name: "barge", full: 0.9, gait: 0, turns: true },
  { name: "flock5", full: 0.5, gait: 4.5, air: true, turns: true }, { name: "flock7", full: 0.5, gait: 4.5, air: true, turns: true }, { name: "flock9", full: 0.5, gait: 4.5, air: true, turns: true },
  { name: "gull", full: 0.8, gait: 3.5, air: true, turns: true },
  { name: "deer", full: 1.1, gait: 2 }, { name: "wolf", full: 1.1, gait: 2.5 }, { name: "goat", full: 1.1, gait: 2 }, { name: "duck", full: 1.1, gait: 1.2 }, { name: "cow", full: 1.1, gait: 1.6 },
  { name: "town1", full: 1.1, gait: 2 }, { name: "town2", full: 1.1, gait: 2 }, { name: "town3", full: 1.1, gait: 2 }, { name: "guard", full: 1.1, gait: 1.6 },
  { name: "dog", full: 1.2, gait: 3.2 }, { name: "cat", full: 1.3, gait: 2 }, { name: "catsit", full: 1.3, gait: 0.3 }, { name: "chicken", full: 1.4, gait: 2.4 },
  { name: "pigeon", full: 1.3, gait: 1.3, flies: K.PIGEONFLY }, { name: "pigeonfly", full: 1.3, gait: 5, air: true, turns: true },
  { name: "rowboat", full: 0.9, gait: 1.1, tilts: true }, { name: "moored", full: 0.9, gait: 0, tilts: true },
  { name: "crow", full: 1.3, gait: 1.5, flies: K.CROWFLY }, { name: "crowfly", full: 1.3, gait: 6, air: true, turns: true },
];

/** How a creature moves. */
export const M = { PING: 0, LOOP: 1, WANDER: 2, ORBIT: 3, FLY: 4, BOB: 5, PACE: 6, HOP: 7 } as const;

/** The lines the creatures follow: each a polyline with the length up to every point, so a place along it is a search and a blend. */
export type Paths = {
  count: number;
  /** Where each path starts among the points, and how many points it has. */
  start: Int32Array; points: Int32Array;
  /** x, y of every point, and the distance along its path to it. */
  xy: Float32Array; cum: Float32Array;
  length: Float32Array;
  /** x0, y0, x1, y1 of each path. */
  box: Float32Array;
};

export type Life = {
  paths: Paths;
  count: number;
  /** How big the sprites are drawn on this sheet (1 on the world; the city's people are drawn smaller), and how much closer the camera must come for a kind to show (1: as `KINDS` says). */
  unit: number; reveal: number;
  /** How the size falls as the camera zooms in (the size is the zoom to this power): steeply on the world, where a creature is a mark, gently on a city, where it is a person. */
  shrink: number;
  kind: Uint8Array; motion: Uint8Array;
  /** The path walked (-1 for none). A pacer's rest at each end, in seconds, is `ra`; a boat's or a hen's heading is `side`, in radians; a pigeon's flight (seconds) is `side` and the turn of its loop `jitter`. */
  path: Int16Array;
  /** Where in its cycle it starts: px along a path (a ping-pong's cycle includes its rests), radians on an orbit, a phase of the sines of a wanderer. */
  phase: Float32Array;
  /** px a second on a path; radians a second on an orbit or a flight; the pace of a wanderer's sines. */
  speed: Float32Array;
  /** A wanderer's home, an orbit's or a flight's middle. */
  hx: Float32Array; hy: Float32Array;
  /** How far it strays in x and y from there. */
  ra: Float32Array; rb: Float32Array;
  /** Sideways from its path, px; and how much it mills about there. */
  side: Float32Array; jitter: Float32Array;
  /** 0.9 to 1.15 or so: no two are the same size. */
  size: Float32Array;
  /** x0, y0, x1, y1 of everywhere the creature can be, a sprite's reach included. */
  box: Float32Array;
};

/** Seconds a traveller rests, out of sight, in the settlement a road ends in. */
export const REST = 7;
/** How far from a road's end a traveller fades in or out, px. */
export const FADE_LENGTH = 9;
/** The room a creature takes at its widest, px: a box is grown by this much for what is drawn. */
export const REACH = 12;

/** The length of a polyline. */
export const lengthOf = (points: readonly Pt[]) => { let total = 0; for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]); return total; };

export type Pose = { x: number; y: number; dx: number; dy: number; alpha: number; /** px a second, to tell a creature that stands from one that walks. */ pace: number; /** 1 while it is in the air (it is then drawn as `KindInfo.flies`). */ air: number };
export const newPose = (): Pose => ({ x: 0, y: 0, dx: 1, dy: 0, alpha: 1, pace: 0, air: 0 });

/**
 * The point `distance` along path `p`, clamped to its ends, and the unit direction there. `out` is written, not allocated.
 * A path of fewer than two points, or of no length, stands at its first point facing right.
 */
export function along(paths: Paths, p: number, distance: number, out: { x: number; y: number; dx: number; dy: number }) {
  const o = paths.start[p], n = paths.points[p], { cum, xy } = paths, total = paths.length[p];
  if (n < 2 || !(total > 0)) { out.x = xy[2 * o]; out.y = xy[2 * o + 1]; out.dx = 1; out.dy = 0; return out; }
  const d = distance < 0 ? 0 : distance > total ? total : distance;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[o + mid] <= d) lo = mid; else hi = mid; }
  const a = o + lo, b = a + 1, span = cum[b] - cum[a], f = span > 1e-9 ? (d - cum[a]) / span : 0;
  const ax = xy[2 * a], ay = xy[2 * a + 1], bx = xy[2 * b], by = xy[2 * b + 1], run = Math.hypot(bx - ax, by - ay) || 1;
  out.x = ax + (bx - ax) * f; out.y = ay + (by - ay) * f; out.dx = (bx - ax) / run; out.dy = (by - ay) / run;
  return out;
}

/** The length of a ping-pong's cycle in px: there and back, and a rest at each end. */
export const cycleOf = (length: number, speed: number) => 2 * length + 2 * REST * Math.abs(speed);
const wrap = (value: number, period: number) => { const r = value % period; return r < 0 ? r + period : r; };

/** How far from the ends of a path of `length` a traveller fades. */
export const fadeLength = (length: number) => Math.min(FADE_LENGTH, length * 0.3);

/** Where creature `i` is at time `t` (seconds), written into `pose`. A creature at rest in a settlement has `alpha` 0. */
export function poseAt(life: Life, i: number, t: number, pose: Pose): Pose {
  const motion = life.motion[i], speed = life.speed[i], phase = life.phase[i];
  pose.alpha = 1; pose.air = 0;
  switch (motion) {
    case M.PING: case M.LOOP: case M.PACE: {
      const p = life.path[i], length = life.paths.length[p];
      let d: number, forward = 1, standing = false;
      if (motion === M.LOOP) {
        d = wrap(phase + t * speed, length); if (speed < 0) forward = -1;
        // An open path walked round and round (a journey's leg, `fade`): it fades out at the end and in again at the start, as a traveller does in a settlement.
        if (life.ra[i] > 0) { const fade = fadeLength(length), edge = Math.min(d, length - d); if (edge < fade) pose.alpha = edge / fade; }
      }
      else if (motion === M.PACE) {
        // Up and down a stretch that stays in sight, with a pause at each end, facing the way it will go next.
        const rest = life.ra[i] * Math.abs(speed), u = wrap(phase + t * speed, 2 * length + 2 * rest);
        if (u < length) d = u;
        else if (u < length + rest) { d = length; standing = true; }
        else if (u < 2 * length + rest) { d = length - (u - length - rest); forward = -1; }
        else { d = 0; forward = -1; standing = true; }
      } else {
        const cycle = cycleOf(length, speed), rest = REST * Math.abs(speed), u = wrap(phase + t * speed, cycle);
        if (u < length) d = u;
        else if (u < length + rest) { d = length; pose.alpha = 0; }
        else if (u < 2 * length + rest) { d = length - (u - length - rest); forward = -1; }
        else { d = 0; pose.alpha = 0; }
        if (pose.alpha > 0) { const fade = fadeLength(length), edge = Math.min(d, length - d); if (edge < fade) pose.alpha = edge / fade; }
      }
      along(life.paths, p, d, pose);
      if (forward < 0) { pose.dx = -pose.dx; pose.dy = -pose.dy; }
      const side = life.side[i], jitter = life.jitter[i];
      if (side !== 0) { pose.x -= pose.dy * side; pose.y += pose.dx * side; }
      if (jitter !== 0) { pose.x += jitter * Math.sin(t * 0.7 + phase * 3.1); pose.y += jitter * 0.7 * Math.sin(t * 0.53 + phase * 1.7 + 1); }
      pose.pace = standing ? 0 : Math.abs(speed);
      return pose;
    }
    case M.BOB: {
      // Moored, or pecking about: a small sway round a fixed spot, always facing one way.
      const a = speed * t + phase, ra = life.ra[i], rb = life.rb[i], angle = life.side[i];
      pose.x = life.hx[i] + ra * Math.sin(a); pose.y = life.hy[i] + rb * Math.sin(1.31 * a + 1.3 + phase);
      pose.dx = Math.cos(angle); pose.dy = Math.sin(angle); pose.pace = Math.abs(speed) * (ra + rb);
      return pose;
    }
    case M.HOP: {
      // Sits at home; on a slow cycle it takes off, flies one loop that comes back to where it began, and settles again.
      const period = speed, flight = life.side[i], ground = period - flight, u = wrap(t + phase, period), turn = life.jitter[i], ra = life.ra[i], rb = life.rb[i];
      if (u < ground) {
        const tx = ra * Math.sin(turn), ty = -rb * Math.cos(turn), v = Math.hypot(tx, ty) || 1;
        pose.x = life.hx[i]; pose.y = life.hy[i]; pose.dx = tx / v; pose.dy = ty / v; pose.pace = 0.6;
        return pose;
      }
      const a = ((u - ground) / flight) * Math.PI * 2, theta = a + turn + Math.PI, vx = -ra * Math.sin(theta), vy = rb * Math.cos(theta), v = Math.hypot(vx, vy) || 1;
      pose.x = life.hx[i] + ra * Math.cos(turn) + ra * Math.cos(theta); pose.y = life.hy[i] + rb * Math.sin(turn) + rb * Math.sin(theta);
      pose.dx = vx / v; pose.dy = vy / v; pose.pace = (v * Math.PI * 2) / flight; pose.air = 1;
      return pose;
    }
    case M.WANDER: {
      // Two slow sines each way, which never repeat in a way the eye sees; the heading is the way it is going.
      const w = speed, ra = life.ra[i], rb = life.rb[i], a = w * t + phase, b = 0.83 * w * t + phase * 1.3 + 1, c = 1.7 * w * t + phase * 2.1, e = 1.41 * w * t + phase * 3;
      pose.x = life.hx[i] + ra * 0.625 * (Math.sin(a) + 0.6 * Math.sin(c));
      pose.y = life.hy[i] + rb * 0.625 * (Math.sin(b) + 0.6 * Math.sin(e));
      const vx = ra * 0.625 * w * (Math.cos(a) + 1.02 * Math.cos(c)), vy = rb * 0.625 * w * (0.83 * Math.cos(b) + 0.846 * Math.cos(e)), v = Math.hypot(vx, vy);
      if (v > 1e-6) { pose.dx = vx / v; pose.dy = vy / v; } else { pose.dx = 1; pose.dy = 0; }
      pose.pace = v;
      return pose;
    }
    case M.ORBIT: {
      const theta = phase + t * speed, ra = life.ra[i], rb = life.rb[i], c = Math.cos(theta), s = Math.sin(theta);
      pose.x = life.hx[i] + ra * c; pose.y = life.hy[i] + rb * s;
      const vx = -ra * s * speed, vy = rb * c * speed, v = Math.hypot(vx, vy) || 1;
      pose.dx = vx / v; pose.dy = vy / v; pose.pace = v;
      return pose;
    }
    default: {
      // A flight: a long loop across the sheet that comes back to where it began only after many circuits.
      const theta = phase + t * speed, ra = life.ra[i], rb = life.rb[i], phi = 0.7 * theta + 1.1;
      pose.x = life.hx[i] + ra * Math.sin(theta); pose.y = life.hy[i] + rb * Math.sin(phi);
      const vx = ra * Math.cos(theta) * speed, vy = rb * 0.7 * Math.cos(phi) * speed, v = Math.hypot(vx, vy) || 1;
      pose.dx = vx / v; pose.dy = vy / v; pose.pace = v;
      return pose;
    }
  }
}

/** Which of two pictures a creature shows at time `t`: its gait, offset by `i` so a crowd does not step as one. 0 when it has one picture. */
export function frameAt(info: KindInfo, i: number, t: number, pace: number) {
  if (info.gait <= 0) return 0;
  // A creature that is hardly moving (grazing) changes its picture slowly, to look about now and then.
  const rate = pace < 0.45 ? 0.3 : info.gait;
  return (Math.floor(t * rate + hash2(i, 5, 17) * 8)) & 1;
}

/** How much of a creature shows at a camera zoom: 1 when close, fading to nothing as the zoom falls `FADE_RANGE` below the kind's `full`. */
export const zoomAlpha = (info: KindInfo, zoom: number) => Math.max(0, Math.min(1, (zoom - info.full) / FADE_RANGE + 1));

/** A view: the part of the sheet to draw, in sheet px. */
export type Rect = { x0: number; y0: number; x1: number; y1: number };
/** The indices of the creatures that can be in `view` (grown by `margin`), in order. Only the creatures' boxes are tested, so this is done once per view, not per frame. */
export function creaturesIn(life: Life, view: Rect, margin = 0): number[] {
  const hits: number[] = [], b = life.box;
  for (let i = 0; i < life.count; i++) {
    if (b[4 * i] < view.x1 + margin && b[4 * i + 2] > view.x0 - margin && b[4 * i + 1] < view.y1 + margin && b[4 * i + 3] > view.y0 - margin) hits.push(i);
  }
  return hits;
}

/** How many creatures of each kind there are (by `K`). */
export function countsOf(life: Life): number[] {
  const counts = new Array<number>(KINDS.length).fill(0);
  for (let i = 0; i < life.count; i++) counts[life.kind[i]]++;
  return counts;
}

type Row = { kind: number; motion: number; path: number; phase: number; speed: number; hx: number; hy: number; ra: number; rb: number; side: number; jitter: number; size: number };

/** Collects paths and creatures, and turns them into a `Life`: what the world's life and a city's both use. */
export class LifeBuilder {
  private xy: number[] = []; private start: number[] = []; private points: number[] = []; private creatures: Row[] = [];
  /** Adds a polyline (a closed one comes back to its first point); returns its index, or -1 when it has no length. */
  path(points: readonly Pt[], closed = false): number {
    const list: Pt[] = [];
    for (const point of points) { const last = list[list.length - 1]; if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-3) list.push(point); }
    if (closed && list.length > 2) list.push(list[0]);
    if (list.length < 2) return -1;
    this.start.push(this.xy.length / 2); this.points.push(list.length);
    for (const [x, y] of list) this.xy.push(x, y);
    return this.start.length - 1;
  }
  /** A creature walking a path to the end and back (`PING`), or round it (`LOOP`; with `fade`, a path that is open, so it fades at the ends and starts again). `phase` is px along. */
  walker(kind: Kind, path: number, speed: number, phase: number, options: { side?: number; jitter?: number; size?: number; loop?: boolean; fade?: boolean } = {}) {
    this.creatures.push({ kind, motion: options.loop ? M.LOOP : M.PING, path, phase, speed, hx: 0, hy: 0, ra: options.loop && options.fade ? 1 : 0, rb: 0, side: options.side ?? 0, jitter: options.jitter ?? 0, size: options.size ?? 1 });
  }
  /** A creature that mills about `home`, `ra` by `rb` px, at a pace `w` (rad/s) of its sines. */
  wanderer(kind: Kind, home: Pt, ra: number, rb: number, w: number, phase: number, size = 1) {
    this.creatures.push({ kind, motion: M.WANDER, path: -1, phase, speed: w, hx: home[0], hy: home[1], ra, rb, side: 0, jitter: 0, size });
  }
  /** A creature that circles `around`. */
  orbiter(kind: Kind, around: Pt, ra: number, rb: number, rate: number, phase: number, size = 1) {
    this.creatures.push({ kind, motion: M.ORBIT, path: -1, phase, speed: rate, hx: around[0], hy: around[1], ra, rb, side: 0, jitter: 0, size });
  }
  /** A flight over `around` (the middle of the sheet, say), `ra` by `rb` wide. */
  flyer(kind: Kind, around: Pt, ra: number, rb: number, rate: number, phase: number, size = 1) {
    this.creatures.push({ kind, motion: M.FLY, path: -1, phase, speed: rate, hx: around[0], hy: around[1], ra, rb, side: 0, jitter: 0, size });
  }
  /** A creature that stays at `home`, swaying `ra` by `rb` px at `rate` rad/s (a boat at its mooring, a hen pecking), facing `angle`. */
  bobber(kind: Kind, home: Pt, ra: number, rb: number, rate: number, phase: number, angle: number, size = 1) {
    this.creatures.push({ kind, motion: M.BOB, path: -1, phase, speed: rate, hx: home[0], hy: home[1], ra, rb, side: angle, jitter: 0, size });
  }
  /** A creature that goes up a path and back, resting `pause` seconds at each end in plain sight (a guard on his beat, a dog). `phase` is px along its cycle. */
  pacer(kind: Kind, path: number, speed: number, phase: number, pause: number, options: { side?: number; size?: number } = {}) {
    this.creatures.push({ kind, motion: M.PACE, path, phase, speed, hx: 0, hy: 0, ra: pause, rb: 0, side: options.side ?? 0, jitter: 0, size: options.size ?? 1 });
  }
  /** A bird that sits at `home` and, every `period` seconds, flies a loop `ra` by `rb` wide (heading `turn` radians out from home) lasting `flight` seconds. `phase` is seconds into the cycle. */
  hopper(kind: Kind, home: Pt, ra: number, rb: number, period: number, flight: number, phase: number, turn: number, size = 1) {
    this.creatures.push({ kind, motion: M.HOP, path: -1, phase, speed: period, hx: home[0], hy: home[1], ra, rb, side: flight, jitter: turn, size });
  }
  get size() { return this.creatures.length; }
  build(options: { unit?: number; reveal?: number; shrink?: number } = {}): Life {
    const count = this.creatures.length, n = this.start.length;
    const xy = Float32Array.from(this.xy), cum = new Float32Array(this.xy.length / 2), length = new Float32Array(n), pbox = new Float32Array(4 * n);
    const start = Int32Array.from(this.start), points = Int32Array.from(this.points);
    for (let p = 0; p < n; p++) {
      const o = start[p];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, total = 0;
      for (let k = 0; k < points[p]; k++) {
        const x = xy[2 * (o + k)], y = xy[2 * (o + k) + 1];
        if (k > 0) total += Math.hypot(x - xy[2 * (o + k - 1)], y - xy[2 * (o + k - 1) + 1]);
        cum[o + k] = total; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      length[p] = total; pbox.set([x0, y0, x1, y1], 4 * p);
    }
    const life: Life = {
      paths: { count: n, start, points, xy, cum, length, box: pbox }, count, unit: options.unit ?? 1, reveal: options.reveal ?? 1, shrink: options.shrink ?? -0.7,
      kind: new Uint8Array(count), motion: new Uint8Array(count), path: new Int16Array(count), phase: new Float32Array(count), speed: new Float32Array(count),
      hx: new Float32Array(count), hy: new Float32Array(count), ra: new Float32Array(count), rb: new Float32Array(count),
      side: new Float32Array(count), jitter: new Float32Array(count), size: new Float32Array(count), box: new Float32Array(4 * count),
    };
    this.creatures.forEach((c, i) => {
      life.kind[i] = c.kind; life.motion[i] = c.motion; life.path[i] = c.path; life.phase[i] = c.phase; life.speed[i] = c.speed;
      life.hx[i] = c.hx; life.hy[i] = c.hy; life.ra[i] = c.ra; life.rb[i] = c.rb; life.side[i] = c.side; life.jitter[i] = c.jitter; life.size[i] = c.size;
      const along = c.motion === M.PING || c.motion === M.LOOP || c.motion === M.PACE;
      const reach = REACH + (along ? Math.abs(c.side) + c.jitter : 0) + (c.kind >= K.SHIP1 && c.kind <= K.SHIP3 ? 22 : 0);
      let x0: number, y0: number, x1: number, y1: number;
      if (along) [x0, y0, x1, y1] = [pbox[4 * c.path], pbox[4 * c.path + 1], pbox[4 * c.path + 2], pbox[4 * c.path + 3]];
      else if (c.motion === M.HOP) [x0, y0, x1, y1] = [c.hx - 2 * c.ra, c.hy - 2 * c.rb, c.hx + 2 * c.ra, c.hy + 2 * c.rb];
      else if (c.motion === M.FLY) [x0, y0, x1, y1] = [c.hx - c.ra, c.hy - c.rb, c.hx + c.ra, c.hy + c.rb];
      else [x0, y0, x1, y1] = [c.hx - c.ra, c.hy - c.rb, c.hx + c.ra, c.hy + c.rb];
      life.box.set([x0 - reach, y0 - reach, x1 + reach, y1 + reach], 4 * i);
    });
    return life;
  }
}

/** The road traffic a hundred px of a road of each class can carry at most (see `roads` below). */
export const ROAD_CAP: Record<string, number> = { king: 5, road: 3.5, track: 2, path: 1 };
/** Walking speeds, px a second: the sheet is a few hundred km across, so these are far faster than a cart really goes, which is what an animation of a map wants. */
const PACE = { walker: 3.2, shepherd: 1.9, cart: 4.2, wagon: 3.6, rider: 6.8, sheep: 1.9 };

const SEA_DEPTH = 28;
/** The ground sampled as a grid of `step` cells; the visitor gets col, row, x, y and the index. */
function cells(world: World, stride: number, visit: (x: number, y: number, i: number) => void) {
  const g = world.relief;
  for (let row = 0; row < g.rows; row += stride) for (let col = 0; col < g.cols; col += stride) visit(col * g.step, row * g.step, row * g.cols + col);
}

/** The `n` best of `spots` (a smaller key first), each at least `apart` px from the ones chosen before it. */
function pick<T extends { x: number; y: number; key: number }>(spots: T[], n: number, apart: number, taken: readonly Pt[] = []): T[] {
  const chosen: T[] = [], sorted = spots.slice().sort((a, b) => a.key - b.key || a.x - b.x || a.y - b.y);
  for (const spot of sorted) {
    if (chosen.length >= n) break;
    if (chosen.some((c) => Math.hypot(c.x - spot.x, c.y - spot.y) < apart) || taken.some(([x, y]) => Math.hypot(x - spot.x, y - spot.y) < apart)) continue;
    chosen.push(spot);
  }
  return chosen;
}

const inBox = (boxes: readonly Box[], x: number, y: number, by = 0) => boxes.some((b) => x >= b.x0 - by && x <= b.x1 + by && y >= b.y0 - by && y <= b.y1 + by);

/**
 * The life of a world. `ships` are the places the sea's ships sail about (see `seaLife`); `avoid` the boxes of names and the cartouche that boats and
 * gulls keep out of. The same world and ships always give the same life, and a road, a field or a lake only changes what stands on it.
 */
export function worldLife(world: World, ships: readonly Glyph[] = [], avoid: readonly Box[] = []): Life {
  const b = new LifeBuilder(), g = world.relief, seed = g.seed | 0, W = world.width, H = world.height;
  const stream = (a: number, c = 0) => rng(Math.floor(hash2(a, c, seed + 7) * 2147483000) + 1);

  // The roads: what travels one depends on its class, and how much on its flow and length.
  const maxFlow = world.roads.reduce((m, r) => Math.max(m, r.flow), 0) || 1;
  world.roads.forEach((road, ri) => {
    const length = lengthOf(road.points);
    if (length < 12) return;
    const path = b.path(road.points);
    if (path < 0) return;
    const r = stream(idNum(`${road.fromId}>${road.toId}`), ri), cap = ROAD_CAP[road.class] ?? 1;
    const share = 0.4 + 0.6 * Math.sqrt(Math.max(0, road.flow) / maxFlow), expected = cap * share * length / 100;
    let count = Math.floor(expected) + (r() < expected - Math.floor(expected) ? 1 : 0);
    if (road.class !== "path" && length >= 28) count = Math.max(count, 1);
    count = Math.min(count, Math.ceil(cap * length / 100) + 1);
    let shepherd = false;
    for (let k = 0; k < count; k++) {
      const roll = r(), speedJitter = 0.85 + r() * 0.3, size = 0.95 + r() * 0.15;
      const travel = (pace: number) => {
        const speed = pace * speedJitter, phase = r() * cycleOf(length, speed);
        return (kind: Kind, offset = 0, options: { side?: number; jitter?: number } = {}) => b.walker(kind, path, speed, phase - offset, { size, ...options });
      };
      if (road.class === "king") {
        if (roll < 0.14 && length >= 90) { const go = travel(PACE.wagon); for (let w = 0; w < 3; w++) go(K.WAGON, w * 17); }
        else if (roll < 0.5) travel(PACE.wagon)(K.WAGON);
        else if (roll < 0.85) travel(PACE.rider)(K.RIDER);
        else travel(PACE.walker)(K.WALKER);
      } else if (road.class === "road") {
        if (roll < 0.45) travel(PACE.cart)(K.CART);
        else if (roll < 0.85) travel(PACE.walker)(K.WALKER);
        else travel(PACE.rider)(K.RIDER);
      } else if (road.class === "track") {
        if (!shepherd && length >= 36 && roll < 0.55) {
          shepherd = true;
          const go = travel(PACE.shepherd), flock = 3 + Math.floor(r() * 4);
          go(K.SHEPHERD);
          for (let s = 0; s < flock; s++) go(K.SHEEP, 5 + r() * 12 - 3, { side: (r() - 0.5) * 7, jitter: 1 + r() * 0.8 });
        } else travel(PACE.walker)(K.WALKER);
      } else travel(PACE.walker * 0.9)(K.WALKER);
    }
  });

  // The ships sail a loop round where the sea's sprites stand, as far as the water is open all along it.
  ships.forEach((ship, i) => {
    if (!ship.icon.startsWith("g-ship")) return;
    const r = stream(900 + i, Math.round(ship.x)), tilt = r() * Math.PI, ratio = 0.35 + r() * 0.2;
    let rx = 70 + r() * 40;
    const loop = (radius: number) => {
      const points: Pt[] = [];
      for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, x = Math.cos(a) * radius, y = Math.sin(a) * radius * ratio; points.push([ship.x + x * Math.cos(tilt) - y * Math.sin(tilt), ship.y + x * Math.sin(tilt) + y * Math.cos(tilt)]); }
      return points;
    };
    const clear = (points: Pt[]) => points.every(([x, y]) => x > 28 && y > 28 && x < W - 28 && y < H - 28 && shoreAt(g, x, y) > 24) && points.every(([x, y]) => !inBox(avoid, x, y, 4));
    let points = loop(rx);
    for (let tries = 0; tries < 6 && !clear(points); tries++) { rx *= 0.7; points = loop(rx); }
    if (!clear(points)) points = [[ship.x - 4, ship.y], [ship.x + 4, ship.y]];
    const kind = ship.icon === "g-ship1" ? K.SHIP1 : ship.icon === "g-ship2" ? K.SHIP2 : K.SHIP3;
    const path = b.path(points, points.length > 2), length = path >= 0 ? lengthOf(points) + (points.length > 2 ? Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) : 0) : 0;
    if (path < 0) return;
    b.walker(kind, path, (points.length > 2 ? 2.4 : 0.2) * (0.85 + r() * 0.3) * (r() < 0.5 ? 1 : -1), r() * length, { loop: true, size: ship.scale });
  });

  // Fishing boats loiter off the coast, in the shallows; gulls circle where the shore is near a place.
  const shallows: { x: number; y: number; key: number }[] = [], shorelines: { x: number; y: number; key: number }[] = [];
  cells(world, 2, (x, y, i) => {
    const s = g.shore[i];
    if (g.lake[i] || x < 30 || y < 30 || x > W - 30 || y > H - 30) return;
    if (s > 12 && s < SEA_DEPTH && !inBox(avoid, x, y, 10)) shallows.push({ x, y, key: hash2(Math.round(x), Math.round(y), seed + 31) });
    if (s > 5 && s < 14) {
      let near = Infinity;
      for (const m of world.markers) near = Math.min(near, Math.hypot(m.x - x, m.y - y));
      shorelines.push({ x, y, key: Math.min(near, 300) / 300 + hash2(Math.round(x), Math.round(y), seed + 41) * 0.5 });
    }
  });
  const boats = pick(shallows, shallows.length > 12 ? Math.min(6, Math.max(1, Math.round(shallows.length / 150))) : 0, 70);
  boats.forEach((spot, i) => { const r = stream(1200 + i); b.wanderer(K.FISHER, [spot.x, spot.y], 9 + r() * 5, 4 + r() * 3, 0.12 + r() * 0.08, r() * 6.28, 0.95 + r() * 0.15); });
  const roosts = pick(shorelines, shorelines.length > 10 ? 2 : 0, 120);
  roosts.forEach((spot, i) => {
    const r = stream(1300 + i), birds = 2 + Math.floor(r() * 3);
    for (let k = 0; k < birds; k++) b.orbiter(K.GULL, [spot.x, spot.y], 14 + r() * 14, 8 + r() * 8, (0.35 + r() * 0.25) * (r() < 0.5 ? 1 : -1), r() * 6.28, 0.9 + r() * 0.2);
  });

  // Barges on the wide rivers, drifting up and down.
  world.rivers.forEach((river, i) => {
    if (river.width < 2.5) return;
    const length = lengthOf(river.points);
    if (length < 50) return;
    const path = b.path(river.points);
    if (path < 0) return;
    const r = stream(1400 + i), n = Math.min(2, Math.max(1, Math.floor(length / 220)));
    for (let k = 0; k < n; k++) { const speed = 1.5 + r() * 0.5; b.walker(K.BARGE, path, speed, r() * cycleOf(length, speed), { size: 0.95 + r() * 0.15 }); }
  });

  // The flocks: long slow curves over the whole sheet; each with a shadow (drawn by the renderer).
  {
    const r = stream(1500), flocks = 1 + (r() < 0.6 ? 1 : 0) + (r() < 0.25 ? 1 : 0);
    for (let i = 0; i < flocks; i++) {
      const kind = [K.FLOCK5, K.FLOCK7, K.FLOCK9][Math.floor(r() * 3)], period = 300 + r() * 180;
      b.flyer(kind, [W * (0.45 + r() * 0.1), H * (0.45 + r() * 0.1)], W * (0.34 + r() * 0.14), H * (0.26 + r() * 0.12), (Math.PI * 2 / period) * (r() < 0.5 ? 1 : -1), r() * 6.28);
    }
  }

  // The wild: deer at the edge of the woods, a wolf or two deep in them, goats on the hills, ducks on the lakes.
  const edge: { x: number; y: number; key: number }[] = [], deep: { x: number; y: number; key: number }[] = [], ponds: { x: number; y: number; key: number }[] = [];
  cells(world, 2, (x, y, i) => {
    const key = hash2(Math.round(x), Math.round(y), seed + 53);
    if (g.lake[i]) { if (g.shore[i] > 3) ponds.push({ x, y, key }); return; }
    if (g.shore[i] > -8) return;
    const f = g.forest[i];
    if (f > 0.22 && f < 0.5) edge.push({ x, y, key });
    else if (f > 0.85) deep.push({ x, y, key });
  });
  const settled = world.markers.map((m): Pt => [m.x, m.y]);
  const quiet = <T extends { x: number; y: number; key: number }>(spots: T[], from: number) => spots.filter((s) => !settled.some(([x, y]) => Math.hypot(x - s.x, y - s.y) < from));
  pick(quiet(edge, 14), edge.length ? Math.min(4, Math.max(1, Math.round(edge.length / 160))) : 0, 40).forEach((spot, i) => {
    const r = stream(1600 + i);
    b.wanderer(K.DEER, [spot.x, spot.y], 6 + r() * 5, 4 + r() * 3, 0.1 + r() * 0.1, r() * 6.28, 0.95 + r() * 0.15);
    if (r() < 0.5) b.wanderer(K.DEER, [spot.x + 6, spot.y + 3], 6, 4, 0.12 + r() * 0.08, r() * 6.28, 0.8);
  });
  if (deep.length > 30) pick(quiet(deep, 30), deep.length > 300 ? 2 : 1, 90).forEach((spot, i) => {
    const r = stream(1700 + i);
    if (r() < 0.75) b.wanderer(K.WOLF, [spot.x, spot.y], 9 + r() * 5, 5 + r() * 3, 0.14 + r() * 0.08, r() * 6.28);
  });
  const hills = world.glyphs.filter(({ icon }) => icon.startsWith("g-hill")).map((glyph) => ({ x: glyph.x, y: glyph.y + 4, key: hash2(Math.round(glyph.x), Math.round(glyph.y), seed + 61) }));
  pick(hills, Math.min(4, Math.ceil(hills.length / 8)), 60).forEach((spot, i) => {
    const r = stream(1800 + i), n = 1 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) b.wanderer(K.GOAT, [spot.x + k * 5, spot.y + k * 2], 5 + r() * 3, 3 + r() * 2, 0.12 + r() * 0.1, r() * 6.28, 0.9 + r() * 0.15);
  });
  pick(ponds, ponds.length > 4 ? Math.min(2, Math.ceil(ponds.length / 40)) : 0, 60).forEach((spot, i) => {
    const r = stream(1900 + i), n = 2 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) b.wanderer(K.DUCK, [spot.x + k * 3, spot.y + (k % 2) * 2], 3 + r() * 2, 2 + r() * 1.5, 0.15 + r() * 0.1, r() * 6.28, 0.9 + r() * 0.2);
  });

  // The farms: sheep and cattle in the fields round a settlement, more of them round a bigger one.
  const centres = Object.values(world.settlements).map((s) => ({ x: s.outline.reduce((t, p) => t + p[0], 0) / (s.outline.length || 1), y: s.outline.reduce((t, p) => t + p[1], 0) / (s.outline.length || 1), population: s.population }));
  let farm = 0;
  world.fields.forEach((field, i) => {
    if (farm >= 60) return;
    const [p0, p1, p2, p3] = field.points, cx = (p0[0] + p1[0] + p2[0] + p3[0]) / 4, cy = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
    let population = 100, best = Infinity;
    for (const c of centres) { const d = Math.hypot(c.x - cx, c.y - cy); if (d < best) { best = d; population = c.population; } }
    const r = stream(2000 + i, Math.round(cx)), n = Math.max(1, Math.min(5, Math.round(1.1 * Math.log10(Math.max(10, population)) - 0.4))), kind = r() < 0.65 ? K.SHEEP : K.COW;
    const room = Math.max(1.5, Math.min(5, Math.min(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), Math.hypot(p2[0] - p1[0], p2[1] - p1[1])) * 0.3));
    for (let k = 0; k < n; k++) {
      const u = 0.2 + r() * 0.6, v = 0.2 + r() * 0.6;
      const x = (p0[0] * (1 - u) + p1[0] * u) * (1 - v) + (p3[0] * (1 - u) + p2[0] * u) * v, y = (p0[1] * (1 - u) + p1[1] * u) * (1 - v) + (p3[1] * (1 - u) + p2[1] * u) * v;
      b.wanderer(kind, [x, y], room, room * 0.7, 0.1 + r() * 0.12, r() * 6.28, kind === K.COW ? 0.95 : 0.9 + r() * 0.2);
      farm++;
    }
  });
  return b.build();
}

const lives = new WeakMap<World, WeakMap<object, Life>>();
const noShips: readonly Glyph[] = [];
/** `worldLife` made once for a world and the ships and boxes it was asked with (the same arrays), so a redraw never makes it again. */
export function lifeOf(world: World, ships: readonly Glyph[] = noShips, avoid: readonly Box[] = []): Life {
  let byShips = lives.get(world);
  if (!byShips) { byShips = new WeakMap(); lives.set(world, byShips); }
  let life = byShips.get(ships);
  if (!life) { life = worldLife(world, ships, avoid); byShips.set(ships, life); }
  return life;
}
