import { Heap } from "./heap";

/**
 * How much traffic each road leg carries, and so how it is drawn: a king's road, a road, a track or a footpath.
 *
 * A gravity model: two places with populations Pa and Pb, a network distance d apart, exchange Pa·Pb / d² of trade and travel. Each pair's flow is laid
 * along the shortest way between them over the road network and added to every leg it uses. Only the `NEAREST` closest partners of each place are
 * paired (the far ones add little: the flow falls with the square of the distance), which keeps the work small on a big map. A leg is then ranked by its
 * flow against the others on the map, with absolute floors so that a map of hamlets has no king's road.
 */

export type RoadClass = "king" | "road" | "track" | "path";
export const ROAD_CLASSES: readonly RoadClass[] = ["king", "road", "track", "path"];

/** A leg of the road network: a road between two places, by ID, `km` long. `roadClass` is the author's choice and wins over the traffic. */
export type Leg = { fromId: string; toId: string; km: number; roadClass?: RoadClass };
export type LegTraffic = { class: RoadClass; flow: number; /** The pair of places that send most of this leg's flow, when it has any. */ pair?: [string, string] };

/** Each place pairs with this many nearest others (by road). */
export const NEAREST = 12;
/** Places this near (km) are one place to the model (a castle inside its city); a pair a little further trades as if it were `MIN_KM` apart, so that neighbours do not take all the flow. */
const SAME_KM = 3, MIN_KM = 12;
/** The share of legs, from the busiest, that are kings, roads and tracks; the rest are paths. */
const SHARE = { king: 0.1, road: 0.4, track: 0.75 };
/** The flow of two places of the given populations, `km` apart: a king's road is at least what two towns of 4,000 carry 100 km apart. */
const reference = (population: number, km: number) => (population * population) / (km * km);
export const FLOOR = { king: reference(4000, 100), road: reference(1000, 100), track: reference(250, 100) };

/**
 * The class and flow of every leg. `mass` is the population of a place by ID, 0 for a junction (which only carries traffic). The result is in the order of
 * `legs`, and is the same for the same input.
 */
export function roadTraffic(legs: readonly Leg[], mass: (id: string) => number): LegTraffic[] {
  const index = new Map<string, number>(), ids: string[] = [];
  const node = (id: string) => { let i = index.get(id); if (i === undefined) { i = ids.length; index.set(id, i); ids.push(id); } return i; };
  const edges: [number, number][][] = [];
  legs.forEach(({ fromId, toId }, leg) => {
    const a = node(fromId), b = node(toId);
    for (const [u, v] of [[a, b], [b, a]]) (edges[u] ??= []).push([v, leg]);
  });
  const n = ids.length, m = ids.map(mass), flow = new Float64Array(legs.length), best = new Float64Array(legs.length), pair: ([number, number] | undefined)[] = new Array(legs.length);
  const seen = new Set<number>(), D = new Float64Array(n), via = new Int32Array(n), from = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (!(m[s] > 0)) continue;
    D.fill(Infinity); via.fill(-1); from.fill(-1);
    D[s] = 0;
    const queue = new Heap(), done = new Uint8Array(n);
    queue.push(0, s);
    while (queue.size) {
      const u = queue.pop();
      if (done[u]) continue;
      done[u] = 1;
      for (const [v, leg] of edges[u] ?? []) {
        const next = D[u] + legs[leg].km;
        if (next < D[v] - 1e-9) { D[v] = next; via[v] = leg; from[v] = u; queue.push(next, v); }
      }
    }
    // The places this one trades with: the nearest by road, the ones with something to trade.
    const partners: number[] = [];
    for (let t = 0; t < n; t++) if (t !== s && m[t] > 0 && D[t] >= SAME_KM && Number.isFinite(D[t])) partners.push(t);
    partners.sort((a, b) => D[a] - D[b] || a - b);
    for (const t of partners.slice(0, NEAREST)) {
      const key = Math.min(s, t) * n + Math.max(s, t);
      if (seen.has(key)) continue;
      seen.add(key);
      const share = (m[s] * m[t]) / Math.max(D[t], MIN_KM) ** 2;
      for (let at = t; at !== s; at = from[at]) {
        const leg = via[at];
        flow[leg] += share;
        if (share > best[leg]) { best[leg] = share; pair[leg] = s < t ? [s, t] : [t, s]; }
      }
    }
  }
  return classify(legs, flow).map((cls, leg) => ({ class: legs[leg].roadClass ?? cls, flow: Math.round(flow[leg] * 100) / 100, ...(pair[leg] ? { pair: [ids[pair[leg]![0]], ids[pair[leg]![1]]] as [string, string] } : {}) }));
}

/** Ranks the flows: a class by the leg's place among the busiest, never above what the floors allow. Equal flows get equal classes. */
export function classify(legs: readonly unknown[], flow: ArrayLike<number>): RoadClass[] {
  const sorted = Array.from({ length: legs.length }, (_, i) => flow[i]).sort((a, b) => b - a), count = sorted.length;
  const cut = (share: number) => sorted[Math.max(1, Math.round(share * count)) - 1] ?? Infinity;
  const king = Math.max(cut(SHARE.king), FLOOR.king), road = Math.max(cut(SHARE.road), FLOOR.road), track = Math.max(cut(SHARE.track), FLOOR.track);
  return Array.from({ length: count }, (_, i): RoadClass => flow[i] >= king ? "king" : flow[i] >= road ? "road" : flow[i] >= track ? "track" : "path");
}
