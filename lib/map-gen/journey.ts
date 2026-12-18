import { dist, type Pt } from "./geometry";
import { hash2, idNum } from "./noise";
import type { World } from "./types";

/**
 * A character's journey on the map: the places they were at, joined leg by leg. A leg between two places the road network joins follows the roads, by
 * the shortest way; any other is a gentle curve. Pure and seeded by the places' IDs, so a journey is always drawn the same.
 */

/** Where a stop is on the sheet (px) and the places it can be told by: its own ID, then those it lies inside, nearest first. */
export type Stop = { x: number; y: number; ids: readonly string[]; chapter: number };
type Road = Pick<World["roads"][number], "points" | "fromId" | "toId">;

/** How far from a stop the road network is taken to begin, when no road ends at one of the places the stop is at, px. */
export const SNAP = 60;
/** How much a straight leg bows, as a share of its length. */
const BOW = 0.14;

const length = (points: readonly Pt[]) => points.reduce((total, p, i) => i ? total + dist(points[i - 1], p) : 0, 0);

type Node = { id: string; at: Pt };
type Edge = { to: string; points: Pt[]; km: number };

/** The roads as a graph: a node for each place a road ends at, and an edge each way. */
export function roadGraph(roads: readonly Road[]) {
  const nodes = new Map<string, Node>(), edges = new Map<string, Edge[]>();
  const note = (id: string, at: Pt) => { if (!nodes.has(id)) nodes.set(id, { id, at }); };
  for (const { points, fromId, toId } of roads) {
    if (points.length < 2 || fromId === toId) continue;
    note(fromId, points[0]); note(toId, points[points.length - 1]);
    const km = length(points);
    edges.set(fromId, [...edges.get(fromId) ?? [], { to: toId, points, km }]);
    edges.set(toId, [...edges.get(toId) ?? [], { to: fromId, points: [...points].reverse(), km }]);
  }
  return { nodes, edges };
}
export type RoadGraph = ReturnType<typeof roadGraph>;

/** The node a stop begins its way from: a road ends at one of its places, or failing that the nearest road end within `SNAP`. */
function nodeOf(graph: RoadGraph, stop: Stop): string | undefined {
  for (const id of stop.ids) if (graph.nodes.has(id)) return id;
  let best: string | undefined, near = SNAP;
  for (const node of graph.nodes.values()) { const d = Math.hypot(node.at[0] - stop.x, node.at[1] - stop.y); if (d < near) { near = d; best = node.id; } }
  return best;
}

/** The shortest way between two nodes, as the roads' points, or undefined when no road joins them. */
function shortest(graph: RoadGraph, from: string, to: string): Pt[] | undefined {
  const best = new Map<string, number>([[from, 0]]), via = new Map<string, { id: string; points: Pt[] }>(), done = new Set<string>();
  for (;;) {
    let at: string | undefined, low = Infinity;
    for (const [id, cost] of best) if (!done.has(id) && cost < low) { low = cost; at = id; }
    if (at === undefined) return undefined;
    if (at === to) break;
    done.add(at);
    for (const edge of graph.edges.get(at) ?? []) {
      const cost = low + edge.km;
      if (cost < (best.get(edge.to) ?? Infinity)) { best.set(edge.to, cost); via.set(edge.to, { id: at, points: edge.points }); }
    }
  }
  const legs: Pt[][] = [];
  for (let id = to; id !== from;) { const step = via.get(id)!; legs.unshift(step.points); id = step.id; }
  const out: Pt[] = [];
  for (const leg of legs) for (const point of leg) if (!out.length || dist(out[out.length - 1], point) > 0.01) out.push(point);
  return out;
}

/** A gentle bow from a to b, as points: it bends to the side the two places' IDs choose, so it is the same every time. */
export function bowed(a: Pt, b: Pt, seed: string): Pt[] {
  const run = dist(a, b);
  if (run < 1) return [a, b];
  const side = hash2(idNum(seed), 7, 3) < 0.5 ? -1 : 1, nx = -(b[1] - a[1]) / run, ny = (b[0] - a[0]) / run, bow = Math.min(run * BOW, 40) * side;
  const mid: Pt = [(a[0] + b[0]) / 2 + nx * bow, (a[1] + b[1]) / 2 + ny * bow];
  return Array.from({ length: 9 }, (_, k): Pt => {
    const u = k / 8, v = 1 - u;
    return [v * v * a[0] + 2 * u * v * mid[0] + u * u * b[0], v * v * a[1] + 2 * u * v * mid[1] + u * u * b[1]];
  });
}

/** One leg from stop `a` to stop `b`: along the roads when they join the two, with the stretch from each stop to its road, else a bow. */
export function legOf(graph: RoadGraph, a: Stop, b: Stop): { points: Pt[]; road: boolean } {
  const from = nodeOf(graph, a), to = nodeOf(graph, b), start: Pt = [a.x, a.y], end: Pt = [b.x, b.y];
  if (from !== undefined && to !== undefined && from !== to) {
    const way = shortest(graph, from, to);
    if (way) return { points: [start, ...way, end].filter((p, i, all) => !i || dist(all[i - 1], p) > 0.01), road: true };
  }
  return { points: bowed(start, end, `${a.ids[0] ?? a.chapter}>${b.ids[0] ?? b.chapter}`), road: false };
}

/** The legs of a journey through `stops` in order: stops at the same spot one after another are one stop (the first stays, with its chapter). */
export function journeyOf(roads: readonly Road[], stops: readonly Stop[]) {
  const kept: Stop[] = [];
  for (const stop of stops) { const last = kept.at(-1); if (!last || Math.hypot(last.x - stop.x, last.y - stop.y) > 0.5) kept.push(stop); }
  const graph = roadGraph(roads);
  return { stops: kept, legs: kept.slice(1).map((stop, i) => legOf(graph, kept[i], stop)) };
}
