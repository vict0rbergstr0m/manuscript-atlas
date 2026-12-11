import { characterLooks, type Look } from "../lib/character-colors";
import { buildPlaces, describePlace } from "../lib/places";
import { placeTree } from "../lib/place-tree";
import { scenesInChapter, type Manuscript } from "../lib/manuscript";
import { mappedPlaceId } from "../lib/schema/place-names";
import type { Condition } from "../lib/schema/conditions";
import type { MapBlob } from "../lib/schema/map";
import type { PlaceType } from "../lib/schema/place-types";
import { fullName } from "../lib/schema/titles";

export type FileEditor = { manuscript: string; revision: string };
export type PlaceDetails = ReturnType<typeof describePlace>;
/** What the map page may change. `records` is false for projects that are not upgraded yet: they cannot set types or add locations. */
export type MapEditor = FileEditor & { records: boolean };
/** A place as the map's list shows it, nested like the Locations page. Positions are percentages; IDs are place page IDs. */
export type MapListPlace = {
  id: string; name: string; href: string; depth: number;
  /** Missing for a place that so far only comes from scene labels. */
  locationId?: string;
  type?: PlaceType; parentId?: string;
  aliases?: string[];
  x?: number; y?: number; reach?: number;
  /** Extra blobs, next to the spot and reach above. */
  blobs?: MapBlob[];
  /** What the text says about where it lies; `to` is a place page ID here. */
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
      ...(location?.aliases?.length ? { aliases: location.aliases } : {}),
      ...(location?.reach !== undefined ? { reach: location.reach } : {}),
      ...(location?.blobs?.length ? { blobs: location.blobs } : {}),
      ...(location?.conditions?.length ? { conditions: location.conditions.map((condition) => ({ ...condition, to: mappedPlaceId(condition.to) })) } : {}),
    };
  });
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
  return { frames, placeDetails };
}

export type MapModel = ReturnType<typeof buildMap>;
