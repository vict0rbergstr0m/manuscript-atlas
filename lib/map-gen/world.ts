import { polygonArea, polygonCentroid } from "d3-polygon";
import { W, chain, coastLines, dist, f1, region, round1, type Pt } from "./geometry";
import { Heap } from "./heap";
import { ranksOf } from "./detail";
import { DISTRICT_MIN, keepOnSheet, SPACING } from "./labels";
import { poles } from "./polylabel";
import { labelTilt } from "./label-axis";
import { connect, unionOutline } from "./union";
import { isInner, isSettlement, isTerrain, layout, nearness, type Layout, type Placed } from "./layout";
import { cellsPath, cellsWhere, coastSegs, finder, makeMesh, meshRows, type Mesh } from "./mesh";
import { fbm, hash2, idNum, rng } from "./noise";
import { checkConditions, withConditionSpots } from "./conditions";
import { buildForest } from "./forest";
import { buildMeadow } from "./meadow";
import { buildRelief, nearLines, RIVER_CLEAR } from "./relief";
import { claimLand, type Claim } from "./territory";
import { daysPhrase } from "./travel";
import { roadTraffic, type RoadClass } from "./traffic";
import { ashore, circleRing, kindOf, minRadius, ringOf, swell, thin, vignette, type Kind } from "./vignette";
import { gatesOf, wallTowers } from "./walls";
import { buildFields } from "./fields";
import { cachedFootprint, type SettlementFootprint } from "./settlement";
import { bendOutline, isPinned, polarOf, radiusAt, reshapeFootprint, wallOwnerId } from "./wall-shape";
import { densityExamples, isSizedSettlement, settlementSize } from "../schema/settlement";
import type { Glyph, Label, LogEntry, MapInput, Marker, Spot, World } from "./types";
import { groundKey, reliefOf, sampleRelief } from "./relief-grid";
import { inkCoast, inkRivers, lakeAt, ripplesOf, shoreAt, shoreOf } from "./shore";

export const icons: Record<string, string> = {
  city: "g-keep", town: "g-town", village: "g-village", port: "g-anchor", castle: "g-castle",
  crossroads: "g-crossroads",
  district: "g-district", inn: "g-inn", temple: "g-temple", market: "g-market", harbour: "g-harbour", park: "g-park", gate: "g-gate",
  poi: "g-poi", monument: "g-monument", fountain: "g-fountain", statue: "g-statue",
};
/** A settlement grows to hold what is placed inside it, to at most this many times the area its population needs, in this many steps. */
export const GROWTH_CAP = 3, GROWTH_STEPS = 5;
/** Waves stand further than this from the shore (px: past the ripples) and no nearer than the second to one another. */
const WAVE_OFFSHORE = 36, WAVE_APART = 44;
const waterPlace = (place: Placed) => place.type === "sea" || place.type === "lake";

/** Everything buildCity needs from the world pass, besides the plain output. */
export type Solved = { world: World; lay: Layout; mesh: Mesh; e: Float32Array; fw: Float32Array; water: Uint8Array; claim: Claim;
  outlines: Map<string, Pt[]>;
  footprints: Map<string, SettlementFootprint>;
  /** The largest ground a settlement may grow to hold what is placed in it (3x its population area), worked out on first use. */
  capFootprints: Map<string, () => SettlementFootprint>;
  /** The cell each land cell drains to, -1 at water and the sheet's edge. */ down: Int32Array;
  /** What it costs to walk from a cell to its neighbour, the roads' cost. */ step: (c: number, m: number) => number;
  /** Km in one sheet px. */ kmPx: number };

// A UI builds the world and then a city from the same input object, so share the work. Inputs are treated as immutable.
const solved = new WeakMap<MapInput, Solved>();

export function buildWorld(input: MapInput): World { return solveWorld(input).world; }

/** The last worlds by what their input says: a page that mounts again (opening a city) makes an equal input that is a new object. */
const recent: { key: string; out: Solved }[] = [];

export function solveWorld(input: MapInput): Solved {
  const hit = solved.get(input);
  if (hit) return hit;
  const key = JSON.stringify(input), same = recent.find((entry) => entry.key === key);
  if (same) {
    solved.set(input, same.out);
    return same.out;
  }
  // Places with conditions and no spot get one in the zone that meets them, from a first pass without them.
  const out = solve(withConditionSpots(input, solve));
  solved.set(input, out);
  recent.unshift({ key, out });
  recent.length = Math.min(recent.length, 2);
  return out;
}

/** Whether the current map can connect two placed endpoints by land. */
export function canRouteRoad(input: MapInput, fromId: string, toId: string): boolean {
  const { lay, mesh, water } = solveWorld(input);
  const from = lay.byId.get(fromId), to = lay.byId.get(toId);
  if (!from || !to || fromId === toId || waterPlace(from) || waterPlace(to)) return false;
  const start = mesh.del.find(from.x, from.y), end = mesh.del.find(to.x, to.y);
  if (water[start] || water[end]) return false;
  const seen = new Uint8Array(mesh.n), queue = [start];
  seen[start] = 1;
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    if (cell === end) return true;
    for (const next of mesh.nb[cell]) if (!seen[next] && !water[next]) { seen[next] = 1; queue.push(next); }
  }
  return false;
}

/** The ground's height and its forest, marsh and mountain weights at every cell, from the terrain places alone. */
type Field = { e: Float32Array; fw: Float32Array; mw: Float32Array; mt: Float32Array };
const fields = new Map<string, Field>();

