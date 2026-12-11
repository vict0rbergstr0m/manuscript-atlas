import { characterLooks, type Look } from "../lib/character-colors";
import { buildPlaces, describePlace } from "../lib/places";
import { bundledDemo, scenesInChapter, type Manuscript } from "../lib/manuscript";
import { fullName } from "../lib/schema/titles";

type Location = NonNullable<Manuscript["map"]>["locations"][number];
/** A location with a pin. */
export type Place = Location & { x: number; y: number };
export const pinned = (location: Location): location is Place => location.x !== undefined && location.y !== undefined;
export type FileEditor = { manuscript: string; revision: string };
export type PlaceDetails = ReturnType<typeof describePlace>;
export type CatalogPlace = PlaceDetails & { pin?: Place };
export type MapEditor = FileEditor & { locations: CatalogPlace[] };

export function buildMapEditor(data: Manuscript, catalog: ReturnType<typeof buildPlaces>, file: FileEditor): MapEditor {
  const pins = new Map(data.map?.locations.filter(pinned).map((pin) => [pin.id, pin]));
  const locations = [...catalog.places.values()].map((place) => ({
    ...describePlace(data, place), pin: place.mapLocationId ? pins.get(place.mapLocationId) : undefined,
  })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { ...file, locations };
}
type Source = { chapterId: string; chapterNumber: number; sceneId?: string; sceneTitle?: string };
type KnownPlace = { locationId: string; source: Source };
export type CharacterPosition = {
  id: string;
  name: string;
  /** The first word of the name, without the title, for the marker. */
  short: string;
  look: Look;
  status: "known" | "last-known" | "unplaced";
  /** Set when the location has a pin. */
  place?: Place;
  /** The location's name, pinned or not. */
  placeName?: string;
  source: Source;
};

export function buildMap(data: Manuscript, filename: string, catalog: ReturnType<typeof buildPlaces>) {
  const map = data.map ?? { locations: [] };
  const looks = characterLooks(data, filename);
  const places = new Map(map.locations.map((place) => [place.id, place]));
  const pins = map.locations.filter(pinned);
  const pinsById = new Map(pins.map((pin) => [pin.id, pin]));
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
      const locationId = scene.locationId ?? catalog.scenes.get(scene.id)?.mapLocationId;
      if (locationId) {
        revealedPlaces.add(locationId);
        chapterPlaces.add(locationId);
      }
      for (const id of scene.characterIds) {
        appearances.set(id, sceneSource);
        latest.set(id, locationId);
        if (locationId) lastKnown.set(id, { locationId, source: sceneSource });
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
    for (const character of data.characters) {
      const { id } = character;
      const appearance = appearances.get(id);
      if (!appearance || hidden.has(id)) continue;
      const confirmed = lastKnown.get(id);
      characters.push({
        id, name: fullName(character), short: character.name.split(/\s+/)[0], look: looks[id],
        status: latest.get(id) ? "known" : confirmed ? "last-known" : "unplaced",
        place: confirmed && pinsById.get(confirmed.locationId),
        placeName: confirmed && places.get(confirmed.locationId)?.name,
        source: confirmed?.source ?? appearance,
      });
    }

    const settings = chapter.primaryLocationId ? [chapter.primaryLocationId] : [...chapterPlaces];
    return {
      id: chapter.id,
      title: chapter.title,
      number: index + 1,
      settings: settings.map((id) => places.get(id)!.name),
      places: pins.filter(({ id }) => revealedPlaces.has(id)),
      characters,
    };
  });

  const demo = filename === bundledDemo.value;
  const placeDetails = Object.fromEntries([...catalog.places.values()].flatMap((place) => {
    if (!place.mapLocationId) return [];
    const details = describePlace(data, place);
    // The reading map only needs descriptions that have a release chapter.
    return [[place.mapLocationId, { ...details, note: details.visibleFrom ? details.note : undefined }]];
  }));
  return { frames, placeDetails, demo, configured: Boolean(map.image || pins.length), image: map.image && !demo ? `/map-image?${new URLSearchParams({ manuscript: filename, image: map.image })}` : null };
}

export type MapModel = ReturnType<typeof buildMap>;
