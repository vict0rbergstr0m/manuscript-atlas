import "server-only";
import { randomBytes } from "node:crypto";
import type { MapBlob, MapFeature } from "./schema/map";
import type { RoadClass } from "./map-gen/traffic";
import { isRoadEndpoint, type FeatureType } from "./schema/place-types";
import { ManuscriptEditError } from "./record-edits";
import { tints, type Tint } from "./schema/tints";
import { quarterKinds, applyPlan, isSizedSettlement, settlementSettingsSchema, wallShapeSchema, type SettlementSettings, type SettlementValues } from "./schema/settlement";

export function setSettlementSettings(target: SettlementValues & { type?: string }, settings: SettlementSettings) {
  if (!isSizedSettlement(target.type)) throw new ManuscriptEditError("Choose a city, town, port or village to set its size and layout.");
  if (!settlementSettingsSchema.safeParse(settings).success) throw new ManuscriptEditError("Choose a population from 50 to 1,000,000, a density from 250 to 50,000 people per km², and a layout from the lists.");
  if (settings.population !== undefined) target.population = settings.population;
  if (settings.density !== undefined) target.density = settings.density;
  applyPlan(target as Record<string, unknown>, settings);
}

export function setAutomaticRoads(target: { type?: string; autoRoads?: boolean }, value: boolean) {
  if (!isRoadEndpoint(target.type)) throw new ManuscriptEditError("Choose a settlement or building to change automatic road connections.");
  if (typeof value !== "boolean") throw new ManuscriptEditError("Choose whether this place receives automatic roads.");
  target.autoRoads = value;
}

export function setDistrictWall(target: { type?: string; walled?: boolean }, value: boolean) {
  if (target.type !== "district") throw new ManuscriptEditError("Choose a district to give it its own wall.");
  if (typeof value !== "boolean") throw new ManuscriptEditError("Choose whether this district has its own wall.");
  target.walled = value;
}

/** How smooth a district's wall is, 0 to 100; null or 0 goes back to the ground's own rugged edge and stores nothing. */
export function setWallShape(target: { type?: string; wallShape?: number }, value: number | null) {
  if (target.type !== "district") throw new ManuscriptEditError("Choose a district to shape its wall.");
  if (value !== null && !wallShapeSchema.safeParse(value).success) throw new ManuscriptEditError("Choose a wall shape from 0 (rugged) to 100 (smooth).");
  if (!value) delete target.wallShape;
  else target.wallShape = value;
}

/** Sets what a district is like: Rich, Common or Poor, and whether it lies in ruins. A null (or nothing) leaves it following its city; unlike a city's own plan, an explicit Common or not-ruined stays stored, since it differs from the city's. */
export function setDistrictType(target: { type?: string; quarter?: string; ruined?: boolean }, value: { quarter?: string | null; ruined?: boolean | null }) {
  if (target.type !== "district") throw new ManuscriptEditError("Choose a district to set what it is like.");
  if (value.quarter != null && !(quarterKinds as readonly string[]).includes(value.quarter)) throw new ManuscriptEditError("Choose Rich, Common or Poor.");
  if (value.ruined != null && typeof value.ruined !== "boolean") throw new ManuscriptEditError("Choose whether this district lies in ruins.");
  if (value.quarter === null) delete target.quarter; else if (value.quarter !== undefined) target.quarter = value.quarter;
  if (value.ruined === null) delete target.ruined; else if (value.ruined !== undefined) target.ruined = value.ruined;
}

/** Tints a district in the city view; null goes back to the automatic colour and stores nothing. */
export function setDistrictTint(target: { type?: string; tint?: Tint }, value: Tint | null) {
  if (target.type !== "district") throw new ManuscriptEditError("Choose a district to tint it.");
  if (value !== null && !tints.includes(value)) throw new ManuscriptEditError("Choose a tint from the swatches.");
  if (value === null) delete target.tint;
  else target.tint = value;
}

/** Puts a place on the wall of its district or city: the wall runs through its spot. */
export function setOnWall(target: { type?: string; onWall?: boolean }, value: boolean) {
  if (!target.type || target.type === "district" || target.type === "room") throw new ManuscriptEditError("Choose a place inside a district or city to put it on the wall.");
  if (typeof value !== "boolean") throw new ManuscriptEditError("Choose whether this place is on the wall.");
  if (value) target.onWall = true;
  else delete target.onWall;
}

