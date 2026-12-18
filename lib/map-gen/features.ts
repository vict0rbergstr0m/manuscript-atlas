import type { MapFeature } from "../schema/map";
import { planOf } from "../schema/settlement";
import type { MapPlace, MapRoad } from "./types";

/** The engine's input for unnamed features: places with no label, and the roads drawn between places. `endpoint` turns a location ID in a road into the ID of its place. */
export function featureInput(features: MapFeature[] = [], endpoint: (id: string) => string = (id) => id) {
  const own = new Set(features.filter(({ type }) => type !== "road").map(({ id }) => id));
  const places: MapPlace[] = [], roads: MapRoad[] = [];
  for (const feature of features) {
    if (feature.type === "road") roads.push({ id: feature.id, fromId: own.has(feature.fromId) ? feature.fromId : endpoint(feature.fromId), toId: own.has(feature.toId) ? feature.toId : endpoint(feature.toId), ...(feature.roadClass ? { roadClass: feature.roadClass } : {}) });
    else places.push({ id: feature.id, name: feature.type === "land" ? "an unnamed landform" : `an unnamed ${feature.type}`, type: feature.type, x: feature.x, y: feature.y, population: feature.population, density: feature.density, ...planOf(feature), autoRoads: feature.autoRoads, ...(feature.reach !== undefined ? { reach: feature.reach } : {}), ...(feature.blobs?.length ? { blobs: feature.blobs } : {}), unnamed: true });
  }
  return { places, roads };
}
