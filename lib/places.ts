import "server-only";
import { createHash } from "node:crypto";
import { scenesInChapter, type Manuscript } from "./manuscript";

type Place = {
  id: string;
  name: string;
  aliases: string[];
  mapLocationId?: string;
  mapChapterId?: string;
  scenes: Manuscript["scenes"];
  chapterIds: Set<string>;
};

function placeKey(name: string) {
  return name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function placeHref(placeId: string, chapterId?: string) {
  return `/places/${placeId}${chapterId ? `?chapter=${encodeURIComponent(chapterId)}` : ""}`;
}

export function buildPlaces(data: Manuscript) {
  const places = new Map<string, Place>();
  const scenes = new Map<string, Place>();
  const mappedByName = new Map<string, Place[]>();
  const aliases = new Map(Object.entries(data.placeAliases ?? {}).map(([name, list]) => [placeKey(name), list]));
  for (const { id, name } of data.map?.locations ?? []) {
    const key = placeKey(name);
    const place: Place = { id: `map-${id}`, name, mapLocationId: id, aliases: aliases.get(key) ?? [],
      chapterIds: new Set(), scenes: [] };
    places.set(place.id, place);
    mappedByName.set(key, [...(mappedByName.get(key) ?? []), place]);
  }

  for (const chapter of data.chapters) {
    const registerMappedChapter = (locationId: string) => {
      const place = places.get(`map-${locationId}`);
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
        place = places.get(`map-${scene.locationId}`);
      } else if (scene.place?.trim()) {
        const name = scene.place.trim();
        const key = placeKey(name);
        if (/^(unknown|unspecified|unclear|n\/a)[.!]?$/u.test(key)) continue;
        const matching = mappedByName.get(key);
        if (matching?.length === 1) {
          place = matching[0];
        } else {
          const id = `name-${createHash("sha256").update(key).digest("hex").slice(0, 20)}`;
          place = places.get(id) ?? { id, name, aliases: aliases.get(key) ?? [], chapterIds: new Set(), scenes: [] };
          places.set(id, place);
        }
      }
      if (!place) continue;
      place.chapterIds.add(chapter.id);
      place.scenes.push(scene);
      scenes.set(scene.id, place);
    }
  }

  return { places, scenes };
}
