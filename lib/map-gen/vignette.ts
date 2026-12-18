import { polygonArea, polygonCentroid } from "d3-polygon";
import { region, type Pt } from "./geometry";
import { hash2, idNum, rng } from "./noise";
import type { Spot } from "./types";
import { HOUSE_SHAPES, HOVELS, LANDMARKS, PROPS, ROOF_SETS, VILLAGE_CHAPELS, houseIcon, houseWidth, hovelIcon, hovelWidth, landmark, landmarkIcon, propIcon, type LandmarkKind } from "../map-style/houses";

/**
 * A settlement as drawn on the world map: a little town of roofs, a church or a castle, laid out inside a ring that follows the settlement's own
 * outline but is never smaller than a symbol should be (a city's true ground is a speck at world scale). Pure and seeded by the place's ID, so a place
 * keeps its houses when others move.
 */

export type Kind = "hamlet" | "village" | "town" | "city" | "castle";
/** A village this small is a hamlet. */
export const HAMLET = 200;
export const kindOf = (type: string, population: number): Kind =>
  type === "city" ? "city" : type === "castle" ? "castle" : type === "town" ? "town" : population < HAMLET ? "hamlet" : population >= 6000 ? "town" : "village";

/** The least radius (sheet px) of the ring of each kind, at the reference population; more people draw it a little bigger. */
const RING: Record<Kind, [number, number]> = { hamlet: [7, 100], village: [10.5, 500], town: [16, 5000], city: [25, 30000], castle: [10, 1000] };
/** Houses and churches are drawn this much bigger than their sprites, which are made for the symbols to stay legible on a whole-map view. */
const SIZE = 1.15;
export const minRadius = (kind: Kind, population: number) => {
  const [base, ref] = RING[kind];
  return base * Math.max(0.78, Math.min(1.32, 1 + 0.3 * Math.log10(Math.max(50, population) / ref)));
};

/** The outline made bigger about its middle until it is as wide as a symbol of the kind should be; as it is when already so. */
export function ringOf(outline: Pt[], rMin: number, about?: Pt): Pt[] {
  if (outline.length < 3) return outline;
  const rEq = Math.sqrt(Math.abs(polygonArea(outline)) / Math.PI), k = rEq > 0.01 ? Math.min(40, Math.max(1, rMin / rEq)) : 1;
  if (k === 1) return outline;
  const c = about ?? polygonCentroid(outline);
  return outline.map(([x, y]): Pt => [Math.round((c[0] + (x - c[0]) * k) * 10) / 10, Math.round((c[1] + (y - c[1]) * k) * 10) / 10]);
}
/** The ring with points nearer than `gap` to the one before dropped: an outline sampled finely for a footprint is more than a wall or a hand-drawn curve needs. */
export function thin(ring: Pt[], gap = 1.5): Pt[] {
  const out: Pt[] = [];
  for (const p of ring) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) >= gap) out.push(p);
  while (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < gap) out.pop();
  return out.length >= 3 ? out : ring;
}
/** The ring made bigger all round by the share `by` of its size, about its middle. */
export function swell(ring: Pt[], by: number): Pt[] {
  const c = polygonCentroid(ring);
  return ring.map(([x, y]): Pt => [c[0] + (x - c[0]) * (1 + by), c[1] + (y - c[1]) * (1 + by)]);
}
/** The ring with every point that lies in water drawn in towards `from` until it is on land, so that a coastal town's ring follows its shore instead of reaching over the sea. */
export function ashore(ring: Pt[], from: Pt, wet: (x: number, y: number) => boolean): Pt[] {
  return ring.map(([x, y]): Pt => {
    if (!wet(x, y)) return [x, y];
    for (let t = 0.9; t > 0.15; t -= 0.07) { const px = from[0] + (x - from[0]) * t, py = from[1] + (y - from[1]) * t; if (!wet(px, py)) return [Math.round(px * 10) / 10, Math.round(py * 10) / 10]; }
    return [Math.round((from[0] + (x - from[0]) * 0.15) * 10) / 10, Math.round((from[1] + (y - from[1]) * 0.15) * 10) / 10];
  });
}
/** A round ring for a place with no outline. */
export const circleRing = (at: Pt, r: number, steps = 24): Pt[] => Array.from({ length: steps }, (_, i): Pt => [Math.round((at[0] + Math.cos((i / steps) * Math.PI * 2) * r) * 10) / 10, Math.round((at[1] + Math.sin((i / steps) * Math.PI * 2) * r) * 10) / 10]);

