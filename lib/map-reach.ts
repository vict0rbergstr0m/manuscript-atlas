/**
 * What the reader has reached, chapter by chapter: the first chapter each place is set in (a scene, a chapter's main place, a character put there),
 * counted for the place and every place it lies inside, and each character's journey. Pure, so the reading map's page and its tests share it.
 */

/** A time the story is at a map location. Visits are given in reading order: chapters ascending, scenes in their order. */
export type Visit = { chapterNumber: number; locationId: string; characterIds?: readonly string[] };
export type Stop = { chapterNumber: number; locationId: string };

export type Reach = {
  /** The first chapter (from 1) each place, and each place it lies inside, is reached in. Keys are place page IDs. */
  reachedAt: Record<string, number>;
  /** The same for a place the story names itself, without the places it lies inside. */
  visitedAt: Record<string, number>;
  /** The places each character goes to, in order, one stop for each time it changes (a character that stays, or comes back to the same place at once, adds none). */
  itineraries: Record<string, Stop[]>;
};

/** `placeOf` turns a location ID into the place page's ID; `ancestors` lists the places a place lies inside, in any order. */
export function reachOf(visits: readonly Visit[], placeOf: (locationId: string) => string, ancestors: (placeId: string) => readonly string[]): Reach {
  const reachedAt: Record<string, number> = {}, visitedAt: Record<string, number> = {}, itineraries: Record<string, Stop[]> = {};
  for (const { chapterNumber, locationId, characterIds = [] } of visits) {
    const place = placeOf(locationId);
    if (!(place in visitedAt)) visitedAt[place] = chapterNumber;
    for (const id of [place, ...ancestors(place)]) if (!(id in reachedAt)) reachedAt[id] = chapterNumber;
    for (const character of characterIds) {
      const stops = itineraries[character] ??= [];
      if (stops.at(-1)?.locationId !== locationId) stops.push({ chapterNumber, locationId });
    }
  }
  return { reachedAt, visitedAt, itineraries };
}

/** The places reached by `chapter` (from 1). */
export function reachedBy(reachedAt: Record<string, number>, chapter: number): Set<string> {
  const reached = new Set<string>();
  for (const [id, first] of Object.entries(reachedAt)) if (first <= chapter) reached.add(id);
  return reached;
}

/** A character's stops up to and including `chapter`. */
export const journeyTo = (itinerary: readonly Stop[] | undefined, chapter: number): Stop[] => (itinerary ?? []).filter((stop) => stop.chapterNumber <= chapter);
