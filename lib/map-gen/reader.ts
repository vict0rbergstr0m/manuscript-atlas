import type { Pt } from "./geometry";
import { hash2, idNum } from "./noise";
import type { World } from "./types";

/**
 * The reading map's fog: what a reader has not reached yet is drawn over with paper and pencil hatching, and the places they have reached are holes in it.
 * Here are the holes, worked out from a world and what the story has reached (see lib/map-reach.ts); app/map/fog.ts paints them. Pure and seeded by the
 * places' IDs, so the same chapter always opens the same ground.
 */

/** A hole is open from the chapter `since` (the later of the places it joins); the page draws a new one growing. */
export type Hole =
  /** Ground round a place: a few overlapping lobes, `[x, y, r]`, so the edge is a blot, not a circle. `x`, `y` and `r` are the place's own spot and reach. */
  | { kind: "disc"; id: string; since: number; x: number; y: number; r: number; lobes: [number, number, number][] }
  /** The road between two places both reached: a corridor `width` wide along it. */
  | { kind: "road"; id: string; since: number; points: Pt[]; width: number }
  /** The land of a realm or region the story is set in itself. `d` is the territory's path. */
  | { kind: "territory"; id: string; since: number; d: string };

/** How far from a settlement's ring the fog is cleared, and the least a place's ground is. */
export const SETTLEMENT_MARGIN = 34, MIN_REACH = 42, MAX_REACH = 170;
/** The width of the cleared corridor along a road, sheet px. */
export const ROAD_WIDTH = 30;
/** The ground cleared round a place that has no ring or room of its own. */
const SMALL = 44, AREA = 62;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const r1 = (value: number) => Math.round(value * 10) / 10;

/**
 * A ragged blot round (x, y): a big core, nine or ten lobes about it (offset 0.35 to 0.7 r, size 0.35 to 0.75 r), and a few tiny specks just outside, like
 * ink that has bled. Their turn and size come from the id, so a place is always the same blot.
 */
export function lobesOf(id: string, x: number, y: number, r: number): [number, number, number][] {
  const seed = idNum(id), out: [number, number, number][] = [[x, y, r1(r * 0.85)]], count = 9 + Math.floor(hash2(seed, 99, 3) * 2.99);
  for (let k = 0; k < count; k++) {
    const angle = (k / count + (hash2(seed, k, 3) - 0.5) * 0.6 / count) * Math.PI * 2, away = r * (0.35 + hash2(seed, k, 5) * 0.35), size = r * (0.35 + hash2(seed, k, 9) * 0.4);
    out.push([r1(x + Math.cos(angle) * away), r1(y + Math.sin(angle) * away), r1(size)]);
  }
  const specks = 4 + Math.floor(hash2(seed, 77, 3) * 3);
  for (let k = 0; k < specks; k++) {
    const angle = hash2(seed, 40 + k, 11) * Math.PI * 2, away = r * (1.02 + hash2(seed, 40 + k, 13) * 0.28);
    out.push([r1(x + Math.cos(angle) * away), r1(y + Math.sin(angle) * away), r1(Math.max(2.5, r * (0.04 + hash2(seed, 40 + k, 17) * 0.05)))]);
  }
  return out;
}

/** The places reached by chapter `chapter`, as a set of IDs. */
export function reachedSet(reachedAt: Record<string, number>, chapter: number) {
  const out = new Set<string>();
  for (const [id, first] of Object.entries(reachedAt)) if (first <= chapter) out.add(id);
  return out;
}

/**
 * The holes of the world at `chapter`. A settlement is cleared out to its ring and a margin; a terrain's name and its other spots are cleared by the
 * room they have; a road is cleared when both its places are reached; and a realm or region named by the story itself (`visitedAt`) is cleared whole.
 * Sorted by ID, so the order never depends on the one the world listed things in.
 */
