import { polygonHull } from "d3-polygon";
import { leadsTo, type PlaceType } from "../schema/place-types";
import { percentY, region, sheetHeight, toSheet, type Pt, type Region } from "./geometry";
import { idNum, rng } from "./noise";
import type { MapInput, MapPlace } from "./types";
import { connect, unionOutline, type Circle } from "./union";

export const terrainTypes = ["sea", "lake", "forest", "mountains", "hills", "marsh"] as const;
export type TerrainType = typeof terrainTypes[number];
export const settlementTypes: PlaceType[] = ["city", "town", "village", "port", "castle"];
/** Drawn inside a settlement. Rooms are listed in the city view but have no map spot of their own. */
export const innerTypes: PlaceType[] = ["district", "inn", "temple", "building", "room"];
export const isTerrain = (t: PlaceType) => (terrainTypes as readonly string[]).includes(t);
export const isSettlement = (t: PlaceType) => settlementTypes.includes(t);
export const isInner = (t: PlaceType) => innerTypes.includes(t);
/** Realms and regions own land; they have no area of their own to hold children in. */
export const isTerritory = (t: PlaceType) => t === "realm" || t === "region";

/** Default terrain radius in percent of map width (the prototype's 260, 60, 110, 130, 95, 80 px). */
export const defaultReach: Record<TerrainType, number> = { sea: 26, lake: 6, forest: 11, mountains: 13, hills: 9.5, marsh: 8 };
/** Radius around a point parent such as an inn, in sheet px. */
export const POINT_AREA = 30;

/** A place with a position, in sheet px. */
export type Placed = { id: string; name: string; type: PlaceType; x: number; y: number; r: number; auto: boolean; unnamed?: boolean;
  conditions?: MapPlace["conditions"];
  /** The place's own spot first, then its extra blobs, in sheet px. The first one's `r` is `r`, which is 0 for a place that has no reach of its own. */
  blobs: Circle[] };

export type Area = { kind: "polygon"; points: Pt[] } | { kind: "circle"; cx: number; cy: number; r: number } | { kind: "circles"; circles: Circle[] };

export function buildTree(places: MapPlace[]) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const raw = new Map(places.map((p) => [p.id, p.parentId]));
  // Missing parents and cycles are ignored here; the merge reports them.
  const parent = new Map<string, string>();
  for (const p of places) if (p.parentId !== undefined && p.parentId !== p.id && byId.has(p.parentId) && !leadsTo(raw, p.parentId, p.id)) parent.set(p.id, p.parentId);
  const kids = new Map<string, string[]>();
  for (const [id, par] of parent) { const l = kids.get(par); if (l) l.push(id); else kids.set(par, [id]); }
  const order = new Map(places.map((p, i) => [p.id, i]));
  const descendants = (id: string) => {
    const out: string[] = [];
    for (const stack = [...(kids.get(id) ?? [])]; stack.length;) { const c = stack.pop()!; out.push(c); stack.push(...(kids.get(c) ?? [])); }
    return out.sort((a, b) => order.get(a)! - order.get(b)!);
  };
  const ancestors = (id: string) => { const out: string[] = []; for (let a = parent.get(id); a !== undefined; a = parent.get(a)) out.push(a); return out; };
  return { byId, parent, kids, descendants, ancestors };
}
export type Tree = ReturnType<typeof buildTree>;

export const reachPx = (p: MapPlace) => isTerrain(p.type) ? (p.reach && p.reach > 0 ? p.reach : defaultReach[p.type as TerrainType]) * 10 : 0;
/** A place's own spot (at `at`, sheet px) and then its extra blobs, in sheet px. */
export const blobsOf = (p: MapPlace, at: Pt, H: number): Circle[] => [
  { x: at[0], y: at[1], r: isTerrain(p.type) ? reachPx(p) : p.reach && p.reach > 0 ? p.reach * 10 : 0 },
  ...(p.blobs ?? []).map((b): Circle => { const [x, y] = toSheet(b.x, b.y, H); return { x, y, r: b.reach * 10 }; }),
];
/** How far a point is from a place's nearest blob, as a share of that blob's reach. */
export const nearness = (blobs: Circle[], x: number, y: number) => Math.min(...blobs.map((b) => Math.hypot(x - b.x, y - b.y) / (b.r || 1)));
const isPlaced = (p: MapPlace) => Number.isFinite(p.x) && Number.isFinite(p.y);

