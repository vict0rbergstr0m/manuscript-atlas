import type { PlaceType } from "../schema/place-types";

/** Which labels and markers show at which zoom. Every place has a rank (0 is the most important); a rank shows once the sheet is drawn at its minimum scale (screen px per sheet px). */
export type View = "world" | "city";
export type RankPlace = { id: string; type: PlaceType; parentId?: string; unnamed?: boolean };

export const MAX_RANK = 7;
/** Labels grow with zoom by this power only, so zooming still feels like approaching; the rest of the growth is taken back. */
export const LABEL_GROWTH = 0.15;
/** The size factor, in sheet px per screen px, that keeps a label's screen size (up to the gentle growth). */
export const labelScale = (zoom: number) => zoom ** (LABEL_GROWTH - 1);
export const iconScale = (zoom: number, percent: number) => labelScale(zoom) * percent / 100;

const worldBase: Record<PlaceType, number> = {
  realm: 0, sea: 1, region: 1, land: 2, city: 1, town: 2, port: 2, castle: 2, lake: 2, mountains: 2,
  village: 3, forest: 3, hills: 3, marsh: 3, crossroads: 2, district: 4, inn: 5, temple: 5, building: 5, room: 5,
};
/** In a city's own view the districts come first. */
const cityBase: Partial<Record<PlaceType, number>> = { district: 0, inn: 1, temple: 1, building: 1, room: 2 };
/** Places that hold others, which stack their detail. */
const holders = new Set<PlaceType>(["district", "building", "inn", "temple", "room"]);
const inner = new Set<PlaceType>(["district", "inn", "temple", "building", "room"]);

/** A place's rank from its type and how many holders (districts, buildings...) lie above it. Inside places gain one rank per level below the first; unnamed features rank one lower. */
export function rankOf(type: PlaceType, holdersAbove = 0, unnamed = false, view: View = "world") {
  const base = (view === "city" ? cityBase[type] ?? 1 : worldBase[type]) + (inner.has(type) ? Math.max(0, holdersAbove - 1) : 0);
  return Math.min(MAX_RANK, base + (unnamed ? 1 : 0));
}

/** Rank of every place, by ID. Parents that are missing or loop are ignored. */
export function ranksOf(places: RankPlace[], view: View = "world"): Record<string, number> {
  const byId = new Map(places.map((place) => [place.id, place]));
  const out: Record<string, number> = {};
  for (const place of places) {
    let above = 0;
    const seen = new Set([place.id]);
    for (let at = place.parentId && byId.get(place.parentId); at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
      seen.add(at.id);
      if (holders.has(at.type)) above++;
    }
    out[place.id] = rankOf(place.type, above, place.unnamed, view);
  }
  return out;
}

/** The minimum scale of each rank. */
const minimums: Record<View, number[]> = {
  world: [0, 0, 0.3, 1.1, 1.8, 2.8, 4.2, 6],
  city: [0, 0.4, 1.4, 2.4, 3.6, 5, 7, 9],
};
/** A sheet with few places can show the villages and forests (rank 3) from the start. */
const SPARSE = 24;

/** The minimum scale of every rank for this sheet, given the ranks of its places. */
export function thresholds(view: View, ranks: number[]) {
  const mins = [...minimums[view]];
  if (view === "world" && ranks.filter((rank) => rank <= 3).length <= SPARSE) mins[3] = 0.3;
  return mins;
}

/** How much of a rank shows at this scale, 0 to 1: it fades in just either side of its minimum, and is half there. */
export function opacityAt(min: number, scale: number) {
  return min <= 0 ? 1 : Math.max(0, Math.min(1, (scale - min * 0.9) / (min * 0.2)));
}

export type Box = { x0: number; y0: number; x1: number; y1: number };
/** A label to place: `area` is the place's (larger wins a tie); `force` labels always stay. */
export type Candidate = { id: string; rank: number; box: Box; area?: number; force?: boolean };

const overlap = (a: Box, b: Box, pad: number) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;

/** The IDs to hide so no two shown boxes overlap. The best rank is kept first, then the larger area, then the lower ID; forced ones are kept whatever they cover. */
export function cull(items: Candidate[], pad = 2) {
  const area = ({ box, area }: Candidate) => area ?? (box.x1 - box.x0) * (box.y1 - box.y0);
  const order = [...items].sort((a, b) => Number(Boolean(b.force)) - Number(Boolean(a.force)) || a.rank - b.rank || area(b) - area(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const kept: Candidate[] = [], hidden = new Set<string>();
  for (const item of order) {
    if (!item.force && kept.some((other) => overlap(item.box, other.box, pad))) hidden.add(item.id);
    else kept.push(item);
  }
  return hidden;
}