export function readerHoles(world: World, reachedAt: Record<string, number>, chapter: number, visitedAt: Record<string, number> = reachedAt): Hole[] {
  const at = (id: string) => { const first = reachedAt[id]; return first !== undefined && first <= chapter ? first : undefined; };
  const holes: Hole[] = [];
  const disc = (id: string, since: number, x: number, y: number, r: number, least = MIN_REACH) => {
    const reach = clamp(r, least, MAX_REACH);
    holes.push({ kind: "disc", id, since, x: r1(x), y: r1(y), r: r1(reach), lobes: lobesOf(`${id}@${r1(x)},${r1(y)}`, x, y, reach) });
  };
  for (const marker of world.markers) {
    const since = at(marker.id);
    if (since === undefined) continue;
    const ring = world.settlements[marker.id]?.ring;
    if (ring?.length) {
      const cx = ring.reduce((t, p) => t + p[0], 0) / ring.length, cy = ring.reduce((t, p) => t + p[1], 0) / ring.length;
      disc(marker.id, since, cx, cy, Math.max(...ring.map((p) => Math.hypot(p[0] - cx, p[1] - cy))) + SETTLEMENT_MARGIN);
    } else disc(marker.id, since, marker.x, marker.y, (marker.box ?? 0) + SMALL);
  }
  for (const label of world.labels) {
    const since = at(label.id);
    if (since === undefined || label.kind === "city" || label.kind === "settlement" || label.kind === "inner" || label.kind === "gate" || label.kind === "district") continue;
    const reach = label.room ? label.room * 1.1 : AREA;
    [[label.x, label.y] as Pt, ...(label.alt ?? [])].forEach(([x, y], index) => { disc(`${label.id}#${index}`, since, x, y, reach); });
  }
  // Roads run from a settlement through crossroads to the next, so a road opens as a path: between two reached places, the shortest way that passes only
  // through junctions (places the world gives no settlement), never through a settlement that is not reached. Its `since` is the later of the two ends.
  const junction = (id: string) => !world.settlements[id] && at(id) === undefined;
  const edges = new Map<string, { index: number; to: string; km: number }[]>(), spot = new Map<string, Pt>();
  world.roads.forEach((road, index) => {
    if (road.points.length < 2 || road.fromId === road.toId) return;
    const km = road.points.reduce((t, p, i) => i ? t + Math.hypot(p[0] - road.points[i - 1][0], p[1] - road.points[i - 1][1]) : 0, 0);
    edges.set(road.fromId, [...edges.get(road.fromId) ?? [], { index, to: road.toId, km }]);
    edges.set(road.toId, [...edges.get(road.toId) ?? [], { index, to: road.fromId, km }]);
    spot.set(road.fromId, road.points[0]); spot.set(road.toId, road.points[road.points.length - 1]);
  });
  const opened = new Map<number, number>(), crossings = new Map<string, number>();
  for (const from of [...edges.keys()].filter((id) => at(id) !== undefined).sort()) {
    const cost = new Map<string, number>([[from, 0]]), via = new Map<string, { id: string; index: number }>(), done = new Set<string>();
    for (;;) {
      let here: string | undefined, low = Infinity;
      for (const [id, c] of cost) if (!done.has(id) && (c < low || (c === low && here !== undefined && id < here))) { low = c; here = id; }
      if (here === undefined) break;
      done.add(here);
      if (here !== from && !junction(here)) continue;
      for (const edge of edges.get(here) ?? []) {
        // A settlement the story has not reached is a wall, and a reached one is where a path ends.
        if (edge.to !== from && !junction(edge.to) && at(edge.to) === undefined) continue;
        const next = low + edge.km;
        if (next < (cost.get(edge.to) ?? Infinity)) { cost.set(edge.to, next); via.set(edge.to, { id: here, index: edge.index }); }
      }
    }
    for (const to of cost.keys()) {
      if (to === from || at(to) === undefined || to < from) continue;
      const since = Math.max(at(from)!, at(to)!);
      for (let id = to; id !== from;) {
        const step = via.get(id)!;
        opened.set(step.index, Math.min(opened.get(step.index) ?? Infinity, since));
        if (junction(step.id)) crossings.set(step.id, Math.min(crossings.get(step.id) ?? Infinity, since));
        id = step.id;
      }
    }
  }
  for (const [index, since] of opened) { const road = world.roads[index]; holes.push({ kind: "road", id: `${road.roadId ?? `${road.fromId}>${road.toId}`}#${index}`, since, points: road.points, width: ROAD_WIDTH }); }
  for (const [id, since] of crossings) { const at_ = spot.get(id); if (at_) disc(`${id}:crossing`, since, at_[0], at_[1], SMALL * 0.6, 0); }
  for (const territory of world.territories) {
    const first = visitedAt[territory.id];
    if (first !== undefined && first <= chapter) holes.push({ kind: "territory", id: territory.id, since: first, d: territory.d });
  }
  return holes.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The holes that open after chapter `from` and by `chapter`: the ones to grow in when the reader moves forward. */
export const newHoles = (holes: readonly Hole[], from: number) => holes.filter((hole) => hole.since > from);

/** How much of the ground at a point is open, 0 to 1, as the fog painted it: a grid of cells, `scale` of them to a sheet px. */
export type Reveal = { grid: Uint8Array; cols: number; rows: number; scale: number };
export function revealAt(reveal: Reveal, x: number, y: number) {
  const col = Math.min(reveal.cols - 1, Math.max(0, Math.floor(x * reveal.scale))), row = Math.min(reveal.rows - 1, Math.max(0, Math.floor(y * reveal.scale)));
  return reveal.grid[row * reveal.cols + col] / 255;
}
