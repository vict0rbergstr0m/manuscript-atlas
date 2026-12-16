/** What the text says about where a place lies: checks against the built map, the zone that meets them, and spots for places that have none. */
import { conditionDirections, describeCondition, directionWord, distanceWords, modeWord, type Condition } from "../schema/conditions";
import { percentY, toSheet, type Pt } from "./geometry";
import { Heap } from "./heap";
import { areaOf, inArea, isInner, isSettlement, isTerrain, isTerritory, nearness } from "./layout";
import { cellsPath, finder } from "./mesh";
import { hash2, idNum } from "./noise";
import { daysPhrase, travelDays, type TravelMode } from "./travel";
import type { ConditionCheck, LogEntry, MapInput, MapPlace } from "./types";
import type { Solved } from "./world";

/** Where a place is, in sheet px, by ID. */
type At = (id: string) => Pt | undefined;
type Verdict = { ok: boolean; gaps: string[]; /** How far from the middle of what is asked; lower is better. */ miss: number };

const TOLERANCE = 0.05;
/** In-sight reaches this far in a straight line, in km. */
const SIGHT_KM = 30;
/** Higher than this is mountain: nothing is seen across it. */
const PEAK = 0.68;

const cache = new WeakMap<Solved, Map<string, Float64Array | Uint8Array>>();
const cached = <T extends Float64Array | Uint8Array>(g: Solved, key: string, make: () => T) => {
  let map = cache.get(g);
  if (!map) cache.set(g, map = new Map());
  let hit = map.get(key) as T | undefined;
  if (!hit) map.set(key, hit = make());
  return hit;
};

/** Km from `from` to every cell along the cheapest ground (the roads' cost), or over water for a ship. Infinity where there is no way. */
function routeKm(g: Solved, from: number, ship: boolean) {
  return cached(g, `${from}:${ship ? "ship" : "land"}`, () => {
    const { nb, pts, n } = g.mesh, cost = new Float64Array(n).fill(Infinity), len = new Float64Array(n).fill(Infinity), q = new Heap();
    cost[from] = 0; len[from] = 0; q.push(0, from);
    while (q.size) {
      const c = q.pop();
      // A ship sails on water; land at either end is only a landing.
      if (ship && c !== from && !g.water[c]) continue;
      for (const m of nb[c]) {
        if (!ship && g.water[m]) continue;
        const L = Math.hypot(pts[m][0] - pts[c][0], pts[m][1] - pts[c][1]), nd = cost[c] + (ship ? L : g.step(c, m));
        if (nd < cost[m]) { cost[m] = nd; len[m] = len[c] + L; q.push(nd, m); }
      }
    }
    return len.map((px) => px * g.kmPx);
  });
}

/** Cells downstream of `from`, following the drainage to water, with their neighbours. */
function downstream(g: Solved, from: number) {
  return cached(g, `${from}:down`, () => {
    const out = new Uint8Array(g.mesh.n);
    for (let c = from, guard = 0; g.down[c] >= 0 && !g.water[c] && guard < g.mesh.n; guard++) {
      c = g.down[c];
      out[c] = 1;
      for (const m of g.mesh.nb[c]) if (m !== from) out[m] = 1;
    }
    out[from] = 0;
    return out;
  });
}

/** Cells whose water runs down past `from`. */
function upstream(g: Solved, from: number) {
  return cached(g, `${from}:up`, () => {
    const { n, nb } = g.mesh, hit = new Set([from, ...nb[from]]), memo = new Int8Array(n).fill(-1), out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const path: number[] = [];
      let c = i, found = 0;
      for (let guard = 0; guard < n; guard++) {
        if (memo[c] >= 0) { found = memo[c]; break; }
        path.push(c);
        if (hit.has(c)) { found = 1; break; }
        if (g.down[c] < 0 || g.water[c]) break;
        c = g.down[c];
      }
      for (const p of path) memo[p] = found;
      out[i] = found;
    }
    out[from] = 0;
    return out;
  });
}