/** How many houses a settlement of the kind has, by population. */
export function houseCount(kind: Kind, population: number) {
  const root = Math.sqrt(Math.max(0, population)), clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
  return kind === "hamlet" ? clamp(2 + root / 14, 3, 4) : kind === "village" ? clamp(2 + root / 6, 3, 9) : kind === "town" ? clamp(7 + root / 6, 8, 26) : kind === "city" ? clamp(20 + root / 5, 24, 64) : 0;
}

export type VignetteIn = {
  id: string; kind: Kind; population: number; seed: number;
  /** The ground it is drawn on, and the least radius that ring has (the ring may be bigger on a map drawn at a larger scale). */
  ring: Pt[]; rMin: number;
  /** The settlement's own spot. */
  at: Pt;
  /** Whether a building may stand at a point (dry, clear ground). */
  ok: (x: number, y: number) => boolean;
  /** Whether the point is water, for a port's quay. */
  water?: (x: number, y: number) => boolean;
  /** Draws a quay and a boat. */
  port?: boolean;
  /** Whether the city has a keep of its own to draw (it has none when a castle stands in it, which is drawn as its own place). */
  keep?: boolean;
  /** The roads that end in the settlement, each from its middle outward: a hamlet's or village's hovels stand along the first of them. */
  roads?: Pt[][];
};