const padOf = (type: PlaceType) => type === "city" ? 26 : 16;

/** The circles a wall or palisade encloses: the blobs of a place with extra ones, and what lies inside it. Null if it has no wall (or no extra blobs, when the plain hull is used). */
function footprint(tree: Tree, pos: Map<string, Pt>, id: string, H: number, exclude?: Set<string>, force = false): Circle[] | null {
  const s = tree.byId.get(id)!, at = pos.get(id);
  if (!at || !["city", "town", "port"].includes(s.type) || !s.blobs?.length) return null;
  const inside = tree.descendants(id).filter((d) => !exclude?.has(d));
  if (s.type !== "city" && !inside.length && !force) return null;
  const pad = padOf(s.type), blobs = blobsOf(s, at, H);
  return connect([{ ...blobs[0], r: Math.max(pad, blobs[0].r) }, ...blobs.slice(1),
    ...inside.map((d) => pos.get(d)).filter((p): p is Pt => !!p).map((p): Circle => ({ x: p[0], y: p[1], r: pad }))]);
}

/** Walls (city) or palisade (town, port with places inside) around a settlement and what lies in it. With extra blobs the wall follows their union. */
export function hullOf(tree: Tree, pos: Map<string, Pt>, id: string, H: number, exclude?: Set<string>, force = false) {
  const s = tree.byId.get(id)!, at = pos.get(id);
  if (!at || !["city", "town", "port"].includes(s.type)) return null;
  const circles = footprint(tree, pos, id, H, exclude, force);
  if (circles) return unionOutline(circles);
  const inside = tree.descendants(id).filter((d) => !exclude?.has(d));
  if (s.type !== "city" && !inside.length && !force) return null;
  const pad = padOf(s.type), ring: Pt[] = [];
  for (const q of [at, ...inside.map((d) => pos.get(d)).filter((p): p is Pt => !!p)])
    for (let a = 0; a < 12; a++) ring.push([q[0] + Math.cos((a * Math.PI) / 6) * pad, q[1] + Math.sin((a * Math.PI) / 6) * pad]);
  return polygonHull(ring) as Pt[] | null;
}

/** Where children may stand. A place with extra blobs holds them in the union of its blobs. */
export function areaOf(tree: Tree, pos: Map<string, Pt>, id: string, H: number, exclude?: Set<string>, force = false): Area | null {
  const at = pos.get(id), p = tree.byId.get(id);
  if (!at || !p) return null;
  const circles = footprint(tree, pos, id, H, exclude, force);
  if (circles) return { kind: "circles", circles };
  const hull = hullOf(tree, pos, id, H, exclude, force);
  if (hull) return { kind: "polygon", points: hull };
  if (p.blobs?.length) return { kind: "circles", circles: blobsOf(p, at, H).map((b, i) => (i || b.r ? b : { ...b, r: POINT_AREA })) };
  return { kind: "circle", cx: at[0], cy: at[1], r: isTerrain(p.type) ? reachPx(p) : POINT_AREA };
}

export const inArea = (a: Area, x: number, y: number) =>
  a.kind === "circle" ? Math.hypot(x - a.cx, y - a.cy) <= a.r : a.kind === "circles" ? a.circles.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r) : region(a.points).has(x, y);

export type Layout = {
  /** The sheet's height in px. */
  H: number;
  tree: Tree;
  /** Places with a position (given or automatic), in input order. */
  placed: Placed[]; byId: Map<string, Placed>;
  pos: Map<string, Pt>;
  hulls: Map<string, Pt[]>; regions: Map<string, Region>;
  /** Nearest settlement above each place, if any. */
  settle: Map<string, string>;
  autoPlaced: Record<string, { x: number; y: number }>;
};