/** A change to the extra blobs of a place or feature. `index` counts the extra blobs only; the place's own spot is not one of them. */
export type BlobEdit =
  | ({ action: "add" } & MapBlob)
  | ({ action: "move"; index: number } & Pick<MapBlob, "x" | "y">)
  | { action: "reach"; index: number; reach: number }
  | { action: "remove"; index: number };

export const MAX_BLOBS = 16;

/** A whole list of blobs, which replaces the one there is. */
export function replaceBlobs(blobs: MapBlob[]): MapBlob[] {
  if (blobs.length > MAX_BLOBS) throw new ManuscriptEditError(`A place can have ${MAX_BLOBS} extra blobs at most.`);
  return blobs.map((blob) => ({ ...blob }));
}

/** The blob list after an edit; the list given is left as it was. */
export function editBlobs(list: MapBlob[] = [], edit: BlobEdit): MapBlob[] {
  const next = list.map((blob) => ({ ...blob }));
  if (edit.action === "add") {
    if (next.length >= MAX_BLOBS) throw new ManuscriptEditError(`A place can have ${MAX_BLOBS} extra blobs at most.`);
    next.push({ x: edit.x, y: edit.y, reach: edit.reach });
    return next;
  }
  const blob = next[edit.index];
  if (!blob) throw new ManuscriptEditError("That blob is no longer there.");
  if (edit.action === "move") Object.assign(blob, { x: edit.x, y: edit.y });
  else if (edit.action === "reach") blob.reach = edit.reach;
  else next.splice(edit.index, 1);
  return next;
}

/** Changes to the unnamed places and roads on the map. */
export type FeatureEdit =
  | { action: "add"; type: FeatureType; x: number; y: number }
  | { action: "move"; id: string; x: number; y: number }
  | { action: "settlement"; id: string; settings: SettlementSettings }
  | { action: "auto-roads"; id: string; autoRoads: boolean }
  /** A null reach goes back to the default. */
  | { action: "reach"; id: string; reach: number | null }
  | { action: "remove"; id: string }
  /** Extra blobs of a terrain or settlement feature. */
  | { action: "blob"; id: string; blob: BlobEdit }
  | { action: "road"; fromId: string; toId: string; roadClass?: RoadClass }
  /** Sets how a drawn road is sized, or (null) leaves it to the traffic between its places. */
  | { action: "roadclass"; id: string; roadClass: RoadClass | null }
  | { action: "unroad"; id: string }
  /** Turns a feature into a location with this name, in the same save. */
  | { action: "promote"; id: string; name: string }
  /** Replaces all the extra blobs of a terrain or settlement feature. */
  | { action: "blobs"; id: string; blobs: MapBlob[] }
  /** Puts a stored feature or road back, with its ID, as an undo does. */
  | { action: "restore"; feature: MapFeature };

type Place = Exclude<MapFeature, { type: "road" }>;
const gone = "That is no longer on the map.";

/**
 * `own` is the list the file being edited keeps, `known` every feature the map shows (own ones included) and `places` the IDs of its
 * locations, which roads may join. `master` holds the IDs the analysis made: taking one of those off is noted in `removed`, as the analysis would bring it back.
 */
export type FeatureContext = { own: MapFeature[]; known: MapFeature[]; places: Iterable<string>; master?: Set<string>; removed?: string[] };

