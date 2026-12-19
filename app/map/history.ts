"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { RoadClass } from "../../lib/map-gen/traffic";
import type { MapBlob, MapFeature } from "../../lib/schema/map";
import type { Tint } from "../../lib/schema/tints";
import { planKeys, type QuarterKind, type SettlementSettings, type SettlementValues } from "../../lib/schema/settlement";

/** One edit as the map-places route takes it, without the project it is for. */
export type Change = Record<string, unknown>;
/** What it takes to undo an edit and to do it again. Both are sent as one save, in order. */
export type Entry = { label: string; undo: Change[]; redo: Change[] };
export type History = { past: Entry[]; future: Entry[] };

export const historyLimit = 100;
export const emptyHistory: History = { past: [], future: [] };

/** A new edit is the newest thing to undo, and what was undone can no longer be redone. */
export function record(history: History, entry: Entry): History {
  return { past: [...history.past, entry].slice(-historyLimit), future: [] };
}
/** The edit to undo has been undone: it can now be redone. */
export function undone(history: History): History {
  const entry = history.past.at(-1);
  return entry ? { past: history.past.slice(0, -1), future: [...history.future, entry] } : history;
}
export function redone(history: History): History {
  const entry = history.future.at(-1);
  return entry ? { past: [...history.past, entry].slice(-historyLimit), future: history.future.slice(0, -1) } : history;
}

// Map edits are not about one chapter or one city, so the history outlives the page's own state; it starts over for another project and on reload.
let store: { key: string; history: History } = { key: "", history: emptyHistory };
const listeners = new Set<() => void>();
function set(key: string, history: History) {
  store = { key, history };
  for (const listener of listeners) listener();
}

export function useMapHistory(key: string) {
  const history = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => store.key === key ? store.history : emptyHistory, () => emptyHistory);
  const current = () => store.key === key ? store.history : emptyHistory;
  return {
    history,
    /** The history as it is now, for what runs after a wait. */
    now: current,
    push: useCallback((entry: Entry) => set(key, record(current(), entry)), [key]), // eslint-disable-line react-hooks/exhaustive-deps -- reads the store
    undone: useCallback(() => set(key, undone(current())), [key]), // eslint-disable-line react-hooks/exhaustive-deps
    redone: useCallback(() => set(key, redone(current())), [key]), // eslint-disable-line react-hooks/exhaustive-deps
    clear: useCallback(() => set(key, emptyHistory), [key]),
  };
}

/** The changes that send what `entries` did, and in the opposite order what takes it back. */
export function combine(label: string, entries: Entry[]): Entry {
  return { label, undo: entries.toReversed().flatMap((entry) => entry.undo), redo: entries.flatMap((entry) => entry.redo) };
}

/** What a place had before an edit. */
export type Standing = { x?: number; y?: number; hidden?: boolean; parentId?: string };
/** What an owner of a shape is, which decides how an edit to it is sent: a place by its page ID, an unnamed feature by its own. */
export type Owner = { id: string; feature?: boolean };

const featureBody = (action: Record<string, unknown>) => ({ feature: action });

/** Puts a place back to where it was: at its spot, or off the map. A place that was only suggested is suggested again; one that was taken off stays taken off. */
const stand = (id: string, before: Standing): Change =>
  before.x !== undefined && before.y !== undefined ? { placeId: id, x: before.x, y: before.y } : { placeId: id, unplace: true, ...(before.hidden ? {} : { hidden: false }) };

/** A place put at a spot, or moved: back to where it was, outside what it joined, or off the map as before. */
export function placeEntry(id: string, name: string, before: Standing, after: { x: number; y: number; parentId?: string }, label?: string): Entry {
  const parentChanged = after.parentId !== undefined && after.parentId !== before.parentId;
  const placed = before.x !== undefined && before.y !== undefined;
  return {
    label: label ?? (placed ? `move of ${name}` : `placing of ${name}`),
    undo: [
      ...(parentChanged ? [{ placeId: id, parent: before.parentId ?? null }] : []),
      stand(id, before),
    ],
    redo: [{ placeId: id, x: after.x, y: after.y, ...(parentChanged ? { parentId: after.parentId } : {}) }],
  };
}

