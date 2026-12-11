/** How places are named and identified. Shared by the merge and the place catalog. */

export function placeKey(name: string) {
  return name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

/** The place page's ID for a map location. Locations made from a scene label keep that label's ID. */
export function mappedPlaceId(locationId: string) {
  return /^name-[a-f0-9]{20}$/.test(locationId) ? locationId : `map-${locationId}`;
}

export function uniqueNames(names: Iterable<string>, except?: string) {
  const seen = new Set(except === undefined ? [] : [placeKey(except)]);
  return [...names].filter((name) => !seen.has(placeKey(name)) && Boolean(seen.add(placeKey(name))));
}

type Named = { name: string; aliases?: string[]; formerNames?: string[] };

/** A location's own list of aliases wins; otherwise those recorded under any name it has had. */
export function locationAliases({ name, aliases, formerNames }: Named, placeAliases: Record<string, string[]> = {}) {
  if (aliases) return uniqueNames(aliases, name);
  const names = new Set([name, ...formerNames ?? []].map(placeKey));
  return uniqueNames(Object.entries(placeAliases).flatMap(([key, list]) => names.has(placeKey(key)) ? list : []), name);
}
