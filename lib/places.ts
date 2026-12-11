import "server-only";
import { createHash } from "node:crypto";
import { scenesInChapter, type Manuscript } from "./manuscript";
import { locationAliases, mappedPlaceId, placeKey, uniqueNames } from "./schema/place-names";

type Place = {
  id: string;
  name: string;
  aliases: string[];
  /** Everything the place is written as, for linking names in the text. */
  names: string[];
  mapLocationId?: string;
  mapChapterId?: string;
  scenes: Manuscript["scenes"];
  chapterIds: Set<string>;
};

export function placeHref(placeId: string, chapterId?: string, through?: string) {
  const query = new URLSearchParams();
  if (chapterId) query.set("chapter", chapterId);
  if (through) query.set("through", through);
  return `/places/${placeId}${query.size ? `?${query}` : ""}`;
}

export function describePlace(data: Manuscript, place: Place) {
  const chapters = data.chapters.flatMap(({ id, title }, index) => place.chapterIds.has(id) ? [{
    id, title, number: index + 1,
    scenes: place.scenes.filter(({ chapterId }) => chapterId === id).map(({ id, title }) => ({ id, title })),
  }] : []);
  const note = Object.hasOwn(data.placeDetails ?? {}, place.id) ? data.placeDetails?.[place.id] : undefined;
  const releaseIndex = data.chapters.findIndex(({ id }) => id === note?.visibleFromChapterId);
  return { id: place.id, name: place.name, href: placeHref(place.id), chapters, note,
    visibleFrom: releaseIndex === -1 || !chapters.length ? undefined : Math.max(releaseIndex + 1, chapters[0].number) };
}

export function buildPlaces(data: Manuscript) {
  const places = new Map<string, Place>();
  const scenes = new Map<string, Place>();
  const mentions = new Map<string, Place[]>();
  const mappedByName = new Map<string, Place[]>();
  const mappedByOtherName = new Map<string, Set<Place>>();
  const aliases = new Map(Object.entries(data.placeAliases ?? {}).map(([name, list]) => [placeKey(name), list]));
  const hidden = new Set(data.hiddenPlaces?.map(placeKey));
  for (const location of data.map?.locations ?? []) {
    const { id, name, formerNames = [] } = location;
    const key = placeKey(name);
    const others = locationAliases(location, data.placeAliases);
    const place: Place = { id: mappedPlaceId(id), name, mapLocationId: id, aliases: others,
      names: uniqueNames([name, ...others, ...formerNames]), chapterIds: new Set(), scenes: [] };
    places.set(place.id, place);
    mappedByName.set(key, [...(mappedByName.get(key) ?? []), place]);
    // Only names recorded on the location itself decide where a scene label leads.
    for (const other of [...formerNames, ...location.aliases ?? []].map(placeKey)) {
      mappedByOtherName.set(other, (mappedByOtherName.get(other) ?? new Set()).add(place));
    }
  }

  function getPlace(name: string) {
    const key = placeKey(name);
    if (/^(unknown|unspecified|unclear|n\/a)[.!]?$/u.test(key)) return undefined;
    const mapped = mappedByName.get(key);
    if (mapped?.length === 1) return mapped[0];
    const other = mappedByOtherName.get(key);
    if (!mapped && other?.size === 1) return [...other][0];
    if (!mapped && hidden.has(key)) return undefined;
    const id = `name-${createHash("sha256").update(key).digest("hex").slice(0, 20)}`;
    const place = places.get(id) ?? { id, name, aliases: aliases.get(key) ?? [], names: uniqueNames([name, ...aliases.get(key) ?? []]),
      chapterIds: new Set<string>(), scenes: [] };
    places.set(id, place);
    return place;
  }

  for (const chapter of data.chapters) {
    const registerMappedChapter = (locationId: string) => {
      const place = places.get(mappedPlaceId(locationId));
      if (place) {
        place.chapterIds.add(chapter.id);
        place.mapChapterId ??= chapter.id;
      }
    };
    if (chapter.primaryLocationId) registerMappedChapter(chapter.primaryLocationId);
    for (const override of Object.values(chapter.characterLocations ?? {})) {
      if (override.status === "at") registerMappedChapter(override.locationId);
    }

    for (const scene of scenesInChapter(data.scenes, chapter.id)) {
      let place: Place | undefined;
      if (scene.locationId) {
        registerMappedChapter(scene.locationId);
        place = places.get(mappedPlaceId(scene.locationId));
      } else if (scene.place?.trim()) {
        place = getPlace(scene.place.trim());
        if (place?.mapLocationId) registerMappedChapter(place.mapLocationId);
      }
      if (!place) continue;
      place.chapterIds.add(chapter.id);
      place.scenes.push(scene);
      scenes.set(scene.id, place);
    }

    const mentioned = new Set<Place>();
    for (const name of chapter.mentionedPlaces ?? []) {
      const place = getPlace(name.trim());
      if (!place) continue;
      place.chapterIds.add(chapter.id);
      mentioned.add(place);
    }
    if (mentioned.size) mentions.set(chapter.id, [...mentioned]);
  }

  return { places, scenes, mentions };
}
