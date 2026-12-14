import { buildPlaces } from "./places";
import { placeTree } from "./place-tree";
import type { Manuscript } from "./schema/manuscript";
import { mappedPlaceId } from "./schema/place-names";
import type { Condition } from "./schema/conditions";
import type { MapBlob } from "./schema/map";
import type { Tint } from "./schema/tints";
import type { PlaceType } from "./schema/place-types";
import { planOf, type SettlementValues } from "./schema/settlement";

/** A place as the map's list shows it, nested like the Locations page. Positions are percentages; IDs are place page IDs. */
export type MapListPlace = SettlementValues & {
  id: string; name: string; href: string; depth: number;
  locationId?: string;
  type?: PlaceType; parentId?: string;
  aliases?: string[];
  x?: number; y?: number; reach?: number; hidden?: boolean; autoRoads?: boolean; walled?: boolean; onWall?: boolean; tint?: Tint;
  blobs?: MapBlob[];
  conditions?: Condition[];
};

/** Every place, each followed by what lies inside it, with the map fields of its location. */
export function buildMapPlaces(data: Manuscript, catalog: ReturnType<typeof buildPlaces>): MapListPlace[] {
  const tree = placeTree(new Map([...catalog.places].map(([id, { name }]) => [id, { id, name }])), data.map?.locations);
  const locations = new Map((data.map?.locations ?? []).map((location) => [mappedPlaceId(location.id), location]));
  return tree.order().map((id) => {
    const place = catalog.places.get(id)!, location = locations.get(id);
    return {
      id, name: place.name, href: `/places/${id}`, depth: tree.ancestors(id).length,
      ...(location ? { locationId: location.id } : {}),
      ...(tree.type(id) ? { type: tree.type(id) } : {}),
      ...(tree.parent(id) ? { parentId: tree.parent(id) } : {}),
      ...(location?.x !== undefined && location.y !== undefined ? { x: location.x, y: location.y } : {}),
      ...(location?.hidden ? { hidden: true } : {}),
      ...(location?.aliases?.length ? { aliases: location.aliases } : {}),
      ...(location?.reach !== undefined ? { reach: location.reach } : {}),
      ...(location?.population !== undefined ? { population: location.population } : {}),
      ...(location?.density !== undefined ? { density: location.density } : {}),
      ...(location ? planOf(location) : {}),
      ...(location?.autoRoads !== undefined ? { autoRoads: location.autoRoads } : {}),
      ...(location?.walled !== undefined ? { walled: location.walled } : {}),
      ...(location?.onWall ? { onWall: true } : {}),
      ...(location?.tint ? { tint: location.tint } : {}),
      ...(location?.blobs?.length ? { blobs: location.blobs } : {}),
      ...(location?.conditions?.length ? { conditions: location.conditions.map((condition) => ({ ...condition, to: mappedPlaceId(condition.to) })) } : {}),
    };
  });
}
