import type { MapBlob, MapFeature } from "../../lib/schema/map";
import type { SettlementValues } from "../../lib/schema/settlement";
import type { Tint } from "../../lib/schema/tints";
import type { MapListPlace } from "../map-data";

/** What an edit shows of a place before the saved project says it. */
export type Override = SettlementValues & { x?: number; y?: number; reach?: number; blobs?: MapBlob[]; hidden?: boolean; autoRoads?: boolean; walled?: boolean; onWall?: boolean; tint?: Tint };
export type FeatureChange = (list: MapFeature[]) => MapFeature[];

/**
 * One edit that is shown before the project has it. Layers stack in the order the edits were made, so edits that are on their way together
 * add up, and one that fails takes away only itself. A layer is `revision`ed once its save is answered, and goes when the page has that revision.
 */
export type Layer = { key: number; places?: Record<string, Override>; features?: FeatureChange; revision?: string };

/** The places with every layer's changes laid over them, oldest first. The same list comes back when nothing changes it. */
export function applyPlaces(places: MapListPlace[], layers: Layer[]): MapListPlace[] {
  const at: Record<string, Override> = {};
  let any = false;
  for (const layer of layers) for (const [id, override] of Object.entries(layer.places ?? {})) { at[id] = { ...at[id], ...override }; any = true; }
  return any ? places.map((place) => place.id in at ? { ...place, ...at[place.id] } : place) : places;
}

/** The features with every layer's change made to them, oldest first. Changes are made by ID, not on a copy of the list, so they add up. */
export function applyFeatures(features: MapFeature[], layers: Layer[]): MapFeature[] {
  return layers.reduce((list, layer) => layer.features ? layer.features(list) : list, features);
}

/** The change that edits one unnamed feature (a road is not one). */
export function editingFeature(id: string, change: (feature: Exclude<MapFeature, { type: "road" }>) => MapFeature): FeatureChange {
  return (list) => list.map((entry) => entry.id === id && entry.type !== "road" ? change(entry) : entry);
}
/** The change that takes features, and roads, out of the list. */
export const removingFeatures = (ids: string[], withRoads = false): FeatureChange => (list) =>
  list.filter((entry) => !ids.includes(entry.id) && !(withRoads && entry.type === "road" && (ids.includes(entry.fromId) || ids.includes(entry.toId))));

/** The save of a layer was answered: from now on the layer waits for a page that has the revision. */
export const confirmed = (layers: Layer[], key: number, revision: string) => layers.map((layer) => layer.key === key ? { ...layer, revision } : layer);
/** The save of a layer failed: only that edit is taken back. */
export const rolledBack = (layers: Layer[], key: number) => layers.filter((layer) => layer.key !== key);
/** The layers a page at `revision` does not have yet. A layer whose save is not answered always stays. */
export function notYetSaved(layers: Layer[], revision: string | undefined, reaches: (from: string, to: string) => boolean) {
  const kept = layers.filter((layer) => !layer.revision || !revision || !reaches(layer.revision, revision));
  return kept.length === layers.length ? layers : kept;
}