const coastal = (g: Solved, c: number) => !g.water[c] && g.mesh.nb[c].some((m) => g.water[m]);

/** Samples along the straight line between two points: how many were water, and whether a peak lay between. */
function between(g: Solved, a: Pt, b: Pt) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(2, Math.ceil(L / 4));
  let water = 0, peak = false;
  const near = finder(g.mesh);
  for (let k = 1; k < steps; k++) {
    const c = near(a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps);
    if (g.water[c]) water++;
    else if (g.e[c] > PEAK && k > 1 && k < steps - 1) peak = true;
  }
  return { water, peak, length: L };
}

/** Whether a point lies inside a place: a terrain's blobs, a settlement's walls or ground, a realm's or region's land. */
function inside(g: Solved, target: string, cell: number, p: Pt) {
  const t = g.lay.byId.get(target);
  if (!t) return false;
  if (isTerritory(t.type)) {
    const owner = g.claim.ids[g.claim.deep[cell]];
    return owner !== undefined && (owner === target || g.lay.tree.ancestors(owner).includes(target));
  }
  if (isTerrain(t.type)) return nearness(t.blobs, p[0], p[1]) <= 1;
  const footprint = g.footprints.get(target);
  if (footprint) return footprint.has(...p);
  const area = areaOf(g.lay.tree, g.lay.pos, target, g.lay.H, undefined, false, g.kmPx * 1000);
  return !!area && inArea(area, p[0], p[1]);
}

const angleBetween = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

type End = { id: string; name: string; p: Pt; cell: number };

/** Whether `from` stands as `condition` says relative to `to`. `explain` also words each gap. */
function judge(g: Solved, condition: Condition, from: End, to: End, explain: boolean): Verdict {
  const { kmPx } = g, gaps: string[] = [];
  const dx = from.p[0] - to.p[0], dy = from.p[1] - to.p[1], straight = Math.hypot(dx, dy) * kmPx;
  const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI;
  let ok = true, miss = 0;
  const fail = (gap: () => string) => { ok = false; if (explain) gaps.push(gap()); };
  const A = from.name, B = to.name;

  const d = condition.distance;
  if (d) {
    const mode: TravelMode | undefined = d.mode ?? (d.unit === "days" ? "foot" : undefined), ship = mode === "ship";
    const routed = routeKm(g, to.cell, ship)[from.cell];
    const known = Number.isFinite(routed), km = known ? routed : straight;
    const value = d.unit === "days" ? travelDays(km, mode!) : km;
    const low = d.min === undefined || value >= d.min * (1 - TOLERANCE), high = d.max === undefined || value <= d.max * (1 + TOLERANCE);
    const mid = d.min !== undefined && d.max !== undefined ? (d.min + d.max) / 2 : d.min !== undefined ? d.min * 1.25 : (d.max ?? 0) * 0.6;
    miss += Math.abs(value - mid) / Math.max(mid, 1);
    if (ship && !known) fail(() => `${A} and ${B} are not joined by water, so there is no sea route between them.`);
    else if (!low || !high) fail(() => {
      const how = !known ? "in a straight line, there being no land route" : ship ? "by sea" : "by road";
      return `${A} is ${Math.max(1, Math.round(km))} km from ${B} (${how}${mode ? `, about ${daysPhrase(travelDays(km, mode))} ${modeWord(mode)}` : ""}); the text says ${distanceWords(d)}.`;
    });
  }

  if (condition.direction) {
    const axis = conditionDirections.indexOf(condition.direction) * 45, off = angleBetween(bearing, axis);
    miss += off / 45;
    if (straight < 0.01 || off > 45 + 1e-6) fail(() => `${A} is ${Math.max(1, Math.round(straight))} km ${directionWord(conditionDirections[Math.round(((bearing + 360) % 360) / 45) % 8])} of ${B}; the text says ${directionWord(condition.direction!)}.`);
  }

  switch (condition.relation) {
    case "across-sea": {
      const way = between(g, to.p, from.p);
      if (g.water[from.cell] || way.water * 4 < 8) fail(() => `No water lies between ${A} and ${B}; the text says across the sea.`);
      break;
    }
    case "coast": {
      const target = g.lay.byId.get(to.id), sea = target && (target.type === "sea" || target.type === "lake");
      if (!coastal(g, from.cell)) fail(() => `${A} stands inland; the text says on the coast.`);
      else if (sea && nearness(target.blobs, from.p[0], from.p[1]) > 1.35) fail(() => `${A} is not on the shore of ${B}.`);
      break;
    }
    case "in":
      if (!inside(g, to.id, from.cell, from.p)) fail(() => `${A} lies outside ${B}; the text says inside.`);
      break;
    case "in-sight": {
      const way = between(g, to.p, from.p);
      if (straight > SIGHT_KM) fail(() => `${A} is ${Math.round(straight)} km from ${B}, too far to be in sight.`);
      else if (way.peak) fail(() => `A mountain stands between ${A} and ${B}, so they are not in sight of each other.`);
      break;
    }
    case "upriver":
      if (!upstream(g, to.cell)[from.cell]) fail(() => `${A} does not lie upriver of ${B}.`);
      break;
    case "downriver":
      if (!downstream(g, to.cell)[from.cell]) fail(() => `${A} does not lie downriver of ${B}.`);
      break;
  }
  return { ok, gaps, miss };
}