/** Hamlets and villages are only hovels, looser and more organic than a town. */
export const isHovelKind = (kind: Kind) => kind === "hamlet" || kind === "village";
/** Where a town's or city's ring is hovels instead of houses: beyond this share of its radius, with this chance. */
export const OUTSKIRTS: Partial<Record<Kind, [number, number]>> = { town: [0.75, 0.4], city: [0.85, 0.25] };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The houses, landmarks and quay of one settlement, back to front. */
export function vignette(v: VignetteIn): Spot[] {
  const { kind, ring } = v, salt = idNum(v.id) * 977 + v.seed, R = rng(salt), key = (a: number, b: number, k: number) => hash2(a, b, salt + k);
  const out: Spot[] = [];
  if (kind === "castle") return [{ x: v.at[0], y: v.at[1], angle: 0, scale: SIZE, icon: landmarkIcon("castle", Math.floor(key(1, 1, 5) * LANDMARKS.castle)) }];
  const has = region(ring).has, centre = polygonCentroid(ring) as Pt;
  const area = Math.abs(polygonArea(ring)), ratio = Math.max(1, Math.sqrt(area / (Math.PI * v.rMin * v.rMin)));
  const rMax = Math.sqrt(area / Math.PI) * 1.1, scale = Math.round(Math.min(1.5, Math.sqrt(ratio)) * SIZE * 100) / 100;
  const count = Math.round(houseCount(kind, v.population) * Math.min(2.2, ratio));
  const taken: { x: number; y: number; rx: number; ry: number }[] = [];
  const free = (x: number, y: number, rx: number, ry: number, sep = 1) => taken.every((t) => ((x - t.x) / ((rx + t.rx) * sep)) ** 2 + ((y - t.y) / ((ry + t.ry) * sep)) ** 2 >= 1);
  const inside = (x: number, y: number, rx: number) => has(x, y) && has(x - rx, y) && has(x + rx, y) && has(x, y - 4) && v.ok(x, y) && v.ok(x - rx, y) && v.ok(x + rx, y);

  // Landmarks first: they claim their ground and the houses keep off it. Each is tried at a few spots near its place in the ring.
  const place = (kindName: LandmarkKind, n: number, dx: number, dy: number, sc = scale) => {
    const b = landmark(kindName, n);
    for (let i = 0; i < 12; i++) {
      const j = i ? 0.18 * i : 0, x = centre[0] + (dx + (key(i, n, 21) - 0.5) * j) * rMax, y = centre[1] + (dy + (key(i, n, 22) - 0.5) * j) * rMax;
      if (!inside(x, y, b.foot[0] * 0.6 * sc) || !free(x, y, b.foot[0] * sc, b.foot[1] * sc)) continue;
      out.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, angle: 0, scale: sc, icon: landmarkIcon(kindName, n) });
      taken.push({ x, y, rx: b.foot[0] * sc, ry: b.foot[1] * sc });
      return;
    }
  };
  const pick = (kindName: LandmarkKind, k: number) => Math.floor(key(k, 3, 31) * LANDMARKS[kindName]);
  if (kind === "hamlet") place("well", 0, 0, 0.05);
  else if (kind === "village") place("chapel", VILLAGE_CHAPELS[Math.floor(key(1, 3, 31) * VILLAGE_CHAPELS.length)], -0.12, -0.18);
  else if (kind === "town") { place("spire", pick("spire", 2), -0.1, -0.2); place("well", 0, 0.22, 0.12); }
  else {
    place("minster", 0, -0.1, -0.12);
    if (v.keep !== false) place("minster", 1, 0.36, -0.4);
    place("well", 0, 0.18, 0.26);
  }

  const box = ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const sx = (x: number) => Math.round(x * 10) / 10;
  if (isHovelKind(kind)) {
    // Hovels cluster along the road or track through the ring, at uneven spacing and a little askew, with a few round the back.
    let track: Pt[] = [];
    const road = (v.roads ?? []).find((line) => line.length > 1 && line.some(([x, y]) => has(x, y)));
    if (road) {
      const near = road.filter(([x, y]) => Math.hypot(x - centre[0], y - centre[1]) <= rMax * 1.2);
      if (near.length > 1) { const a = near[0], b = near[Math.min(3, near.length - 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; track = [[a[0] - ((b[0] - a[0]) / l) * rMax * 0.8, a[1] - ((b[1] - a[1]) / l) * rMax * 0.8], ...near]; }
    }
    if (track.length < 2) {
      const a = key(3, 3, 61) * Math.PI, u: Pt = [Math.cos(a), Math.sin(a)], nrm: Pt = [-u[1], u[0]], phase = key(4, 4, 62) * 6;
      track = Array.from({ length: 13 }, (_, i): Pt => { const t = (i / 12 - 0.5) * 2 * rMax * 0.9, bend = Math.sin(t / rMax * 2.2 + phase) * rMax * 0.16; return [centre[0] + u[0] * t + nrm[0] * bend, centre[1] + u[1] * t + nrm[1] * bend]; });
    }
    const lengths = track.slice(1).map((p, i) => Math.hypot(p[0] - track[i][0], p[1] - track[i][1])), total = lengths.reduce((a, b) => a + b, 0) || 1;
    const along = (s: number): { at: Pt; dir: Pt } => {
      let rest = Math.max(0, Math.min(total, s));
      for (let i = 0; i < lengths.length; i++) {
        if (rest <= lengths[i] || i === lengths.length - 1) { const t = lengths[i] ? Math.min(1, rest / lengths[i]) : 0, a = track[i], b = track[i + 1]; return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: [(b[0] - a[0]) / (lengths[i] || 1), (b[1] - a[1]) / (lengths[i] || 1)] }; }
        rest -= lengths[i];
      }
      return { at: track[0], dir: [1, 0] };
    };
    const hw = (n: number) => hovelWidth(n) * scale * 0.5, hd = 1.6 * scale + 0.3;
    const put = (x: number, y: number, n: number, angle: number) => {
      const w = hw(n), s = Math.round(scale * (0.92 + 0.16 * R()) * 100) / 100;
      if (!inside(x, y, w) || !free(x, y, w, hd, 0.98)) return false;
      out.push({ x: sx(x), y: sx(y), angle: Math.round(angle), scale: s, icon: hovelIcon(n) });
      taken.push({ x, y, rx: w, ry: hd });
      return true;
    };
    const placed: { x: number; y: number; w: number }[] = [];
    let s = total * 0.05 + R() * 3, made = 0;
    for (let tries = 0; made < count && tries < count * 30; tries++) {
      s += 3.5 + R() * 5.5 * scale;
      if (s > total) s = R() * total * 0.3;
      const { at, dir } = along(s), side = R() < 0.5 ? -1 : 1, off = (2.6 + R() * 5.2) * scale * (R() < 0.15 ? 1.8 : 1);
      const x = at[0] - dir[1] * off * side, y = at[1] + dir[0] * off * side * 0.8, n = Math.floor(R() * HOVELS);
      if (put(x, y, n, (R() - 0.5) * 14 + dir[1] * 6 * side)) { placed.push({ x, y, w: hw(n) }); made++; }
    }
    // small things by the huts: a woodpile, a fence stub, a haystack, a vegetable plot
    const props = placed.length ? 1 + Math.floor(R() * 3) : 0;
    for (let k = 0, got = 0; got < props && k < 24; k++) {
      const h = placed[Math.floor(R() * placed.length)], side = R() < 0.5 ? -1 : 1, n = Math.floor(R() * PROPS);
      const x = h.x + side * (h.w + 1.8 * scale + R() * 1.6), y = h.y + 0.6 + R() * 2.2, w = 1.7 * scale;
      if (!inside(x, y, w) || !free(x, y, w, 0.9 * scale, 0.98)) continue;
      out.push({ x: sx(x), y: sx(y), angle: Math.round((R() - 0.5) * 10), scale: Math.round(scale * 0.95 * 100) / 100, icon: propIcon(n) });
      taken.push({ x, y, rx: w, ry: 0.9 * scale });
      got++;
    }
  } else {
    // Houses: dense in the middle, thinning out to the edge, none on the landmarks or each other. The outskirts of a town or city mix in hovels.
    const dominant = Math.floor(key(7, 7, 41) * ROOF_SETS), shapes = kind === "town" ? [1, 1, 3, 3, 5, 2, 4, 0] : [1, 3, 3, 5, 5, 2, 4, 1];
    const depth = kind === "city" ? 2.3 : 2.8, outskirts = OUTSKIRTS[kind];
    let made = 0;
    for (let tries = 0; made < count && tries < count * 40; tries++) {
      const x = lerp(box[0], box[2], R()), y = lerp(box[1], box[3], R()), d = Math.hypot(x - centre[0], y - centre[1]) / rMax;
      if (R() > 1.15 - d ** 1.6) continue;
      const hut = !!outskirts && d >= outskirts[0] && R() < outskirts[1];
      const shape = shapes[Math.floor(R() * shapes.length)] % HOUSE_SHAPES, roof = R() < 0.7 ? dominant : Math.floor(R() * ROOF_SETS), n = roof * HOUSE_SHAPES + shape, hn = Math.floor(R() * HOVELS);
      const w = (hut ? hovelWidth(hn) : houseWidth(n)) * scale * 0.5;
      if (!inside(x, y, w) || !free(x, y, w, (hut ? 1.7 : depth / 2) * scale + 0.4, 0.98)) continue;
      const s = Math.round(scale * (0.94 + 0.12 * R()) * 100) / 100;
      out.push({ x: sx(x), y: sx(y), angle: hut ? Math.round((R() - 0.5) * 12) : 0, scale: s, icon: hut ? hovelIcon(hn) : houseIcon(n) });
      taken.push({ x, y, rx: w, ry: (hut ? 1.7 : depth / 2) * scale + 0.4 });
      made++;
    }
  }

  // A port: the quay goes out from the shore nearest the middle, into the water, with a boat beyond its end.
  if (v.port && v.water) {
    let best: { angle: number; reach: number } | null = null;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2 + 0.13;
      for (let r = rMax * 0.3; r <= rMax + 22; r += 2) {
        if (v.water(centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r)) { if (!best || r < best.reach) best = { angle: a, reach: r }; break; }
      }
    }
    if (best) {
      const sx = centre[0] + Math.cos(best.angle) * (best.reach - 1.5), sy = centre[1] + Math.sin(best.angle) * (best.reach - 1.5), deg = Math.round((best.angle * 180) / Math.PI);
      out.push({ x: Math.round(sx * 10) / 10, y: Math.round(sy * 10) / 10, angle: deg, scale: SIZE, icon: landmarkIcon("pier", 0) });
      const bx = sx + Math.cos(best.angle) * 18 - Math.sin(best.angle) * 5, by = sy + Math.sin(best.angle) * 18 + Math.cos(best.angle) * 5;
      if (v.water(bx, by)) out.push({ x: Math.round(bx * 10) / 10, y: Math.round(by * 10) / 10, angle: 0, scale: 1, icon: landmarkIcon("boat", Math.floor(key(9, 9, 51) * LANDMARKS.boat)) });
    }
  }
  return out.sort((a, b) => a.y - b.y);
}