/** The field for terrain that is the same as before comes back as it was; it is never written to afterwards. */
function fieldOf(ground: string, mesh: Mesh, S: number, terr: Placed[]): Field {
  const hit = fields.get(ground);
  if (hit) return hit;
  const { pts, n } = mesh, e = new Float32Array(n), fw = new Float32Array(n), mw = new Float32Array(n), mt = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    let v = 0.32 + (fbm(x / 170, y / 170, S) - 0.5) * 0.16, land = 0, lake = 0;
    for (const p of terr) {
      // Every blob of the place is painted with the same warp, so the nearest one (by its own reach) decides the strength: the union.
      const k = idNum(p.id) * 13.7;
      let t = Infinity, wf = 0;
      for (const b of p.blobs) {
        let d = Math.hypot(x - b.x, y - b.y);
        if (d > b.r / 0.55) continue; // the noise can shrink a distance to 0.55x at most
        wf ||= 1 + (fbm(x / 85 + k, y / 85 - k, S + 5) - 0.5) * 0.9;
        d *= wf;
        t = Math.min(t, d / b.r);
      }
      if (t >= 1) continue;
      const w = 1 - t * t * (3 - 2 * t);
      if (p.type === "land") land = Math.max(land, w);
      else if (p.type === "sea") v -= 1.15 * w;
      else if (p.type === "lake") lake += 0.7 * w;
      else if (p.type === "mountains") { const m = 0.8 * w * (0.7 + 0.6 * fbm(x / 40, y / 40, S + 9)); v += m; mt[i] = Math.max(mt[i], m); }
      else if (p.type === "hills") v += 0.3 * w * (0.8 + 0.4 * fbm(x / 30, y / 30, S + 11));
      else if (p.type === "marsh") mw[i] = Math.max(mw[i], w);
      else fw[i] = Math.max(fw[i], w);
    }
    // Land raises a low island through the sea; lakes can still carve water into it.
    if (land > 0) v += (Math.max(v, 0.22) - v) * Math.min(1, land * 3);
    v -= lake;
    if (mw[i] > 0 && v > 0) v += (0.07 - v) * Math.min(1, mw[i] * 1.5);
    e[i] = v;
  }
  const field = { e, fw, mw, mt };
  fields.set(ground, field);
  if (fields.size > 4) fields.delete(fields.keys().next().value!);
  return field;
}

