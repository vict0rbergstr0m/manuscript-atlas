import "server-only";
import type { Manuscript } from "./schema/manuscript";
import { mappedPlaceId } from "./schema/place-names";
import type { PlaceType } from "./schema/place-types";

type Located = { id: string; name: string };

/** Which place lies inside which, as place page IDs. Only mapped places can nest; the rest stand alone. */
export function placeTree(places: Map<string, Located>, locations: NonNullable<Manuscript["map"]>["locations"] = []) {
  const types = new Map<string, PlaceType>();
  const parents = new Map<string, string>();
  const children = new Map<string, string[]>();
  for (const { id, type, parentId } of locations) {
    const placeId = mappedPlaceId(id);
    if (!places.has(placeId)) continue;
    if (type) types.set(placeId, type);
    const parent = parentId && mappedPlaceId(parentId);
    if (parent && places.has(parent)) parents.set(placeId, parent);
  }
  const byName = (a: string, b: string) => places.get(a)!.name.localeCompare(places.get(b)!.name) || a.localeCompare(b);
  for (const [id, parent] of parents) children.set(parent, [...children.get(parent) ?? [], id]);
  for (const list of children.values()) list.sort(byName);

  /** Root first. The guard is for a loop the merge should already have removed. */
  function ancestors(id: string) {
    const up: string[] = [];
    for (let at = parents.get(id); at !== undefined && !up.includes(at) && at !== id; at = parents.get(at)) up.unshift(at);
    return up;
  }
  function descendants(id: string): string[] {
    const seen = new Set([id]);
    const down: string[] = [];
    for (const next = [...children.get(id) ?? []]; next.length;) {
      const at = next.shift()!;
      if (seen.has(at)) continue;
      seen.add(at);
      down.push(at);
      next.push(...children.get(at) ?? []);
    }
    return down;
  }
  /** Every place, each followed by what lies inside it. */
  function order() {
    const roots = [...places.keys()].filter((id) => !parents.has(id)).sort(byName);
    const seen = new Set<string>();
    const walk = (id: string): string[] => seen.has(id) ? [] : (seen.add(id), [id, ...(children.get(id) ?? []).flatMap(walk)]);
    return roots.flatMap(walk);
  }
  return {
    type: (id: string) => types.get(id),
    parent: (id: string) => parents.get(id),
    children: (id: string) => children.get(id) ?? [],
    ancestors, descendants, order,
  };
}
