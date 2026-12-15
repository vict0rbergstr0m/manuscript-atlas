import { polygonContains } from "d3-polygon";
import { nearestOnOutline, sheetHeight, toSheet, type Pt } from "./geometry";
import { areaOf, buildTree, inArea, isSettlement, isTerritory, layout, type Area } from "./layout";
import { conditionGaps as gapsAt, conditionZone } from "./conditions";
import { solveWorld } from "./world";
import type { PlaceType } from "../schema/place-types";
import type { MapInput } from "./types";
import { isSizedSettlement } from "../schema/settlement";

/** Where a place with a parent may be dropped: the ground its city may grow to (for a place in a city or one of its districts), or a circle around the parent. Sheet px; null if unconstrained, as for children of a realm or region, which shape its land instead. */
export function allowedArea(input: MapInput, placeId: string): Area | null {
  const tree = buildTree(input.places);
  const lay = layout(input), anc = tree.ancestors(placeId).find((a) => lay.pos.has(a) && !isTerritory(tree.byId.get(a)!.type));
  if (anc === undefined) return null;
  // The hull is rebuilt without the place and what is inside it, or it would stretch to wherever it is dropped.
  const exclude = new Set([placeId, ...tree.descendants(placeId)]);
  const parent = tree.byId.get(anc)!;
  // A place inside a district may stand anywhere in the city that holds the district, and the district grows to it; a settlement's own children may go as far as it can grow.
  const home = isSizedSettlement(parent.type) ? anc : parent.type === "district" ? tree.ancestors(placeId).find((a) => lay.pos.has(a) && isSizedSettlement(tree.byId.get(a)!.type)) : undefined;
  if (home !== undefined) {
    const without = { ...input, places: input.places.filter(({ id }) => !exclude.has(id)) };
    const footprint = solveWorld(without).capFootprints.get(home)?.();
    return { kind: "polygon", points: footprint?.outline ?? [], holes: footprint?.holes };
  }
  return areaOf(tree, lay.pos, anc, lay.H, exclude, true);
}

/** The nearest allowed point to (x, y) percent, and whether it had to move. `h` is the sheet's height in px. */
export function clampInto(area: Area, x: number, y: number, h?: number) {
  const [sx, sy] = toSheet(x, y, h);
  if (inArea(area, sx, sy)) return { x, y, moved: false };
  let to: Pt, c: Pt;
  if (area.kind === "circles") {
    // The nearest point of the union is the nearest point of one of its circles.
    let best = Infinity;
    to = [sx, sy];
    for (const k of area.circles) {
      const d = Math.hypot(sx - k.x, sy - k.y) || 1, r = Math.max(0, k.r - 2), at: Pt = d <= r ? [sx, sy] : [k.x + ((sx - k.x) / d) * r, k.y + ((sy - k.y) / d) * r], off = Math.hypot(at[0] - sx, at[1] - sy);
      if (off < best) { best = off; to = at; }
    }
  } else if (area.kind === "circle") {
    const d = Math.hypot(sx - area.cx, sy - area.cy) || 1, r = Math.max(0, area.r - 2);
    to = [area.cx + ((sx - area.cx) / d) * r, area.cy + ((sy - area.cy) / d) * r];
  } else {
    if (!area.points.length) throw new Error("This settlement has no dry footprint to contain a location.");
    c = [area.points.reduce((s, p) => s + p[0], 0) / area.points.length, area.points.reduce((s, p) => s + p[1], 0) / area.points.length];
    const boundary = [area.points, ...area.holes ?? []].map((points) => nearestOnOutline(points, sx, sy)).sort((a, b) => a.d - b.d)[0];
    const edge = boundary.at, d = Math.hypot(c[0] - edge[0], c[1] - edge[1]) || 1, inset = Math.min(2, d * 0.02);
    const candidates = Array.from({ length: 32 }, (_, i): Pt => [edge[0] + Math.cos(i * Math.PI / 16) * inset, edge[1] + Math.sin(i * Math.PI / 16) * inset])
      .filter(([x, y]) => inArea(area, x, y)).sort((a, b) => Math.hypot(a[0] - sx, a[1] - sy) - Math.hypot(b[0] - sx, b[1] - sy));
    if (!candidates.length) throw new Error("No dry point could be found inside this settlement.");
    to = candidates[0];
  }
  return { x: +(to[0] / 10).toFixed(8), y: +((to[1] * 100) / (h ?? 700)).toFixed(8), moved: true };
}

/** The nearest point inside a district's rings (city px, even-odd, so holes stay out), and whether it had to move. Empty rings allow anywhere. */
export function clampIntoRings(rings: Pt[][], x: number, y: number) {
  const holds = (p: Pt) => rings.filter((ring) => polygonContains(ring, p)).length % 2 === 1;
  if (!rings.length || holds([x, y])) return { x, y, moved: false };
  const edge = rings.filter((ring) => ring.length > 1).map((ring) => nearestOnOutline(ring, x, y)).sort((a, b) => a.d - b.d)[0]?.at;
  if (!edge) return { x, y, moved: false };
  // a step in from the edge, so the point stands inside rather than on it
  const near = Array.from({ length: 32 }, (_, i): Pt => [edge[0] + Math.cos(i * Math.PI / 16) * 3, edge[1] + Math.sin(i * Math.PI / 16) * 3])
    .filter(holds).sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[0] ?? edge;
  return { x: near[0], y: near[1], moved: true };
}

/** Joining by dropping. For a settlement: the region, else the realm, whose land holds the point (the place itself no longer counts). Otherwise the city, town or port whose walls or ground hold the point or lie within 40 px of it. */
export function joinTarget(input: MapInput, x: number, y: number, drop?: { id: string; type: PlaceType }): string | undefined {
  if (drop && isSettlement(drop.type)) {
    const s = solveWorld({ ...input, places: input.places.filter((p) => p.id !== drop.id) }), [sx, sy] = toSheet(x, y, sheetHeight(input.widthKm, input.heightKm));
    return s.claim.ids[s.claim.deep[s.mesh.del.find(sx, sy)]];
  }
  const { lay, footprints } = solveWorld(input), [sx, sy] = toSheet(x, y, lay.H);
  let best: string | undefined, bd = 40;
  for (const p of lay.placed) {
    if (p.unnamed || !["city", "town", "port"].includes(p.type)) continue;
    const footprint = footprints.get(p.id);
    if (!footprint?.outline.length) continue;
    const d = footprint.has(sx, sy) ? 0 : nearestOnOutline(footprint.outline, sx, sy).d;
    if (d <= bd) { bd = d; best = p.id; }
  }
  return best;
}

/** The ground that meets all of a place's conditions, given where the other places stand now: the cells (a path in sheet px for drawing, and their count). Null when it has no condition to measure. */
export function allowedZone(input: MapInput, placeId: string): { d: string; cells: number } | null {
  const zone = conditionZone(solveWorld(input), placeId);
  return zone && { d: zone.d, cells: zone.cells.length };
}

/** What a place would not meet standing at (x, y) percent, one sentence each. Empty when it meets all of them. */
export function conditionGaps(input: MapInput, placeId: string, x: number, y: number): string[] {
  return gapsAt(solveWorld(input), placeId, x, y);
}