const endOf = (g: Solved, id: string, p: Pt, name = g.lay.byId.get(id)?.name ?? id): End => ({ id, name, p, cell: g.mesh.del.find(p[0], p[1]) });

/** How each condition of every placed place fares, as log lines and for the card of the selected place. */
export function checkConditions(g: Solved) {
  const log: LogEntry[] = [], items: ConditionCheck[] = [];
  for (const placed of g.lay.placed) {
    const place = g.lay.tree.byId.get(placed.id);
    place?.conditions?.forEach((condition, index) => {
      const target = g.lay.byId.get(condition.to);
      if (!target || condition.to === placed.id) {
        items.push({ placeId: placed.id, index, ok: null, text: `${g.lay.tree.byId.get(condition.to)?.name ?? "That place"} is not on the map yet.` });
        return;
      }
      const verdict = judge(g, condition, endOf(g, placed.id, [placed.x, placed.y], placed.name), endOf(g, target.id, [target.x, target.y], target.name), true);
      const text = verdict.ok ? `✓ ${placed.name}: ${describeCondition(condition, target.name).replace(/^./, (c) => c.toLowerCase())}.` : verdict.gaps.join(" ");
      items.push({ placeId: placed.id, index, ok: verdict.ok, text });
      log.push({ level: verdict.ok ? "rule" : "warn", text });
    });
  }
  return { log, items };
}

/** The conditions of a place whose target is on the map, with where that target is. */
function usable(g: Solved, place: MapPlace, at: At) {
  return (place.conditions ?? []).flatMap((condition) => {
    const p = at(condition.to);
    return p && condition.to !== place.id ? [{ condition, to: endOf(g, condition.to, p) }] : [];
  });
}

const fits = (g: Solved, place: MapPlace, cell: number) =>
  (!g.water[cell] || place.type === "sea" || place.type === "lake") &&
  (!isSettlement(place.type) || g.e[cell] < 0.68);

/** The cells where a place meets all its conditions, as a path for drawing (sheet px). Null if it has no condition to measure. */
export function conditionZone(g: Solved, placeId: string): { cells: number[]; d: string } | null {
  const place = g.lay.tree.byId.get(placeId);
  if (!place) return null;
  const rules = usable(g, place, (id) => g.lay.pos.get(id));
  if (!rules.length) return null;
  const cells: number[] = [];
  for (let i = 0; i < g.mesh.n; i++) {
    if (!fits(g, place, i)) continue;
    const from: End = { id: placeId, name: place.name, p: g.mesh.pts[i], cell: i };
    if (rules.every(({ condition, to }) => judge(g, condition, from, to, false).ok)) cells.push(i);
  }
  return { cells, d: cellsPath(g.mesh, cells) };
}

