import { bundledDemo, scenesInChapter, type Manuscript } from "../lib/manuscript";

export type Place = NonNullable<Manuscript["map"]>["locations"][number];
export type MapEditor = { manuscript: string; revision: string; locations: Place[] };
type Source = { chapterId: string; chapterNumber: number; sceneId?: string; sceneTitle?: string };
type KnownPlace = { locationId: string; source: Source };
export type CharacterPosition = {
  id: string;
  name: string;
  status: "known" | "last-known" | "unplaced";
  place?: Place;
  source: Source;
};

export function buildMap(data: Manuscript, filename: string) {
  const { map } = data;
  if (!map) return null;
  const places = new Map(map.locations.map((place) => [place.id, place]));
  const appearances = new Map<string, Source>();
  const lastKnown = new Map<string, KnownPlace>();
  const revealedPlaces = new Set<string>();

  const frames = data.chapters.map((chapter, index) => {
    const source = { chapterId: chapter.id, chapterNumber: index + 1 };
    const chapterPlaces = new Set<string>();
    const latest = new Map<string, string | undefined>();
    const hidden = new Set<string>();
    const chapterScenes = scenesInChapter(data.scenes, chapter.id);

    for (const scene of chapterScenes) {
      const sceneSource = { ...source, sceneId: scene.id, sceneTitle: scene.title };
      if (scene.locationId) {
        revealedPlaces.add(scene.locationId);
        chapterPlaces.add(scene.locationId);
      }
      for (const id of scene.characterIds) {
        appearances.set(id, sceneSource);
        latest.set(id, scene.locationId);
        if (scene.locationId) lastKnown.set(id, { locationId: scene.locationId, source: sceneSource });
      }
    }

    if (chapter.primaryLocationId) revealedPlaces.add(chapter.primaryLocationId);
    for (const [id, override] of Object.entries(chapter.characterLocations ?? {})) {
      if (override.status === "hidden") {
        hidden.add(id);
        continue;
      }
      if (!latest.has(id)) appearances.set(id, source);
      if (override.status === "at") {
        latest.set(id, override.locationId);
        lastKnown.set(id, { locationId: override.locationId, source });
        revealedPlaces.add(override.locationId);
      } else {
        latest.set(id, undefined);
      }
    }

    const characters: CharacterPosition[] = [];
    for (const { id, name } of data.characters) {
      const appearance = appearances.get(id);
      if (!appearance || hidden.has(id)) continue;
      const confirmed = lastKnown.get(id);
      characters.push({
        id, name,
        status: latest.get(id) ? "known" : confirmed ? "last-known" : "unplaced",
        place: confirmed && places.get(confirmed.locationId),
        source: confirmed?.source ?? appearance,
      });
    }

    const settings = chapter.primaryLocationId ? [chapter.primaryLocationId] : [...chapterPlaces];
    return {
      id: chapter.id,
      title: chapter.title,
      number: index + 1,
      settings: settings.map((id) => places.get(id)!.name),
      places: map.locations.filter(({ id }) => revealedPlaces.has(id)),
      characters,
    };
  });

  const demo = filename === bundledDemo.value;
  return { frames, demo, image: map.image && !demo ? `/map-image?${new URLSearchParams({ manuscript: filename, image: map.image })}` : null };
}

export type MapModel = NonNullable<ReturnType<typeof buildMap>>;
