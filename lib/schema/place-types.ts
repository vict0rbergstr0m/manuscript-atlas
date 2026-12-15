/** What kind of place a location is, and which place it lies inside. Shared by the schema, the edits and the pages. */

export const placeTypes = [
  "realm", "region",
  "land", "sea", "lake", "forest", "mountains", "hills", "marsh",
  "city", "town", "village", "port", "castle",
  "crossroads",
  "poi", "monument", "fountain", "statue",
  "district", "inn", "temple", "market", "harbour", "park", "gate", "building", "room",
] as const;
export type PlaceType = typeof placeTypes[number];

/** What an unnamed map feature can be: places that draw, with no name and no part in the story. */
export const featureTypes = ["land", "sea", "lake", "forest", "mountains", "hills", "marsh", "city", "town", "village", "port", "castle", "crossroads"] as const satisfies readonly PlaceType[];
export type FeatureType = typeof featureTypes[number];

export const roadEndpointTypes: readonly PlaceType[] = ["city", "town", "village", "port", "castle", "inn", "temple", "market", "harbour", "gate", "building", "room"];

/** Places the city view draws as buildings or areas of their own, with a size. A castle may stand inside a city as well as on the world map. */
export const landmarkTypes = ["castle", "temple", "market", "harbour", "park", "gate"] as const satisfies readonly PlaceType[];
export type LandmarkType = typeof landmarkTypes[number];
export const isLandmarkType = (type?: string): type is LandmarkType => landmarkTypes.some((entry) => entry === type);
export const isRoadEndpoint = (type?: string) => roadEndpointTypes.some((entry) => entry === type);

export const placeTypeLabels: Record<PlaceType, string> = {
  realm: "Realm or kingdom", region: "Region or province",
  land: "Land", sea: "Sea", lake: "Lake", forest: "Forest", mountains: "Mountains", hills: "Hills", marsh: "Marsh",
  city: "City", town: "Town", village: "Village", port: "Port", castle: "Castle",
  crossroads: "Crossroads",
  poi: "Point of interest", monument: "Monument or landmark", fountain: "Fountain", statue: "Statue",
  district: "District", inn: "Inn or tavern", temple: "Temple", market: "Market square", harbour: "Harbour", park: "Park or garden", gate: "Gate", building: "Building", room: "Room",
};

export const placeTypeGroups: [string, PlaceType[]][] = [
  ["Territories", ["realm", "region"]],
  ["Terrain", ["land", "sea", "lake", "forest", "mountains", "hills", "marsh"]],
  ["Settlements", ["city", "town", "village", "port", "castle"]],
  ["Road network", ["crossroads"]],
  ["Sights", ["poi", "monument", "fountain", "statue"]],
  ["Inside a place", ["district", "inn", "temple", "market", "harbour", "park", "gate", "building", "room"]],
];

type Nested = { id: string; parentId?: string };

/** The locations whose parent is missing, themselves, or leads back round to them. */
export function brokenParents(locations: Nested[]) {
  const parents = new Map(locations.map(({ id, parentId }) => [id, parentId]));
  const broken = new Set<string>();
  for (const { id, parentId } of locations) {
    if (parentId === undefined) continue;
    if (!parents.has(parentId) || leadsTo(parents, parentId, id)) broken.add(id);
  }
  return broken;
}

/** Whether walking up from `from` reaches `target`. */
export function leadsTo(parents: Map<string, string | undefined>, from: string, target: string) {
  const seen = new Set<string>();
  for (let at: string | undefined = from; at !== undefined && !seen.has(at); at = parents.get(at)) {
    if (at === target) return true;
    seen.add(at);
  }
  return false;
}