function solve(input: MapInput): Solved {
  const lay = layout(input), H = lay.H, mesh = makeMesh(input.seed, 64, meshRows(H), H), S = input.seed;
  const { pts, del, n, nb, border } = mesh, kmPx = input.widthKm / 1000;
  const log: LogEntry[] = [];
  // An unnamed feature is "an unnamed village", which starts a sentence with a capital.
  const sentence = (text: string) => text.startsWith("an unnamed ") ? text[0].toUpperCase() + text.slice(1) : text;
  const rule = (text: string, placeId?: string) => log.push({ level: "rule", text: sentence(text), placeId });
  const warn = (text: string, placeId?: string) => log.push({ level: "warn", text: sentence(text), placeId });

  const P = lay.placed, byId = lay.byId, settle = lay.settle;
  const terr = P.filter((p) => isTerrain(p.type)), sets = P.filter((p) => isSettlement(p.type)), inner = P.filter((p) => isInner(p.type));
  const drawn = sets.concat(inner);
  const nameOf = (id: string) => byId.get(id)?.name ?? id;

  for (const p of inner) if (p.type === "district" && !settle.has(p.id)) warn(`${p.name} is a district but has no city or town as its parent, so it has nowhere to belong.`);
  for (const p of P) if (p.blobs.length > 1) rule(`${p.name} is shaped from ${p.blobs.length} blobs.`);
  // elevation, forest and marsh weight from terrain places; what these are made of also keys the reuse of fields and footprints
  const ground = JSON.stringify([S, H, terr.map((p) => [p.id, p.type, p.blobs])]);
  const { e, fw, mw, mt } = fieldOf(ground, mesh, S, terr);
  for (const p of terr.filter((p) => p.type === "land")) rule(`${p.name} raises dry ground through the sea; its reach and blobs shape the shoreline.`);

  // Urban outlines follow the ground, whether or not the settlement has walls.
  const outlines = new Map<string, Pt[]>(), footprints = new Map<string, SettlementFootprint>(), capFootprints = new Map<string, () => SettlementFootprint>();
  const settlements: World["settlements"] = {};
  const areaLabel = (value: number) => value.toLocaleString("en-US", { maximumSignificantDigits: 5 });
  const densityLabel = (density: number) => densityExamples.find((e) => e.density === density)?.label.toLowerCase() ?? `${density.toLocaleString("en-US")}/km²`;
  const nearest = finder(mesh);
  const elevation = (x: number, y: number) => {
    const i = nearest(x, y);
    let total = 0, weight = 0;
    for (const j of [i, ...nb[i]]) {
      const w = 1 / (Math.hypot(pts[j][0] - x, pts[j][1] - y) ** 2 + 4);
      total += e[j] * w; weight += w;
    }
    return total / weight;
  };
  for (const s of sets) {
    if (!isSizedSettlement(s.type)) continue;
    const size = settlementSize(s.type, lay.tree.byId.get(s.id));
    const targetArea = size.areaKm2 / (kmPx * kmPx), radius = Math.sqrt(targetArea / Math.PI);
    const anchors = lay.tree.descendants(s.id).filter((id) => !(id in lay.autoPlaced) && lay.pos.has(id));
    const circles = [{ x: s.x, y: s.y, r: radius }, ...s.blobs.slice(1),
      ...anchors.map((id) => { const [x, y] = lay.pos.get(id)!; return { x, y, r: radius }; })];
    // With extra blobs the town takes their shape (the wall shape sets how clean its edge is); without, it grows naturally.
    const wallShape = lay.tree.byId.get(s.id)?.wallShape ?? 0, shaped = s.blobs.length > 1;
    const shaping = shaped ? { blobs: [circles[0], ...s.blobs.slice(1)], reach: anchors.map((id) => lay.pos.get(id)!), edge: wallShape / 100 } : undefined;
    const grow = (area: number) => cachedFootprint(ground, circles, s.id, S, elevation, area, W, H, shaping);
    let footprint = grow(targetArea);
    let capped: SettlementFootprint | undefined;
    const cap = () => capped ??= grow(targetArea * GROWTH_CAP);
    capFootprints.set(s.id, cap);
    // What is placed inside a settlement must stand on its ground: the ground grows, up to the cap, until it holds every place it can.
    const outside = anchors.filter((id) => { const [x, y] = lay.pos.get(id)!; return !footprint.has(x, y); });
    let growth: { factor: number; names: string[] } | undefined;
    if (outside.length && footprint.outline.length) {
      const reachable = outside.filter((id) => { const [x, y] = lay.pos.get(id)!; return cap().has(x, y); });
      if (reachable.length) {
        const required = anchors.filter((id) => reachable.includes(id) || !outside.includes(id)).map((id) => lay.pos.get(id)!);
        let factor = GROWTH_CAP, grown = cap();
        for (let k = 1; k < GROWTH_STEPS; k++) {
          const f = GROWTH_CAP ** (k / GROWTH_STEPS), next = grow(targetArea * f);
          if (required.every(([x, y]) => next.has(x, y))) { factor = f; grown = next; break; }
        }
        footprint = grown;
        growth = { factor, names: reachable.map(nameOf) };
      }
    }
    // The wall shape the author chose, and the places on the wall, reshape the ground the city stands on (growth rules are unchanged).
    const place = lay.tree.byId.get(s.id), shape = place?.wallShape ?? 0, style = place?.wall ?? "auto";
    const pinned = anchors.filter((id) => { const p = lay.tree.byId.get(id); return !!p && isPinned(p) && !wallOwnerId(lay.tree, id); }), walls_ = style !== "none" && (style !== "auto" || lay.hulls.has(s.id));
    const pulled = walls_ ? pinned : [];
    if (shaped && footprint.outline.length) {
      // The outline already follows the blobs: places on the wall only bend it locally, along its normal.
      const rEq = Math.sqrt(footprint.area / Math.PI), before = footprint;
      if (pulled.length) footprint = bendOutline(footprint, pulled.map((id) => lay.pos.get(id)!), { pad: rEq * 0.12, reach: rEq * Math.sqrt(GROWTH_CAP) * 1.5, elevation });
      for (const id of pulled) { const [x, y] = lay.pos.get(id)!; if (Math.hypot(x - s.x, y - s.y) <= rEq * Math.sqrt(GROWTH_CAP) * 1.5) rule(`The wall of ${s.name} bends ${before.has(x, y) ? "in to run through" : "out to take in"} ${nameOf(id)}.`, s.id); }
    } else if (footprint.outline.length && (shape > 0 || (walls_ && pinned.length))) {
      const pins = walls_ ? pinned : [], rEq = Math.sqrt(footprint.area / Math.PI);
      const before = footprint;
      footprint = reshapeFootprint(footprint, { centre: [s.x, s.y], shape, contents: anchors.filter((id) => !pins.includes(id) && footprint.has(...lay.pos.get(id)!)).map((id) => lay.pos.get(id)!), pins: pins.map((id) => lay.pos.get(id)!), pad: rEq * 0.12, reach: rEq * Math.sqrt(GROWTH_CAP) * 1.5, elevation });
      if (shape > 0) rule(`${s.name}'s ground and wall are drawn ${shape >= 100 ? "perfectly smooth" : `${shape}% smooth`}.`, s.id);
      const smooth = polarOf(before.outline, [s.x, s.y]);
      for (const id of pins) {
        const [x, y] = lay.pos.get(id)!, d = Math.hypot(x - s.x, y - s.y);
        if (d <= rEq * Math.sqrt(GROWTH_CAP) * 1.5) rule(`The wall of ${s.name} bends ${d > radiusAt(smooth, Math.atan2(y - s.y, x - s.x)) ? "out to take in" : "in to run through"} ${nameOf(id)}.`, s.id);
      }
    }
    footprints.set(s.id, footprint);
    const { outline, holes } = footprint;
    const areaKm2 = footprint.area * kmPx * kmPx;
    settlements[s.id] = { population: size.population, density: size.density, targetAreaKm2: size.areaKm2, areaKm2, outline, holes };
    if (outline.length) {
      outlines.set(s.id, outline);
      if (lay.hulls.has(s.id)) { lay.hulls.set(s.id, outline); lay.regions.set(s.id, region(outline)); }
      if (shaped) rule(`${s.name} takes the shape of its ${s.blobs.length} blobs at ${areaLabel(footprint.area * kmPx * kmPx)} km² (population ${size.population.toLocaleString("en-US")}, density ${densityLabel(size.density)}).`, s.id);
      else rule(`${s.name} spreads over easier ground; water, slopes and uneven growth shape its outline.`);
      if (growth) rule(`${s.name} grew to ${(Math.round(growth.factor * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: 1 })}× its population size to hold ${growth.names[0]}${growth.names.length > 1 ? ` and ${growth.names.length - 1} more` : ""}.`, s.id);
    } else {
      lay.hulls.delete(s.id); lay.regions.delete(s.id);
      warn(`${s.name} has no nearby land to build on. Its marker stays where you placed it; move it nearer the shore to form a city.`, s.id);
    }
    rule(`${s.name}: ${size.population.toLocaleString("en-US")} people at ${size.density.toLocaleString("en-US")} per km² need ${areaLabel(size.areaKm2)} km²; ${areaLabel(areaKm2)} km² formed.`, s.id);
    if (areaKm2 < size.areaKm2 * 0.95) warn(`${s.name} has too little connected dry ground within reach: about ${Math.floor(areaKm2 * size.density).toLocaleString("en-US")} people fit at the chosen density. Add land, move the marker, or adjust population or density.`, s.id);
    if (circles.slice(1).some((c) => !footprint.has(c.x, c.y))) warn(`${s.name} cannot include every shape guide or saved inner location within its population and density budget. Saved positions have not moved.`, s.id);
  }
  const hullList = [...lay.hulls.entries()];
  for (const [id] of hullList) {
    const s = byId.get(id)!;
    const ks = lay.tree.descendants(id).filter((child) => { const t = byId.get(child)?.type; return !!t && (isInner(t) || isSettlement(t)); });
    if (ks.length && lay.tree.byId.get(id)?.wall !== "none") rule(`${s.name} holds ${ks.map(nameOf).join(", ")}, so its ${s.type === "city" ? "walls were" : "palisade was"} drawn around them.`);
  }
  for (const s of sets.filter((s) => s.type === "port")) {
    if (!pts.some(([x, y], i) => e[i] < 0 && Math.hypot(x - s.x, y - s.y) < 28)) {
      warn(`${s.name} is a port but no sea or lake is near. Add one or move it.`);
    }
  }
  const water = Uint8Array.from(e, (v) => (v < 0 ? 1 : 0));

  // drainage: priority flood from water (or the sheet's edge) gives every land cell a downhill neighbour
  const filled = new Float32Array(n), down = new Int32Array(n).fill(-1), seen = new Uint8Array(n), hp = new Heap();
  for (let i = 0; i < n; i++) if (water[i] || border[i]) { seen[i] = 1; filled[i] = e[i]; hp.push(e[i], i); }
  while (hp.size) {
    const c = hp.pop();
    for (const m of nb[c]) if (!seen[m]) { seen[m] = 1; filled[m] = Math.max(e[m], filled[c] + 1e-4); if (!water[m]) down[m] = c; hp.push(filled[m], m); }
  }
  const order: number[] = [];
  for (let i = 0; i < n; i++) if (!water[i]) order.push(i);
  order.sort((a, b) => filled[b] - filled[a]);
  const flux = new Float32Array(n);
  for (const i of order) { flux[i] += Math.max(0, e[i] - 0.42) * 10 + 0.04; const d = down[i]; if (d >= 0 && !water[d]) flux[d] += flux[i]; }
  const RT = 38, river = Uint8Array.from(flux, (v, i) => (!water[i] && v > RT ? 1 : 0)), hasUp = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (river[i] && down[i] >= 0 && river[down[i]]) hasUp[down[i]] = 1;
  const heads: number[] = [];
  for (let i = 0; i < n; i++) if (river[i] && !hasUp[i]) heads.push(i);
  heads.sort((a, b) => e[b] - e[a]);
  const rseen = new Uint8Array(n), rivers: { pts: Pt[]; w: number; head: number }[] = [];
  for (const h of heads) {
    const line: Pt[] = [pts[h]];
    let c = h;
    for (;;) {
      rseen[c] = 1;
      const d = down[c];
      if (d < 0) break;
      line.push(pts[d]);
      if (water[d] || rseen[d]) break; // a river that meets an older one stops there
      c = d;
    }
    if (line.length > 1) rivers.push({ pts: line, w: Math.min(3.6, 1 + Math.sqrt(flux[c]) / 6), head: h });
  }
  for (const p of terr.filter((p) => p.type === "mountains" || p.type === "hills")) {
    const c = rivers.filter((r) => nearness(p.blobs, pts[r.head][0], pts[r.head][1]) < 1).length;
    if (c) rule(`${c} river${c > 1 ? "s" : ""} ${c > 1 ? "run" : "runs"} down from ${p.name}, each following the steepest way to water or off the edge of the sheet.`);
  }

  // roads: a minimum spanning tree between settlements, each leg routed over the cheapest ground
  const candidates = sets.concat(inner.filter((p) => p.type !== "district" && !settle.has(p.id)));
  const nodes = candidates.filter((p) => lay.tree.byId.get(p.id)?.autoRoads !== false);
  for (const p of candidates) if (!nodes.includes(p)) rule(`${p.name} receives no automatic road connection; manually drawn roads are still allowed.`, p.id);
  const crossroads = P.filter((p) => p.type === "crossroads");
  const junctions = crossroads.filter((p) => {
    if (!water[del.find(p.x, p.y)]) return true;
    warn(`${p.name} is on water and cannot guide land roads. Move it onto dry ground.`, p.id);
    return false;
  });
  const usedCrossroads = new Set<string>();
  const roads: World["roads"] = [], bridgeCells = new Map<number, { angle: number; road: number }>(), onRoad = new Uint8Array(n);
  /** What it costs to walk from cell c to its neighbour m: roads and borders both follow this. */
  const step = (c: number, m: number, road = false) => {
    const L = Math.hypot(pts[m][0] - pts[c][0], pts[m][1] - pts[c][1]);
    let k = 1 + 22 * Math.abs(e[m] - e[c]) + 5 * Math.max(0, e[m] - 0.5) + (fw[m] > 0.3 ? 0.5 : 0) + (mw[m] > 0.3 ? 1.2 : 0);
    if (river[m] && !river[c]) k += 5;
    if (road && onRoad[m]) k *= 0.45;
    return L * k;
  };
  const search = (a: number, stop?: number, reverse = false) => {
    const D = new Float64Array(n).fill(Infinity), pv = new Int32Array(n).fill(-1), q = new Heap();
    D[a] = 0; q.push(0, a);
    while (q.size) {
      const c = q.pop();
      if (c === stop) break;
      const dc = D[c];
      for (const m of nb[c]) {
        if (water[m]) continue;
        const nd = dc + (reverse ? step(m, c, true) : step(c, m, true));
        if (nd < D[m]) { D[m] = nd; pv[m] = c; q.push(nd, m); }
      }
    }
    return { D, pv };
  };
  const pathTo = (pv: Int32Array, b: number) => {
    const p: number[] = [];
    for (let c = b; c !== -1; c = pv[c]) p.push(c);
    return p.reverse();
  };
  type RoadPath = { cells: number[]; via?: Placed };
  const route = (a: number, b: number): RoadPath | null => {
    if (water[a] || water[b]) return null;
    const from = search(a, junctions.length ? undefined : b);
    if (!Number.isFinite(from.D[b])) return null;
    const cells = pathTo(from.pv, b);
    if (!junctions.length) return { cells };
    // Two trees score every junction, rather than rerunning routing for each one.
    const to = search(b, undefined, true), limit = from.D[b] * 1.35;
    let best: RoadPath | undefined, bestCost = Infinity;
    for (const via of junctions) {
      const j = del.find(via.x, via.y);
      const cost = from.D[j] + to.D[j];
      if (j === a || j === b || cost > limit || cost >= bestCost) continue;
      const path = [...pathTo(from.pv, j).slice(0, -1), ...pathTo(to.pv, j).reverse()];
      // A junction is a through-route, not a detour down a spur and back along it.
      if (new Set(path).size !== path.length) continue;
      best = { cells: path, via }; bestCost = cost;
    }
    return best ?? { cells };
  };
  const at = (p: Placed): Pt => [p.x, p.y];
  const edges: [number, number][] = [];
  if (nodes.length > 1) {
    const inT = new Set([0]);
    while (inT.size < nodes.length) {
      let best: [number, number, number] | null = null;
      for (const i of inT) for (let j = 0; j < nodes.length; j++) if (!inT.has(j)) { const d = dist(at(nodes[i]), at(nodes[j])); if (!best || d < best[2]) best = [i, j, d]; }
      inT.add(best![1]); edges.push([best![0], best![1]]);
    }
  }
  const obstacles = terr.filter((p) => ["mountains", "hills", "lake", "sea", "marsh"].includes(p.type));
  /** Lays a routed road: marks the ground, finds bridges and measures it. */
  const lay1 = (a: Placed, b: Placed, { cells, via }: RoadPath, roadId?: string) => {
    for (const c of cells) onRoad[c] = 1;
    const line = [at(a), ...cells.slice(1, -1).map((c) => pts[c]), at(b)].map(round1);
    const junctionIndex = via ? cells.indexOf(del.find(via.x, via.y)) : undefined;
    if (via && junctionIndex !== undefined) {
      line[junctionIndex] = at(via);
      usedCrossroads.add(via.id);
      rule(`The road from ${a.name} to ${b.name} uses ${via.name}.`, via.id);
    }
    for (const end of [a, b]) if (end.type === "crossroads") usedCrossroads.add(end.id);
    for (let k = 1; k < cells.length - 1; k++) if (river[cells[k]] && !river[cells[k - 1]]) {
      const [x0, y0] = pts[cells[k - 1]], [x1, y1] = pts[cells[k + 1]];
      bridgeCells.set(cells[k], { angle: Math.atan2(y1 - y0, x1 - x0), road: roads.length });
    }
    let len = 0;
    for (let k = 1; k < line.length; k++) len += dist(line[k], line[k - 1]);
    const kmLen = Math.round(len * kmPx * 10) / 10;
    roads.push({ points: line, fromId: a.id, toId: b.id, km: kmLen, ...(roadId ? { roadId } : {}), ...(junctionIndex !== undefined ? { junctionIndex } : {}), class: "path", flow: 0 });
    return { len, kmLen };
  };
  for (const [i, j] of edges) {
    const a = nodes[i], b = nodes[j], path = route(del.find(a.x, a.y), del.find(b.x, b.y));
    if (!path) { warn(`No land route between ${a.name} and ${b.name}. Travel there would be by boat.`); continue; }
    const { len, kmLen } = lay1(a, b, path);
    rule(`${a.name} to ${b.name}: ${Math.round(kmLen)} km by road, about ${daysPhrase(kmLen / 30)} on foot, ${daysPhrase(kmLen / 60).replace(/ days?$/, "")} on horseback.`);
    const ratio = len / dist(at(a), at(b));
    if (ratio > 1.35) {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const ob = [...obstacles].sort((p, q) => nearness(p.blobs, mx, my) - nearness(q.blobs, mx, my))[0];
      rule(`The road from ${a.name} to ${b.name} bends ${ob ? `around ${ob.name} ` : ""}and is ${Math.round((ratio - 1) * 100)}% longer than a straight line.`);
    }
  }
  // Roads the author drew come on top of the tree, over the same cost, unless the two are already joined.
  const chosen = new Map<number, RoadClass>();
  for (const r of input.roads ?? []) {
    const a = byId.get(r.fromId), b = byId.get(r.toId);
    if (!a || !b || a === b) continue;
    if (waterPlace(a) || waterPlace(b)) { warn(`No land route between ${a.name} and ${b.name}, so the road you drew is not shown.`); continue; }
    const joined = roads.find((o) => (o.fromId === a.id && o.toId === b.id) || (o.fromId === b.id && o.toId === a.id));
    if (joined) { joined.roadId ??= r.id; if (r.roadClass) chosen.set(roads.indexOf(joined), r.roadClass); continue; }
    const path = route(del.find(a.x, a.y), del.find(b.x, b.y));
    if (!path) { warn(`No land route between ${a.name} and ${b.name}, so the road you drew is not shown.`); continue; }
    if (r.roadClass) chosen.set(roads.length, r.roadClass);
    rule(`A road runs from ${a.name} to ${b.name}, ${Math.round(lay1(a, b, path, r.id).kmLen)} km.`);
  }
  for (const p of junctions) if (!usedCrossroads.has(p.id)) warn(`${p.name} is not used by a nearby road. Move it nearer a route or connect it manually; roads only prefer crossroads within a 35% terrain-cost detour.`, p.id);
  // How much each road carries, between the places it joins: the busiest are drawn as kings' roads, the quietest as footpaths.
  const traffic = roadTraffic(roads.map(({ fromId, toId, km }, i) => ({ fromId, toId, km, roadClass: chosen.get(i) })), (id) => {
    const p = byId.get(id);
    return !p || p.type === "crossroads" ? 0 : settlements[id]?.population ?? (p.type === "castle" ? 300 : 120);
  });
  roads.forEach((road, i) => { road.class = traffic[i].class; road.flow = traffic[i].flow; });
  traffic.forEach(({ class: cls, pair }, i) => {
    if (cls !== "king" || chosen.has(i) || !pair) return;
    rule(`The road from ${nameOf(roads[i].fromId)} to ${nameOf(roads[i].toId)} is a king's road: it carries the most trade, chiefly between ${nameOf(pair[0])} and ${nameOf(pair[1])}.`);
  });
  const bridgeScale: Record<RoadClass, number> = { king: 1.35, road: 1, track: 0.85, path: 0.7 };
  const bridges: Spot[] = [...bridgeCells].map(([c, { angle, road }]) => ({ x: f1(pts[c][0]), y: f1(pts[c][1]), angle: f1((angle * 180) / Math.PI), scale: bridgeScale[roads[road].class] }));
  if (bridges.length) rule(`Roads cross rivers in ${bridges.length} place${bridges.length > 1 ? "s" : ""}, so ${bridges.length > 1 ? "bridges were" : "a bridge was"} drawn.`);

  // realms and regions claim the land nearest their settlements
  const land = claimLand({ lay, mesh, e, mw, river, water, step });
  log.push(...land.log);

  // Each settlement's ring: its outline drawn at least as big as a symbol of its kind, which its houses, wall and fields keep to.
  type Ring = { kind: Kind; ring: Pt[]; rMin: number; radius: number; population: number; has: (x: number, y: number) => boolean };
  const rings = new Map<string, Ring>();
  for (const s of sets) {
    const population = settlements[s.id]?.population ?? (s.type === "castle" ? 1000 : 300), kind = kindOf(s.type, population), rMin = minRadius(kind, population);
    const outline = footprints.get(s.id)?.outline ?? lay.hulls.get(s.id) ?? [];
    const wet = (x: number, y: number) => water[nearest(x, y)] === 1;
    let ring = kind !== "castle" && outline.length > 2 ? ringOf(outline, rMin) : circleRing([s.x, s.y], rMin);
    if (ring.some(([x, y]) => wet(x, y))) { const c = polygonCentroid(ring) as Pt; ring = ashore(ring, wet(c[0], c[1]) ? [s.x, s.y] : c, wet); }
    ring = thin(ring);
    rings.set(s.id, { kind, ring, rMin, radius: Math.sqrt(Math.abs(polygonArea(ring)) / Math.PI), population, has: region(ring).has });
  }
  // where symbols may not go
  const blocked = new Uint8Array(n);
  // Cells in or just outside a ring (a cell is about 15 px wide) keep their trees and rocks to themselves.
  const ringsSwollen = [...rings.values()].map(({ ring, radius }) => region(swell(ring, 7 / Math.max(radius, 1))).has);
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    for (const s of drawn) if (footprints.has(s.id) ? footprints.get(s.id)!.has(x, y) : s.blobs.some((b, k) => Math.hypot(x - b.x, y - b.y) < (k ? Math.max(22, b.r) : 22))) { blocked[i] = 1; break; }
    if (!blocked[i]) for (const [id] of hullList) if (lay.regions.get(id)!.has(x, y)) { blocked[i] = 1; break; }
    if (!blocked[i]) for (const swollen of ringsSwollen) if (swollen(x, y)) { blocked[i] = 1; break; }
  }
  // Farmland round the settlements, on open, dry, gentle ground off the roads and rivers; its cells are then closed to trees and rocks.
  const nearRiver = nearLines(rivers.map((r) => r.pts), RIVER_CLEAR + 2), nearRoadLine = nearLines(roads.map((r) => r.points), 3.5);
  const fields = buildFields([...rings].map(([id, r]) => ({ id, kind: r.kind, ring: r.ring })), S, (x, y) => {
    if (x < 8 || y < 8 || x > W - 8 || y > H - 8) return false;
    const c = nearest(x, y);
    return !water[c] && fw[c] <= 0.45 && !(mw[c] > 0.2) && e[c] < 0.44 && e[c] > 0.03 && !nearRiver(x, y);
  }, nearRoadLine);
  for (const { points: [a, b, c, d] } of fields) for (const v of [0.15, 0.5, 0.85]) for (const u of [0.15, 0.5, 0.85]) {
    const top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], bottom = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
    const cell = nearest(top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v);
    if (cell >= 0) blocked[cell] = 1;
  }
  // The coast and the ground sampled on a grid, with the distance to the shore: the waves keep to deep water and the ink follows the coast.
  const segs = coastSegs(mesh, water), coast = coastLines(chain(segs));
  const grid = reliefOf(ground, () => sampleRelief(mesh, { e, fw, mw, water, coast: segs }, W, H, groundKey(ground, W, H), S));
  const gl: [number, number, string, number][] = [];
  const waves: Pt[] = [];
  let treeline = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i], h = hash2(i, 3, S);
    if (water[i]) {
      // A few small waves, of three kinds, in open water only: past the ripples, and never in a lake. No two stand close.
      if (h < 0.09 && shoreAt(grid, x, y) > WAVE_OFFSHORE && !lakeAt(grid, x, y) && !waves.some((w) => Math.hypot(w[0] - x, w[1] - y) < WAVE_APART)) {
        waves.push([x, y]);
        gl.push([x + (hash2(i, 7, S) - 0.5) * 8, y + (hash2(i, 8, S) - 0.5) * 8, `g-wave${1 + Math.floor(hash2(i, 9, S) * 3)}`, 0.85 + hash2(i, 10, S) * 0.4]);
      }
      continue;
    }
    if (blocked[i]) continue;
    if (e[i] > 0.68 && fw[i] > 0.28) treeline++;
    if (e[i] > 0.68) continue;
    if (fw[i] > 0.28) continue;
    if (e[i] > 0.5) continue;
    // Marsh: tufts of reeds, and little pools of water, scattered a little off their cell's middle.
    if (mw[i] > 0.3 && h < 0.7) gl.push([x + (hash2(i, 11, S) - 0.5) * 9, y + (hash2(i, 12, S) - 0.5) * 9, h < 0.3 ? "g-reed" : "g-bog", 0.85 + hash2(i, 13, S) * 0.35]);
  }
  const mountains = terr.filter((p) => p.type === "mountains");
  for (const p of terr.filter((p) => p.type === "forest")) if (treeline && mountains.some((q) => p.blobs.some((a) => q.blobs.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r)))) rule(`${p.name} thins out where the ground climbs past the tree line.`);
  // Relief is laid on the ground's structure rather than cell by cell, once per world.
  const relief = buildRelief({ mesh, seed: S, e, mt, fw, water, blocked, onRoad, rivers: rivers.map((r) => r.pts), elevation });
  const forest = buildForest({ mesh, seed: S, e, mt, fw, mw, water, blocked, onRoad, rivers: rivers.map((r) => r.pts), elevation });
  const meadow = buildMeadow({ mesh, seed: S, e, mt, fw, mw, water, blocked, onRoad, rivers: rivers.map((r) => r.pts), elevation }, [...relief.glyphs, ...forest.glyphs]);
  gl.push(...relief.glyphs, ...forest.glyphs, ...meadow);
  gl.sort((a, b) => a[1] - b[1]);

  // The settlements drawn as little towns: roofs, a church, a keep or a quay, laid out in the ring, with a wall of ink round those that have one.
  /** The wall a settlement is drawn with: the author's choice, else a wall for a city and a palisade for the rest; none if the author took it away. */
  const wallKind = (s: Placed): "wall" | "palisade" | null => {
    const style = lay.tree.byId.get(s.id)?.wall ?? "auto";
    return style === "none" ? null : style === "palisade" ? "palisade" : style === "auto" ? (s.type === "city" ? "wall" : "palisade") : "wall";
  };
  const houses: Spot[] = [], walls: World["walls"] = [];
  const castleIn = (s: Placed) => sets.some((c) => c.type === "castle" && c !== s && rings.get(s.id)?.has(c.x, c.y));
  for (const s of sets) {
    const r = rings.get(s.id);
    if (!r) continue;
    const info = settlements[s.id], outline = footprints.get(s.id)?.outline ?? lay.hulls.get(s.id) ?? [], kind = wallKind(s);
    if (info) info.ring = r.ring.map(round1);
    const inCity = s.type === "castle" && sets.some((c) => c.type === "city" && rings.get(c.id)?.has(s.x, s.y));
    const incident = roads.filter((road) => road.fromId === s.id || road.toId === s.id).map((road) => (road.fromId === s.id ? road.points : [...road.points].reverse()));
    const placed = vignette({
      roads: incident, id: s.id, kind: r.kind, population: r.population, seed: S, ring: r.ring, rMin: r.rMin, at: [s.x, s.y], port: s.type === "port",
      ok: (x, y) => !water[nearest(x, y)], water: (x, y) => water[nearest(x, y)] === 1, keep: !castleIn(s),
    });
    for (const spot of placed) houses.push(inCity ? { ...spot, scale: 0.72 } : spot);
    if (lay.hulls.has(s.id) && kind && outline.length) {
      const gates = gatesOf(r.ring, incident), scale = Math.round(Math.max(0.55, Math.min(1, r.radius / 20)) * 100) / 100;
      walls.push({ placeId: s.id, kind, points: footprints.has(s.id) ? outline : outline.map(round1), scale, gates, towers: kind === "wall" ? wallTowers(r.ring, gates, 4.4 * scale) : [] });
    }
  }
  houses.sort((a, b) => a.y - b.y);


  const markers: Marker[] = [];
  for (const p of crossroads) markers.push({ id: p.id, x: p.x, y: p.y, icon: icons.crossroads, scale: 1, ...(p.auto ? { auto: true } : {}) });
  for (const s of sets) markers.push({ id: s.id, x: s.x, y: s.y, icon: `g-mark-${s.type === "port" || s.type === "castle" ? s.type : rings.get(s.id)?.kind ?? s.type}`, scale: 1, ...(s.auto ? { auto: true } : {}) });
  for (const p of inner) if (p.type !== "district") markers.push({ id: p.id, x: p.x, y: p.y, icon: icons[p.type] ?? "g-district", scale: settle.has(p.id) ? 0.8 : 1, ...(p.auto ? { auto: true } : {}) });

  const labels: Label[] = [];
  for (const p of crossroads.filter((p) => !p.unnamed)) labels.push({ id: p.id, text: p.name, x: p.x + 13, y: p.y + 5, kind: "inner", at: [p.x, p.y] });
  for (const p of terr.filter((p) => !p.unnamed)) {
    const sea = p.type === "sea" || p.type === "lake";
    // The label sits where the shape of all its blobs is widest, and elsewhere along it when icons or names crowd that.
    const big = p.blobs.reduce((a, b) => (b.r > a.r ? b : a)), round = p.blobs.filter((b) => b.r > 0), outline = round.length ? unionOutline(connect(round), 5) : null;
    const spots = outline ? poles([outline], 4) : [];
    const pole = spots[0]?.room ? spots[0] : undefined, chars = [...p.name].length || 1, spacing = sea ? 0.32 : SPACING;
    const want = sea ? 24 : Math.max(12, Math.min(19, big.r / 7)), fit = pole ? (3.2 * pole.room) / (chars * (0.55 + spacing)) : want;
    const size = f1(sea ? Math.min(want, Math.max(14, fit)) : Math.min(want, Math.max(DISTRICT_MIN, fit)));
    const at = (q: { x: number; y: number }): Pt => [f1(q.x), f1(q.y + size * 0.3)];
    const alt: Pt[] = pole ? spots.slice(1).map(at) : [...p.blobs.filter((b) => b !== big).sort((a, b) => b.r - a.r).map((b): Pt => [f1(b.x), f1(b.y)]), [f1(big.x - big.r * 0.5), f1(big.y)], [f1(big.x + big.r * 0.5), f1(big.y)]];
    const [x, y] = pole ? at(pole) : [f1(big.x), f1(big.y)];
    const axis: Pt[] = outline ?? round.flatMap((b) => Array.from({ length: 12 }, (_, i): Pt => [b.x + Math.cos(i * Math.PI / 6) * b.r, b.y + Math.sin(i * Math.PI / 6) * b.r])), tilt = labelTilt(axis);
    labels.push({ id: p.id, text: p.name, x, y, alt, kind: sea ? "sea" : "terrain", size, sub: p.type, ...(tilt ? { tilt } : {}), ...(pole ? { room: f1(pole.room) } : {}) });
  }
  for (const s of sets.filter((s) => !s.unnamed)) {
    const h = lay.hulls.get(s.id);
    // With several blobs the name sits above the wall near the city's own spot, not above a far blob.
    const shown = rings.get(s.id)?.ring ?? h;
    const near = shown && s.blobs.length > 1 ? shown.filter((p) => Math.abs(p[0] - s.x) <= 40) : shown;
    const hh = near?.length ? near : shown ?? [];
    if (s.type === "city" && h) labels.push({ id: s.id, text: s.name, x: f1(s.x), y: f1(Math.min(...hh.map((p) => p[1])) - 9), kind: "city", at: [f1(s.x), f1(s.y)], around: [f1(Math.min(...hh.map((p) => p[0]))), f1(Math.min(...hh.map((p) => p[1]))), f1(Math.max(...hh.map((p) => p[0]))), f1(Math.max(...hh.map((p) => p[1])))] });
    else labels.push({ id: s.id, text: s.name, x: f1(s.x + 13), y: f1(s.y + 5), kind: "settlement", sub: s.type, at: [f1(s.x), f1(s.y)] });
  }
  for (const p of inner.filter((p) => !p.unnamed)) {
    const orphan = p.type === "district" && !settle.has(p.id);
    // A district inside a settlement has no icon of its own here, so its name waits for the city view.
    if (p.type === "district" && !orphan) continue;
    // An orphan district has no ground to fit its name to: it stays at its marker, at the smallest size.
    labels.push({ id: p.id, text: p.name, x: f1(p.x), y: f1(p.y + (p.type === "district" ? 3 : 17)), ...(p.type === "district" ? { kind: "district", size: DISTRICT_MIN } : { kind: "inner", at: [p.x, p.y] as Pt }), ...(orphan ? { warn: true } : {}) });
  }

  const rivered = rivers.map((r) => ({ points: r.pts.map(round1), width: Math.round(r.w * 100) / 100 }));
  const shore = shoreOf(grid, () => ({ key: grid.key, ripples: ripplesOf(grid, S), coast: inkCoast(coast, grid, S), rivers: inkRivers(rivered, grid, S) }));
  const idx = (f: (i: number) => boolean) => cellsPath(mesh, cellsWhere(n, f));
  const world: World = {
    width: W, height: H,
    settlements,
    areas: {
      shade: relief.shade,
      forest: forest.canopy, forestHeart: forest.heart,
      marsh: idx((i) => !water[i] && mw[i] > 0.3),
      water: idx((i) => !!water[i]),
    },
    relief: grid,
    coast, shore,
    ridges: relief.spines,
    rivers: rivered,
    roads, bridges, walls, houses, fields, territories: land.territories, borders: land.borders,
    glyphs: gl.map(([x, y, icon, scale]): Glyph => ({ x: f1(x), y: f1(y), icon, scale: Math.round(scale * 100) / 100 })),
    markers, labels: keepOnSheet(labels.concat(land.labels), W, H), ranks: ranksOf(input.places), autoPlaced: lay.autoPlaced, conditionChecks: [], log,
  };
  const out: Solved = { world, lay, mesh, e, fw, water, claim: land.claim, outlines, footprints, capFootprints, down, step: (c, m) => step(c, m), kmPx };
  const checks = checkConditions(out);
  log.push(...checks.log);
  world.conditionChecks = checks.items;
  return out;
}