/** A place taken off the map: put back where it stood. */
export function removalEntry(id: string, name: string, before: { x: number; y: number }): Entry {
  return { label: `removal of ${name} from the map`, undo: [{ placeId: id, x: before.x, y: before.y }], redo: [{ placeId: id, unplace: true }] };
}

export function moveFeatureEntry(id: string, name: string, before: { x: number; y: number }, after: { x: number; y: number }): Entry {
  return {
    label: `move of ${name}`,
    undo: [featureBody({ action: "move", id, ...before })],
    redo: [featureBody({ action: "move", id, ...after })],
  };
}

export function reachEntry(owner: Owner, name: string, before: number | undefined, after: number | null): Entry {
  const body = (reach: number | null) => owner.feature ? featureBody({ action: "reach", id: owner.id, reach }) : { placeId: owner.id, reach };
  return { label: `reach of ${name}`, undo: [body(before ?? null)], redo: [body(after)] };
}

/** The stored population, density and layout fields the edit touched go back as they were; none stored goes back to none (null). A layout-only edit leaves the size alone. */
export function settlementEntry(owner: Owner, name: string, before: SettlementValues, after: SettlementSettings): Entry {
  const body = (settings: SettlementSettings) => owner.feature ? featureBody({ action: "settlement", id: owner.id, settings }) : { placeId: owner.id, settlement: settings };
  const plan = planKeys.filter((key) => after[key] !== undefined), size = !plan.length || after.population !== undefined || after.density !== undefined;
  const undo: SettlementSettings = { ...(size ? { population: before.population ?? null, density: before.density ?? null } : {}), ...Object.fromEntries(plan.map((key) => [key, before[key] ?? null])) };
  return { label: `${size ? "population and density" : "layout"} of ${name}`, undo: [body(undo)], redo: [body(after)] };
}

export function autoRoadsEntry(owner: Owner, name: string, before: boolean | undefined, after: boolean): Entry {
  const body = (autoRoads: boolean) => owner.feature ? featureBody({ action: "auto-roads", id: owner.id, autoRoads }) : { placeId: owner.id, autoRoads };
  return { label: `automatic roads of ${name}`, undo: [body(before !== false)], redo: [body(after)] };
}

export function wallEntry(id: string, name: string, before: boolean | undefined, after: boolean): Entry {
  return { label: `wall of ${name}`, undo: [{ placeId: id, walled: before === true }], redo: [{ placeId: id, walled: after }] };
}

export function wallShapeEntry(id: string, name: string, before: number | undefined, after: number | null): Entry {
  return { label: `wall shape of ${name}`, undo: [{ placeId: id, wallShape: before ?? null }], redo: [{ placeId: id, wallShape: after }] };
}

export function tintEntry(id: string, name: string, before: Tint | undefined, after: Tint | null): Entry {
  return { label: `tint of ${name}`, undo: [{ placeId: id, tint: before ?? null }], redo: [{ placeId: id, tint: after }] };
}

/** A district's quarter and ruin go back as they were; none stored goes back to following its city (null). */
export function characterEntry(id: string, name: string, before: { quarter?: QuarterKind; ruined?: boolean }, after: { quarter?: QuarterKind | null; ruined?: boolean | null }): Entry {
  const undo = Object.fromEntries(Object.keys(after).map((key) => [key, before[key as "quarter" | "ruined"] ?? null]));
  return { label: `what ${name} is like`, undo: [{ placeId: id, character: undo }], redo: [{ placeId: id, character: after }] };
}

export function onWallEntry(id: string, name: string, before: boolean | undefined, after: boolean): Entry {
  return { label: `wall position of ${name}`, undo: [{ placeId: id, onWall: before === true }], redo: [{ placeId: id, onWall: after }] };
}