export function layout(input: MapInput): Layout {
  const tree = buildTree(input.places), pos = new Map<string, Pt>(), H = sheetHeight(input.widthKm, input.heightKm);
  for (const p of input.places) if (!p.hidden && isPlaced(p)) pos.set(p.id, toSheet(p.x!, p.y!, H));
  const first = new Map<string, Pt[]>();
  for (const p of input.places) if (pos.has(p.id)) { const h = hullOf(tree, pos, p.id, H); if (h) first.set(p.id, h); }

  // Unplaced children get a seeded spot in their nearest placed ancestor's area, shallowest first.
  const autoPlaced: Layout["autoPlaced"] = { ...input.condAuto };
  const depth = (id: string) => tree.ancestors(id).length;
  const pending = input.places.filter((p) => !p.hidden && !pos.has(p.id) && !isTerritory(p.type) && !isInner(p.type)).sort((a, b) => depth(a.id) - depth(b.id) || (a.id < b.id ? -1 : 1));
  for (const p of pending) {
    const anc = tree.ancestors(p.id).find((a) => pos.has(a) && !isTerritory(tree.byId.get(a)!.type));
    if (anc === undefined) continue;
    const h = first.get(anc), area: Area = h ? { kind: "polygon", points: h } : areaOf(tree, pos, anc, H)!;
    const outer = tree.ancestors(p.id).map((a) => first.get(a)).find(Boolean), outerR = outer && region(outer);
    const areaR = area.kind === "polygon" ? region(area.points) : null;
    const R = rng(idNum(p.id) * 131 + input.seed);
    let pick: Pt | null = null;
    const box = area.kind === "circle" ? [area.cx - area.r, area.cy - area.r, area.r * 2, area.r * 2] : area.kind === "circles" ? bounds(area.circles.flatMap((c): Pt[] => [[c.x - c.r, c.y - c.r], [c.x + c.r, c.y + c.r]])) : bounds(area.points);
    for (let t = 0; t < 240 && !pick; t++) {
      let x = box[0] + R() * box[2], y = box[1] + R() * box[3];
      // Round to the stored precision first so the spot is still inside after saving.
      const px = Math.round(x) / 10, py = percentY(y, H);
      x = px * 10; y = (py * H) / 100;
      if (area.kind === "circle" ? Math.hypot(x - area.cx, y - area.cy) > area.r * 0.85 : area.kind === "circles" ? !area.circles.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r * 0.85) : !areaR!.has(x, y)) continue;
      if (t < 120 && outerR && !outerR.has(x, y)) continue;
      if (t < 160 && [...pos.values()].some((q) => Math.hypot(q[0] - x, q[1] - y) < 10)) continue;
      pick = [x, y];
    }
    pick ??= pos.get(anc)!;
    pos.set(p.id, pick);
    autoPlaced[p.id] = { x: Math.round(pick[0]) / 10, y: percentY(pick[1], H) };
  }

  const placed: Placed[] = [];
  for (const p of input.places) {
    const at = pos.get(p.id);
    if (at) placed.push({ id: p.id, name: p.name, type: p.type, x: at[0], y: at[1], r: reachPx(p), blobs: blobsOf(p, at, H), auto: p.id in autoPlaced,
      ...(p.conditions?.length ? { conditions: p.conditions } : {}), ...(p.unnamed ? { unnamed: true } : {}) });
  }
  const hulls = new Map<string, Pt[]>(), regions = new Map<string, Region>();
  for (const p of placed) { const h = hullOf(tree, pos, p.id, H, new Set(Object.keys(autoPlaced))); if (h) { hulls.set(p.id, h); regions.set(p.id, region(h)); } }
  const settle = new Map<string, string>();
  for (const p of placed) { const s = tree.ancestors(p.id).find((a) => isSettlement(tree.byId.get(a)!.type)); if (s !== undefined) settle.set(p.id, s); }
  return { H, tree, placed, byId: new Map(placed.map((p) => [p.id, p])), pos, hulls, regions, settle, autoPlaced };
}

function bounds(pts: Pt[]) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys);
  return [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0];
}