/** What a place would not meet if it stood at (x, y) percent: one sentence per gap. */
export function conditionGaps(g: Solved, placeId: string, x: number, y: number): string[] {
  const place = g.lay.tree.byId.get(placeId);
  if (!place) return [];
  const from = endOf(g, placeId, toSheet(x, y, g.lay.H), place.name);
  return usable(g, place, (id) => g.lay.pos.get(id)).flatMap(({ condition, to }) => judge(g, condition, from, to, true).gaps);
}

/**
 * Gives each unplaced place that has conditions a spot in the zone that meets them, the best-fitting cell (nearest the middle of what the
 * text asks, ties broken by a seeded hash). The spot is kept inside a placed parent. Places whose targets are not on the map are left alone.
 */
export function withConditionSpots(input: MapInput, solveBase: (input: MapInput) => Solved): MapInput {
  const placed = (p: MapPlace) => Number.isFinite(p.x) && Number.isFinite(p.y);
  const pending = input.places.filter((p) => !p.hidden && p.conditions?.length && !placed(p) && !p.unnamed && !isTerritory(p.type) && !isInner(p.type)).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pending.length) return input;
  const g = solveBase(input), waiting = new Set(pending.map(({ id }) => id));
  const spots = new Map<string, { p: Pt; pct: { x: number; y: number } }>();
  const at: At = (id) => spots.get(id)?.p ?? (waiting.has(id) ? undefined : g.lay.pos.get(id));

  for (let strict = true; ;) {
    let progress = false;
    for (const place of pending) {
      if (spots.has(place.id)) continue;
      const rules = usable(g, place, at);
      if (!rules.length || (strict && rules.length < place.conditions!.filter(({ to }) => to !== place.id).length)) continue;
      const spot = bestSpot(g, place, rules, at, input.seed, [...spots.values()].map(({ p }) => p));
      if (spot) { spots.set(place.id, spot); progress = true; }
    }
    if (progress) strict = true;
    else if (strict) strict = false;
    else break;
  }
  if (!spots.size) return input;
  const condAuto = Object.fromEntries([...spots].map(([id, { pct }]) => [id, pct]));
  return { ...input, places: input.places.map((p) => condAuto[p.id] ? { ...p, ...condAuto[p.id] } : p), condAuto: { ...input.condAuto, ...condAuto } };
}

function bestSpot(g: Solved, place: MapPlace, rules: ReturnType<typeof usable>, at: At, seed: number, taken: Pt[]) {
  const { pts, n } = g.mesh, H = g.lay.H, tree = g.lay.tree;
  const parent = tree.ancestors(place.id).find((a) => g.lay.pos.has(a) && !isTerritory(tree.byId.get(a)!.type));
  const footprint = parent === undefined ? undefined : g.footprints.get(parent);
  const area = parent === undefined || footprint ? null : areaOf(tree, g.lay.pos, parent, H, new Set([place.id, ...tree.descendants(place.id)]), true, g.kmPx * 1000);
  const others = [...g.lay.pos.values(), ...taken], salt = idNum(place.id);
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < n; i++) {
    if (!fits(g, place, i) || (footprint && !footprint.has(...pts[i])) || (area && !inArea(area, pts[i][0], pts[i][1]))) continue;
    const from: End = { id: place.id, name: place.name, p: pts[i], cell: i };
    let score = 0, ok = true;
    for (const { condition, to } of rules) {
      const verdict = judge(g, condition, from, to, false);
      if (!verdict.ok) { ok = false; break; }
      score += verdict.miss;
    }
    if (!ok) continue;
    if (others.some((q) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]) < 12)) score += 0.5;
    score += hash2(i, salt, seed) * 0.05;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  if (best < 0) return null;
  // The stored precision, as the layout rounds it.
  const px = Math.round(pts[best][0]) / 10, py = percentY(pts[best][1], H);
  return { p: [px * 10, (py * H) / 100] as Pt, pct: { x: px, y: py } };
}