/** Every blob edit is undone by putting the list back as it was. */
export function blobsEntry(owner: Owner, name: string, label: string, before: MapBlob[], after: MapBlob[]): Entry {
  const body = (blobs: MapBlob[]) => owner.feature ? featureBody({ action: "blobs", id: owner.id, blobs }) : { placeId: owner.id, blobs };
  return { label: `${label} of ${name}`, undo: [body(before)], redo: [body(after)] };
}

const restore = (feature: MapFeature) => featureBody({ action: "restore", feature });

/** An unnamed feature added: taken off again, and brought back under the same ID so later edits still find it. */
export function featureAddEntry(feature: Exclude<MapFeature, { type: "road" }>, name: string): Entry {
  return { label: `adding ${name}`, undo: [featureBody({ action: "remove", id: feature.id })], redo: [restore({ id: feature.id, type: feature.type, x: feature.x, y: feature.y })] };
}

/** An unnamed feature removed with the roads that ended at it: all of them come back, the feature first. */
export function featureRemoveEntry(feature: MapFeature, name: string, roads: MapFeature[]): Entry {
  return { label: `removal of ${name}`, undo: [restore(feature), ...roads.map(restore)], redo: [featureBody({ action: "remove", id: feature.id })] };
}

export function roadAddEntry(road: MapFeature): Entry {
  return { label: "adding the road", undo: [featureBody({ action: "unroad", id: road.id })], redo: [restore(road)] };
}

/** A road's size set on a road already drawn: the size before (none is the traffic's choice) comes back. */
export function roadClassEntry(id: string, before: RoadClass | undefined, after: RoadClass | null): Entry {
  return { label: "size of the road", undo: [featureBody({ action: "roadclass", id, roadClass: before ?? null })], redo: [featureBody({ action: "roadclass", id, roadClass: after })] };
}

/** A size chosen on an automatic road, which draws it as a road with that size: undone by taking that road off again. */
export function roadSizeEntry(road: MapFeature): Entry {
  return { label: "size of the road", undo: [featureBody({ action: "unroad", id: road.id })], redo: [restore(road)] };
}

export function roadRemoveEntry(road: MapFeature): Entry {
  return { label: "removal of the road", undo: [restore(road)], redo: [featureBody({ action: "unroad", id: road.id })] };
}

/** Several things taken off the map at once: features come back first, then the roads that end at them or were removed, then the places. */
export function removeManyEntry(label: string, removed: { roads: MapFeature[]; features: MapFeature[]; places: ({ id: string } & Standing)[]; attached: MapFeature[] }): Entry {
  const roads = new Map([...removed.roads, ...removed.attached].map((road) => [road.id, road]));
  return {
    label,
    undo: [...removed.features.map(restore), ...[...roads.values()].map(restore), ...removed.places.map(({ id, ...before }) => stand(id, before))],
    redo: [
      ...removed.roads.map(({ id }) => featureBody({ action: "unroad", id })),
      ...removed.places.map(({ id }) => ({ placeId: id, unplace: true })),
      ...removed.features.map(({ id }) => featureBody({ action: "remove", id })),
    ],
  };
}

/** The map's size and noise. A value that was not stored goes back to not being stored (null). */
export function settingsEntry(label: string, before: { seed?: number | null; widthKm?: number | null; heightKm?: number | null }, after: { seed?: number; widthKm?: number; heightKm?: number }): Entry {
  const undo: Record<string, number | null> = {};
  for (const key of Object.keys(after) as (keyof typeof after)[]) undo[key] = before[key] ?? null;
  return { label, undo: [{ settings: undo }], redo: [{ settings: after }] };
}

/** What one request sends for these changes: the change itself, or all of them as one save. */
export function asRequest(changes: Change[]): Change {
  return changes.length === 1 ? changes[0] : { batch: changes };
}
