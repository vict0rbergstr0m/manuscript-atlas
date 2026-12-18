import { characterLooks, type Look } from "../lib/character-colors";
import { buildPlaces, describePlace } from "../lib/places";
import { scenesInChapter, type Manuscript } from "../lib/manuscript";
import { fullName } from "../lib/schema/titles";
import { placeTree } from "../lib/place-tree";
import { mappedPlaceId } from "../lib/schema/place-names";
import { reachOf, type Visit } from "../lib/map-reach";

export { buildMapPlaces, type MapListPlace } from "../lib/map-list";
export type FileEditor = { manuscript: string; revision: string };
export type PlaceDetails = ReturnType<typeof describePlace>;
/** What the map page may change. `records` is false for projects that are not upgraded yet: they cannot set types or add locations. */
export type MapEditor = FileEditor & { records: boolean };
type Source = { chapterId: string; chapterNumber: number; sceneId?: string; sceneTitle?: string };
type KnownPlace = { locationId: string; source: Source };
export type CharacterPosition = {
  id: string;
  name: string;
  /** The first word of the name, without the title, for the marker. */
  short: string;
  look: Look;
  status: "known" | "last-known" | "unplaced";
  /** The location the character was last at, if any. */
  locationId?: string;
  placeName?: string;
  source: Source;
};

export function buildMap(data: Manuscript, filename: string, catalog: ReturnType<typeof buildPlaces>) {
  const map = data.map ?? { locations: [] };
  const looks = characterLooks(data, filename);
  const places = new Map(map.locations.map((place) => [place.id, place]));
  const appearances = new Map<string, Source>();
  const lastKnown = new Map<string, KnownPlace>();
  // Where the story has been, in reading order: the reading map inks in what it has reached, and a character's journey is the places they went.
  const visits: Visit[] = [];

  const frames = data.chapters.map((chapter, index) => {
    const source = { chapterId: chapter.id, chapterNumber: index + 1 };
    const chapterPlaces = new Set<string>();
    const latest = new Map<string, string | undefined>();
    const hidden = new Set<string>();
    const chapterScenes = scenesInChapter(data.scenes, chapter.id);

    for (const scene of chapterScenes) {
      const sceneSource = { ...source, sceneId: scene.id, sceneTitle: scene.title };
      const locationId = scene.locationId ?? catalog.scenes.get(scene.id)?.mapLocationId;
      if (locationId) {
        chapterPlaces.add(locationId);
        visits.push({ chapterNumber: index + 1, locationId, characterIds: scene.characterIds });
      }
      for (const id of scene.characterIds) {
        appearances.set(id, sceneSource);
        latest.set(id, locationId);
        if (locationId) lastKnown.set(id, { locationId, source: sceneSource });
      }
    }

    for (const [id, override] of Object.entries(chapter.characterLocations ?? {})) {
      if (override.status === "hidden") {
        hidden.add(id);
        continue;
      }
      if (!latest.has(id)) appearances.set(id, source);
      if (override.status === "at") {
        visits.push({ chapterNumber: index + 1, locationId: override.locationId, characterIds: [id] });
        latest.set(id, override.locationId);
        lastKnown.set(id, { locationId: override.locationId, source });
      } else {
        latest.set(id, undefined);
      }
    }

    const characters: CharacterPosition[] = [];
    for (const character of data.characters) {
      const { id } = character;
      const appearance = appearances.get(id);
      if (!appearance || hidden.has(id)) continue;
      const confirmed = lastKnown.get(id);
      characters.push({
        id, name: fullName(character), short: character.name.split(/\s+/)[0], look: looks[id],
        status: latest.get(id) ? "known" : confirmed ? "last-known" : "unplaced",
        locationId: confirmed?.locationId,
        placeName: confirmed && places.get(confirmed.locationId)?.name,
        source: confirmed?.source ?? appearance,
      });
    }

    if (chapter.primaryLocationId && places.has(chapter.primaryLocationId)) visits.push({ chapterNumber: index + 1, locationId: chapter.primaryLocationId });
    const settings = chapter.primaryLocationId ? [chapter.primaryLocationId] : [...chapterPlaces];
    return {
      id: chapter.id,
      title: chapter.title,
      number: index + 1,
      settings: settings.map((id) => places.get(id)!.name),
      characters,
    };
  });

  const placeDetails = Object.fromEntries([...catalog.places.values()].flatMap((place) => {
    const details = describePlace(data, place);
    // The reading map only needs descriptions that have a release chapter.
    return [[place.id, { ...details, note: details.visibleFrom ? details.note : undefined }]];
  }));
  const tree = placeTree(new Map([...catalog.places].map(([id, { name }]) => [id, { id, name }])), data.map?.locations);
  const { reachedAt, visitedAt, itineraries } = reachOf(visits, mappedPlaceId, tree.ancestors);
  return { frames, placeDetails, reachedAt, visitedAt, itineraries };
}

export type MapModel = ReturnType<typeof buildMap>;