/** Applies a change. Returns the ID of the feature or road that was added. */
export function editFeatures({ own, known, places, master = new Set(), removed = [] }: FeatureContext, edit: Exclude<FeatureEdit, { action: "promote" }>): string | undefined {
  const point = (id: string) => {
    const feature = known.find((entry) => entry.id === id);
    if (!feature || feature.type === "road") throw new ManuscriptEditError(gone);
    // Moving or resizing a feature of the analysis keeps a copy of it in the author's list.
    const mine = own.find((entry) => entry.id === id) as Place | undefined;
    if (mine) return mine;
    const copy = { ...feature };
    own.push(copy);
    return copy;
  };
  const drop = (list: MapFeature[], id: string) => {
    const at = list.findIndex((entry) => entry.id === id);
    if (at >= 0) list.splice(at, 1);
  };
  const take = (id: string) => {
    drop(own, id);
    if (master.has(id) && !removed.includes(`feature:${id}`)) removed.push(`feature:${id}`);
  };
  if (edit.action === "restore") {
    const item = edit.feature;
    if (known.some(({ id }) => id === item.id) || own.some(({ id }) => id === item.id) || new Set(places).has(item.id)) throw new ManuscriptEditError("That is already on the map.");
    if (item.type === "road") {
      const ends = new Set([...known, ...own].filter(({ type }) => type !== "road").map(({ id }) => id));
      for (const place of places) ends.add(place);
      if (!ends.has(item.fromId) || !ends.has(item.toId)) throw new ManuscriptEditError(gone);
    }
    // Something of the analysis that was taken off is no longer noted as removed.
    const at = removed.indexOf(`feature:${item.id}`);
    if (at >= 0) removed.splice(at, 1);
    own.push(structuredClone(item));
    return item.id;
  }
  if (edit.action === "add") {
    const id = fresh(known, places, "f");
    own.push({ id, type: edit.type, x: edit.x, y: edit.y });
    return id;
  }
  if (edit.action === "move") Object.assign(point(edit.id), { x: edit.x, y: edit.y });
  else if (edit.action === "settlement") setSettlementSettings(point(edit.id), edit.settings);
  else if (edit.action === "auto-roads") setAutomaticRoads(point(edit.id), edit.autoRoads);
  else if (edit.action === "blobs") {
    const feature = point(edit.id), blobs = replaceBlobs(edit.blobs);
    if (blobs.length) feature.blobs = blobs;
    else delete feature.blobs;
  }
  else if (edit.action === "blob") {
    const feature = point(edit.id), blobs = editBlobs(feature.blobs, edit.blob);
    if (blobs.length) feature.blobs = blobs;
    else delete feature.blobs;
  }
  else if (edit.action === "reach") {
    const feature = point(edit.id);
    if (edit.reach === null) delete feature.reach;
    else feature.reach = edit.reach;
  } else if (edit.action === "remove") {
    if (!known.some((entry) => entry.id === edit.id && entry.type !== "road")) throw new ManuscriptEditError(gone);
    take(edit.id);
    // Its roads go with it.
    for (const road of known.filter((entry) => entry.type === "road" && (entry.fromId === edit.id || entry.toId === edit.id))) take(road.id);
  } else if (edit.action === "road") {
    const ends = new Set([...known, ...own].filter(({ type }) => type !== "road").map(({ id }) => id).concat([...places]));
    if (edit.fromId === edit.toId || !ends.has(edit.fromId) || !ends.has(edit.toId)) throw new ManuscriptEditError("Choose two different places for the road.");
    if (known.some((entry) => entry.type === "road" && [entry.fromId, entry.toId].sort().join() === [edit.fromId, edit.toId].sort().join())) {
      throw new ManuscriptEditError("Those two are already joined by a road.");
    }
    const id = fresh(known, places, "r");
    own.push({ id, type: "road", fromId: edit.fromId, toId: edit.toId, ...(edit.roadClass ? { roadClass: edit.roadClass } : {}) });
    return id;
  } else if (edit.action === "roadclass") {
    const road = known.find((entry) => entry.id === edit.id && entry.type === "road");
    if (!road) throw new ManuscriptEditError(gone);
    // A road of the analysis keeps a copy of it in the author's list, as a moved feature does.
    let mine = own.find((entry) => entry.id === edit.id);
    if (!mine) own.push(mine = { ...road });
    if (mine.type !== "road") throw new ManuscriptEditError(gone);
    if (edit.roadClass) mine.roadClass = edit.roadClass;
    else delete mine.roadClass;
  } else {
    if (!known.some((entry) => entry.id === edit.id && entry.type === "road")) throw new ManuscriptEditError(gone);
    take(edit.id);
  }
}

function fresh(known: MapFeature[], places: Iterable<string>, prefix: string) {
  const taken = new Set([...known.map(({ id }) => id), ...places]);
  for (;;) {
    const id = `${prefix}-${randomBytes(4).toString("hex")}`;
    if (!taken.has(id)) return id;
  }
}

/** Roads that end at a feature now end at the location it became. They are copied into `own` when they came from elsewhere. */
export function moveRoads({ own, known }: FeatureContext, from: string, to: string) {
  for (const road of known) {
    if (road.type !== "road" || (road.fromId !== from && road.toId !== from)) continue;
    const moved = { ...road, fromId: road.fromId === from ? to : road.fromId, toId: road.toId === from ? to : road.toId };
    const at = own.findIndex(({ id }) => id === road.id);
    if (at >= 0) own[at] = moved;
    else own.push(moved);
  }
}
