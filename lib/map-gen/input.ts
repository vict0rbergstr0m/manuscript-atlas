import type { MapListPlace } from "../map-list";
import { planOf } from "../schema/settlement";
import type { MapFeature } from "../schema/map";
import { mappedPlaceId } from "../schema/place-names";
import { featureInput } from "./features";
import type { MapInput } from "./types";

/** Builds the same engine input for the map page and server-side edits. */
export function mapInput(places: MapListPlace[], features: MapFeature[], seed: number, widthKm: number, heightKm?: number): MapInput {
  const extra = featureInput(features, mappedPlaceId);
  return {
    seed, widthKm, ...(heightKm ? { heightKm } : {}),
    places: [...places.flatMap((place) => { const { id, name, type, parentId, x, y, reach, blobs, conditions, hidden, population, density, autoRoads, walled, onWall, tint } = place; return type ? [{
      id, name, type, ...(parentId ? { parentId } : {}), ...(x !== undefined && y !== undefined ? { x, y } : {}),
      population, density, autoRoads, ...planOf(place), ...(walled ? { walled } : {}), ...(onWall ? { onWall } : {}), ...(tint ? { tint } : {}),
      ...(hidden ? { hidden: true } : {}),
      ...(reach !== undefined ? { reach } : {}), ...(blobs?.length ? { blobs } : {}), ...(conditions?.length ? { conditions } : {}),
    }] : []; }), ...extra.places],
    roads: extra.roads,
  };
}
