"use client";

import { polygonArea } from "d3-polygon";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { cityOf } from "../../lib/city-of";
import { clampInto, clampIntoRings, defaultReach, landmarkSize, mapInput, settlementTypes, sizeRange, toCity, toWorld } from "../../lib/map-gen";
import { useMapEngine } from "./use-map-engine";
import { isInner } from "../../lib/map-gen/layout";
import { reachOfMetres, sizeMetres } from "../../lib/map-gen/district-area";
import { applyPlan, isSizedSettlement, type QuarterKind, planKeys, planOf, settlementSize, type SettlementSettings, type SettlementValues } from "../../lib/schema/settlement";
import type { EditAction } from "../../lib/schema/edit-actions";
import type { MapBlob, MapFeature } from "../../lib/schema/map";
import { roadKey } from "../../lib/map-gen/road-key";
import type { RoadClass } from "../../lib/map-gen/traffic";
import type { Tint } from "../../lib/schema/tints";
import { describeCondition } from "../../lib/schema/conditions";
import { mappedPlaceId } from "../../lib/schema/place-names";
import { isLandmarkType, isRoadEndpoint, placeTypeGroups, placeTypeLabels, type FeatureType, type LandmarkType, type PlaceType } from "../../lib/schema/place-types";
import type { CharacterPosition, MapEditor, MapListPlace, MapModel } from "../map-data";
import { PlaceAppearances, placeDescription } from "../place-details";
import { reaches, useManuscriptEdit } from "../use-manuscript-edit";
import { clusterKey } from "./character-clusters";
import { MapCanvas, statusLabel, type CanvasApi, type Point, type Spot, type Standing } from "./map-canvas";
import { applyFeatures, applyPlaces, confirmed, editingFeature, notYetSaved, removingFeatures, rolledBack, type FeatureChange, type Layer, type Override } from "./layers";
import { MapDefs } from "./map-defs";
import type { ReaderView } from "./fog";
import { journeyOf } from "../../lib/map-gen/journey";
import { readerHoles } from "../../lib/map-gen/reader";
import { journeyTo } from "../../lib/map-reach";
import { asRequest, autoRoadsEntry, blobsEntry, combine, featureAddEntry, featureRemoveEntry, moveFeatureEntry, placeEntry, reachEntry, removalEntry, removeManyEntry, roadAddEntry, roadClassEntry, roadRemoveEntry, roadSizeEntry,
  characterEntry, onWallEntry, settingsEntry, settlementEntry, tintEntry, useMapHistory, wallEntry, wallShapeEntry, type Entry } from "./history";
import { inTextField, selectionForDelete, shortcutFor } from "./map-keyboard";
import { SettlementControls } from "./settlement-controls";
import { DetailCard, type BlobProps, type ReachProps, type RoadProps } from "./panel/detail-card";
import { Panel, type PanelTab } from "./panel/panel";
import { MapTab } from "./panel/map-tab";
import { PlacesTab, kindChips, statusChips } from "./panel/places-tab";
import { SelectedTab } from "./panel/selected-tab";
import { HintChip, SavePill } from "./status";
import { ToolRail, type Tool } from "./tool-rail";
import { TopBar } from "./top-bar";
import { useListDrag, type Carried } from "./use-list-drag";

export const defaultSeed = 1;
export const defaultWidthKm = 400;
/** A map is this much as tall as it is wide, until it is given a height. */
export const defaultHeightRatio = 0.7;
const noFeatures: MapFeature[] = [];
const featureName = (type: FeatureType) => `Unnamed ${placeTypeLabels[type].toLowerCase()}`;
const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
/** The types that live inside a settlement: dropping one near a city or town makes it part of it, if it has no parent yet, and only these can be dropped in a city view. */
const joiners: PlaceType[] = ["district", "inn", "temple", "market", "harbour", "park", "gate", "building", "room", "castle", "poi", "monument", "fountain", "statue"];
/** What a new blob of a district starts at, in the city view's units of 10 px. */
const DISTRICT_SIZE = 6;
/** A district's Size slider runs in metres of radius, 10 at a time, from this to a share of the city's radius. */
const DISTRICT_MIN_M = 40, DISTRICT_MAX_SHARE = 0.8;
const openable: PlaceType[] = ["city", "town", "port", "castle"];
const territoryTypes: PlaceType[] = ["realm", "region"];

const roadClassNames: Record<RoadClass, string> = { king: "King's road", road: "Road", track: "Track", path: "Path" };

/** The map page's address: the world, or a city's own map. */
/** What a place shows once population, density and the city plan are changed the way `settings` says. */
function settledPlace(place: SettlementValues, settings: SettlementSettings): Override {
  const { population, density } = settings, plan: Record<string, unknown> = { ...planOf(place) };
  applyPlan(plan, settings);
  return { ...(population === undefined ? {} : { population }), ...(density === undefined ? {} : { density }), ...Object.fromEntries(planKeys.map((key) => [key, plan[key]])) };
}

export function mapHref(query: { chapter?: string; city?: string; place?: string }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  return `/map${params.size ? `?${params}` : ""}`;
}

function CharacterDetail({ character, placeName }: { character: CharacterPosition; placeName?: string }) {
  const { source } = character;
  return (
    <>
      <h3>{character.name}</h3>
      <p className="eyebrow">{statusLabel(character)}</p>
      {placeName && <p>{placeName}</p>}
      <div className="timeline-links">
        <Link href={source.sceneId ? `/scenes/${source.sceneId}` : `/chapters/${source.chapterId}`}>
          Ch. {source.chapterNumber}{source.sceneTitle && ` · ${source.sceneTitle}`}
        </Link>
        <Link href={`/characters/${character.id}`}>Character sheet</Link>
      </div>
    </>
  );
}

export function MapWorkspace({ model, places, bookTitle, seed = defaultSeed, widthKm = defaultWidthKm, heightKm, features = noFeatures, editor, initialChapter, highlightedPlace, cityId }: {
  model: MapModel;
  places: MapListPlace[];
  /** The book's title, for the map's cartouche. */
  bookTitle?: string;
  seed?: number;
  widthKm?: number;
  /** 70% of the width when missing. */
  heightKm?: number;
  /** Unnamed places and the roads drawn between places. */
  features?: MapFeature[];
  editor?: MapEditor;
  initialChapter?: string;
  highlightedPlace?: string;
  /** A city, town or port (place page ID) to show its own map of. */
  cityId?: string;
}) {
  const router = useRouter();
  const [chapterId, setChapter] = useState(initialChapter);
  const [filtered, setFiltered] = useState<string[]>([]);
  const [characterId, selectCharacter] = useState<string>();
  /** The cluster of characters at one place that the reader opened on the map. */
  const [openCluster, setOpenCluster] = useState<string>();
  const [placeId, selectPlace] = useState(() => places.find(({ id, locationId }) => id === highlightedPlace || locationId === highlightedPlace)?.id);
  /** What the author just changed, each edit on its own, shown until the saved project that has it arrives. */
  const [layers, setLayers] = useState<Layer[]>([]);
  const layerKey = useRef(0);
  const [reachDraft, setReachDraft] = useState<{ id: string; value: number }>();
  /** The size of an extra blob while its slider is being moved. */
  const [blobDraft, setBlobDraft] = useState<{ id: string; index: number; value: number }>();
  const [form, setForm] = useState({ name: "", type: "", parentId: "" });
  const [width, setWidth] = useState<string>();
  const [height, setHeight] = useState<string>();
  const [roadId, selectRoad] = useState<string>();
  const [roadMode, setRoadMode] = useState(false);
  const [roadFrom, setRoadFrom] = useState<string>();
  /** The place being dragged, from the list or on the map. */
  const [carrying, setCarrying] = useState<string>();
  const [promoting, setPromoting] = useState<{ id: string; name: string }>();
  /** Something that must wait for what it needs from the saved project, so the controls for it are locked until it is done. */
  const [locked, setLocked] = useState(false);
  const [query, setQuery] = useState("");
  const [chips, setChips] = useState<string[]>([]);
  const [focus, setFocus] = useState<{ x: number; y: number; at: number }>();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [cityFit, setCityFit] = useState<{ id: string; zoom: number }>();
  const search = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<PanelTab>("places");
  const [panelOpen, setPanelOpen] = useState(true);
  /** The sheet slides only once the remembered state is in place. */
  const [slides, setSlides] = useState(false);
  /** The tab the author was on before a selection took them to Selected, when it was Places. */
  const cameFrom = useRef<PanelTab>(undefined);
  const wantSearch = useRef(false);
  const edit = useManuscriptEdit();
  /** What cannot be edited while the project catches up: it reads a size, or the name of a location, that the saved project has to give first. */
  const hold = locked || edit.refreshing;
  const canvasApi = useRef<CanvasApi>(null);
  /** A place or feature waiting for a click on the map to say where it goes. */
  const [placing, setPlacing] = useState<Carried>();
  const [helpOpen, setHelpOpen] = useState(false);
  const mapHistory = useMapHistory(editor?.manuscript ?? "");
  const nextUndo = mapHistory.history.past.at(-1), nextRedo = mapHistory.history.future.at(-1);
  // A drag from the panel is the same as one on the map: the canvas shows the ghost, and the drop goes where it would from there.
  const listDrag = useListDrag({
    move: (source, x, y) => canvasApi.current?.carryTo(source.kind === "place" ? source.id : "feature:new", x, y),
    drop: (source, x, y) => dropCarried(source, canvasApi.current?.pointAt(x, y)),
    end: () => canvasApi.current?.endCarry(),
  });

  // The page that arrives with a revision has every edit up to it; the layers for those go, and the ones for edits still on their way stay.
  const revision = editor?.revision;
  const shownLayers = useMemo(() => notYetSaved(layers, revision, reaches), [layers, revision]);
  useEffect(() => setLayers((previous) => notYetSaved(previous, revision, reaches)), [revision]);
  // A conflict means the project changed elsewhere: nothing shown on top of it can be trusted, and the author is told to reload.
  const conflict = edit.notice?.conflict;
  useEffect(() => { if (conflict) setLayers([]); }, [conflict]);
  const list = useMemo(() => applyPlaces(places, shownLayers), [places, shownLayers]);
  const byId = useMemo(() => new Map(list.map((place) => [place.id, place])), [list]);
  const featureList = useMemo(() => applyFeatures(features, shownLayers), [features, shownLayers]);
  const featureById = useMemo(() => new Map(featureList.flatMap((feature) => feature.type === "road" ? [] : [[feature.id, feature] as const])), [featureList]);
  // The engine caches on the identity of its input, so a change must make a new object.
  const input = useMemo(() => mapInput(list, featureList, seed, widthKm, heightKm), [list, seed, widthKm, heightKm, featureList]);
  // While a place with conditions is dragged, the ground that meets them is shaded.
  const holding = carrying ?? (listDrag.carry?.source.kind === "place" ? listDrag.carry.source.id : placing?.kind === "place" ? placing.id : undefined);
  // A place that is not a placed city, town or port has no map of its own, and the world shows instead.
  // The engine builds off the main thread: until a build lands, the map before the edit stays.
  const { world, city, pending: stale, ask } = useMapEngine(input, cityId, cityFit?.id === cityId ? cityFit?.zoom : undefined);
  const [zoneOf, setZoneOf] = useState<{ id: string; d: string; cells: number } | null>(null);
  const holdingHere = holding && byId.has(holding) ? holding : undefined;
  useEffect(() => {
    if (!holdingHere) return;
    let live = true;
    ask({ kind: "zone", input, id: holdingHere }).then((found) => live && setZoneOf(found && { id: holdingHere, ...found }), () => {});
    return () => { live = false; };
  }, [ask, input, holdingHere]);
  const zone = zoneOf && zoneOf.id === holdingHere ? zoneOf : null;
  useEffect(() => {
    if (city && cityId && cityFit?.id !== cityId) setCityFit({ id: cityId, zoom: city.zoom });
  }, [city, cityId, cityFit]);
  const cityPlace = city ? byId.get(cityId!) : undefined;
  /** The district a place must stay inside in the city view: the one round a district, or round the district a place stands in. Only a district inside another has one. */
  const holderOf = (id: string) => {
    const place = byId.get(id);
    if (!city || !place) return undefined;
    const chain = [...ancestorsOf(place)].filter((up) => up.type === "district");
    return place.type === "district" ? chain[0] : chain[1];
  };
  const holderRings = (id: string) => { const holder = holderOf(id); return holder && city?.districts.find((district) => district.id === holder.id)?.rings; };
  // While such a place is dragged, its parent's ground is shaded: it can be dropped only there.
  const holderZone = holding && city ? holderRings(holding)?.map((ring) => `M${ring.map(([x, y]) => `${x},${y}`).join("L")}Z`).join("") : undefined;
  /** What the side list shows before the reading map takes out what is not reached: everything, or in a city view the city and what lies inside it. */
  const inView = useMemo(() => {
    if (!city) return list;
    return list.filter((place) => {
      for (let at: MapListPlace | undefined = place, guard = 0; at && guard < 50; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) if (at.id === cityId) return true;
      return false;
    });
  }, [city, list, byId, cityId]);

  const index = Math.max(0, model.frames.findIndex(({ id }) => id === chapterId));
  const frame = model.frames[index];
  const selectedPlace = placeId ? byId.get(placeId) : undefined;

  // The reading map: what the story has not reached by this chapter is under fog, with no names, markers or list entries. It is on while reading and off while editing until the choice is made.
  const chapterNumber = frame?.number ?? 0;
  const [readerChoice, setReaderChoice] = useState<boolean>();
  useEffect(() => { const stored = localStorage.getItem("atlas-map-reader"); if (stored) setReaderChoice(stored === "on"); }, []);
  const chooseReader = (on: boolean) => { setReaderChoice(on); localStorage.setItem("atlas-map-reader", on ? "on" : "off"); };
  /** Without anywhere the story is set there is nothing to ink in, so the map stays whole. */
  const storyPlaced = chapterNumber > 0 && Object.keys(model.reachedAt).length > 0;
  const readerOn = storyPlaced && (readerChoice ?? !editor);
  // The chapter the reader came from, which the fog grows the new ground in from (see useFog).
  const [track, setTrack] = useState({ chapter: chapterNumber, from: chapterNumber });
  if (track.chapter !== chapterNumber) setTrack({ chapter: chapterNumber, from: track.chapter });
  const reachedHere = (id: string | undefined) => id !== undefined && (model.reachedAt[id] ?? Infinity) <= chapterNumber;
  /** A city nothing has reached is fog all over; one that is reached is open wholly, whatever is inside it. */
  const sheetOpen = Boolean(city && reachedHere(cityId));
  const unreached = useMemo(() => readerOn && !sheetOpen ? new Set(list.filter(({ id }) => !((model.reachedAt[id] ?? Infinity) <= chapterNumber)).map(({ id }) => id)) : undefined, [readerOn, sheetOpen, list, model.reachedAt, chapterNumber]);
  const worldHoles = useMemo(() => readerOn && !city ? readerHoles(world, model.reachedAt, chapterNumber, model.visitedAt) : undefined, [readerOn, city, world, model.reachedAt, model.visitedAt, chapterNumber]);
  const reader = useMemo<ReaderView | undefined>(() => {
    if (!unreached) return undefined;
    if (city) return { holes: [], hidden: unreached, hideAll: true, from: track.from, chapter: chapterNumber };
    return worldHoles && { holes: worldHoles, hidden: unreached, from: track.from, chapter: chapterNumber };
  }, [unreached, city, worldHoles, track.from, chapterNumber]);
  const shown = useMemo(() => unreached ? inView.filter(({ id }) => !unreached.has(id)) : inView, [inView, unreached]);

  function position(place?: MapListPlace) {
    if (place?.hidden) return undefined;
    if (place?.x !== undefined && place.y !== undefined) return { x: place.x, y: place.y };
    if (place && city?.autoPlaced[place.id]) return city.autoPlaced[place.id];
    return place && world.autoPlaced[place.id];
  }
  /** Where something at a location stands: its own spot, an automatic one, or the nearest placed place around it. `within` says the city shown is at or above that place. */
  function spotOf(locationId: string) {
    let found: Point | undefined, within = false, name = "";
    for (let at = byId.get(mappedPlaceId(locationId)), guard = 0; at && guard < 50; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) {
      within ||= at.id === cityId;
      if (!found && (found = position(at))) name = at.name;
      if (found && (within || !city)) break;
    }
    return found && { ...found, within, name };
  }
  /** World percent to the percent of the sheet shown; undefined when it falls off a city sheet. */
  function onSheet(x: number, y: number): Point | undefined {
    if (!city) return { x, y };
    const [cx, cy] = toCity(city, x, y);
    return cx >= 0 && cx <= 100 && cy >= 0 && cy <= 100 ? { x: Math.round(cx * 100) / 100, y: Math.round(cy * 100) / 100 } : undefined;
  }

  const visible = useMemo(() => (frame?.characters ?? []).filter(({ id }) => !filtered.includes(id)), [frame, filtered]);
  // Memoised so the canvas's overlay keeps its props while the view pans or something is dragged.
  /* eslint-disable react-hooks/exhaustive-deps -- spotOf, onSheet and position only read these */
  const standing = useMemo<Standing[]>(() => visible.flatMap((character) => {
    const found = character.locationId ? spotOf(character.locationId) : undefined;
    const spot = found && (!city || found.within) ? onSheet(found.x, found.y) : undefined;
    return spot ? [{ character, ...spot, placeName: character.placeName ?? "", spotName: found?.name ?? "" }] : [];
  }), [visible, city, world, byId, cityId]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const onMap = new Set(standing.map(({ character }) => character.id));
  const selectedCharacter = visible.find(({ id }) => id === characterId);
  // The selected character's journey up to this chapter: the places they were set at, as spots on the sheet shown.
  /* eslint-disable react-hooks/exhaustive-deps -- spotOf and onSheet only read these */
  const journey = useMemo(() => {
    if (!selectedCharacter || !chapterNumber) return undefined;
    const sheet = city ?? world;
    const stops = journeyTo(model.itineraries[selectedCharacter.id], chapterNumber).flatMap(({ locationId, chapterNumber: chapter }) => {
      const found = spotOf(locationId), at = found && (!city || found.within) ? onSheet(found.x, found.y) : undefined;
      if (!at) return [];
      const ids: string[] = [];
      for (let up = byId.get(mappedPlaceId(locationId)), guard = 0; up && guard < 50; up = up.parentId ? byId.get(up.parentId) : undefined, guard++) ids.push(up.id);
      return [{ x: at.x * sheet.width / 100, y: at.y * sheet.height / 100, ids, chapter }];
    });
    return stops.length ? journeyOf(city ? [] : world.roads, stops) : undefined;
  }, [selectedCharacter?.id, chapterNumber, model.itineraries, city, world, byId, cityId]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const clusterMembers = openCluster ? standing.filter(({ x, y }) => clusterKey(x, y) === openCluster).sort((a, b) => Number(a.character.status === "last-known") - Number(b.character.status === "last-known") || a.character.name.localeCompare(b.character.name)) : [];
  // A cluster is opened for one chapter and one map.
  useEffect(() => setOpenCluster(undefined), [chapterId, cityId]);
  /* eslint-disable react-hooks/exhaustive-deps -- position and onSheet only read these */
  const spots = useMemo<Spot[]>(() => {
    const out: Spot[] = shown.flatMap((place) => {
      const found = place.type && position(place), marker = city?.markers.find(({ id }) => id === place.id);
      // A place the city set at its edge, off the sheet where the world put it, is grabbed where it stands.
      const at = marker && place.id !== cityId ? { x: Math.round(marker.x / city!.width * 10000) / 100, y: Math.round(marker.y / city!.height * 10000) / 100 } : found && onSheet(found.x, found.y);
      return at && place.type ? [{ id: place.id, name: place.name, type: place.type, ...at,
        ...(place.id === cityId ? { fixed: true } : {}),
        ...(place.x === undefined && (world.autoPlaced[place.id] || city?.autoPlaced[place.id]) ? { auto: true } : {}) }] : [];
    });
    // Unnamed features belong to the world, not to a city's sheet.
    if (!city && !readerOn) for (const feature of featureById.values()) out.push({ id: feature.id, name: featureName(feature.type), type: feature.type, x: feature.x, y: feature.y, unnamed: true });
    return out;
  }, [shown, city, world, cityId, featureById, readerOn]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const selectedSpot = spots.find(({ id }) => id === placeId);
  // A city opened with something selected centres on it, once.
  const centred = useRef(false);
  useEffect(() => {
    if (centred.current || !city || !highlightedPlace || !selectedSpot || selectedSpot.id === cityId) return;
    centred.current = true;
    setFocus({ x: selectedSpot.x, y: selectedSpot.y, at: Date.now() });
  }, [city, highlightedPlace, selectedSpot, cityId]);
  const selectedFeature = placeId ? featureById.get(placeId) : undefined;
  const nameOf = (id: string) => byId.get(id)?.name ?? (featureById.get(id) ? featureName(featureById.get(id)!.type) : "a place");
  const road = roadId ? world.roads.find((entry) => roadKey(entry) === roadId) : undefined;
  /** The road feature behind the selected road, when the author drew it or gave it a size. */
  const drawnRoad = road?.roadId ? featureList.find((entry) => entry.id === road.roadId && entry.type === "road") : undefined;

  // The side list: what matches the search and chips, with the places they lie inside kept for context.
  const terms = fold(query).split(/\s+/).filter(Boolean), filtering = terms.length > 0 || chips.length > 0;
  const placedNow = (place: MapListPlace) => place.x !== undefined || Boolean(world.autoPlaced[place.id]);
  function matches(place: MapListPlace) {
    if (terms.length) {
      const text = fold([place.name, ...place.aliases ?? []].join("\n"));
      if (!terms.every((term) => text.includes(term))) return false;
    }
    const states = chips.filter((chip) => statusChips.includes(chip)), kinds = chips.filter((chip) => kindChips.includes(chip));
    if (states.length && !states.some((chip) => chip === "Needs a type" ? !place.type : chip === "Placed" ? placedNow(place) : !placedNow(place))) return false;
    return !kinds.length || kinds.some((chip) => Boolean(place.type && placeTypeGroups.find(([group]) => group === chip)?.[1].includes(place.type)));
  }
  const matched = new Set(shown.filter(matches).map(({ id }) => id));
  const kept = new Set(matched);
  for (const id of matched) for (let at = byId.get(id)?.parentId, guard = 0; at && guard < 50 && !kept.has(at); at = byId.get(at)?.parentId, guard++) kept.add(at);
  const listed = filtering ? shown.filter(({ id }) => kept.has(id)) : shown;

  const cityHref = (id: string, place?: string) => mapHref({ chapter: frame?.id ?? chapterId, city: id, place });
  const worldHref = mapHref({ chapter: frame?.id ?? chapterId, place: cityId });
  function openCity(id: string) {
    const place = byId.get(id);
    if (id !== cityId && place?.type && openable.includes(place.type) && position(place)) router.push(cityHref(id));
  }

  const status = (place: MapListPlace) => !place.type ? "needs-type" : place.x !== undefined ? "placed" :
    world.autoPlaced[place.id] || city?.autoPlaced[place.id] ? "auto" : "unplaced";
  const statusText = { "needs-type": "Needs a type", placed: "Placed", auto: "Auto-placed", unplaced: "Not placed" };
  function toggleSelection(id: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function selectBox(ids: string[]) {
    setSelectedIds((previous) => selectionMode ? new Set([...previous, ...ids]) : new Set(ids));
  }

  /** The saves that have not been answered, so undo can wait for the edits it would undo. */
  const flying = useRef(new Set<Promise<unknown>>());
  const send = (url: string, body: object, message: string) => {
    const sent = edit.save(url, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manuscript: editor!.manuscript, revision: editor!.revision, ...body }),
    }, message);
    flying.current.add(sent);
    void sent.finally(() => flying.current.delete(sent));
    return sent;
  };
  /** Shows an edit at once and keeps showing it until the project that has it arrives. If it is not saved, only it is taken back. */
  async function optimistic(change: { places?: Record<string, Override>; features?: FeatureChange }, sent: ReturnType<typeof send>, key = ++layerKey.current) {
    setLayers((previous) => previous.some((layer) => layer.key === key) ? previous.map((layer) => layer.key === key ? { key, ...change } : layer) : [...previous, { key, ...change }]);
    const saved = await sent;
    setLayers((previous) => saved && saved.revision ? confirmed(previous, key, saved.revision) : rolledBack(previous, key));
    return saved;
  }
  /** Shows a change at once while what it waits for is worked out; `optimistic` with the same key then takes it over, or `rolledBack` takes it away. */
  function provisional(places: Record<string, Override>) {
    const key = ++layerKey.current;
    setLayers((previous) => [...previous, { key, places }]);
    return key;
  }
  /** What comes of all the saves on their way, after what they were saved for has been done. */
  async function allSaved() {
    while (flying.current.size) await Promise.allSettled([...flying.current]);
    await new Promise((resolve) => setTimeout(resolve));
  }
  const record = (action: EditAction, message: string) => send("/edit", { action }, message);

  /** What an edit that was saved is undone and redone with. */
  const remember = (entry: Entry) => mapHistory.push(entry);
  const stoodAt = (place: MapListPlace) => ({ x: place.x, y: place.y, hidden: place.hidden, parentId: place.parentId });
  const ownerOf = (id: string) => ({ id, feature: featureById.has(id) });
  const nameOfOwner = (id: string) => byId.get(id)?.name ?? (featureById.get(id) ? featureName(featureById.get(id)!.type) : "this place");

  /** Saves a change to the features, showing `shown` until the saved project arrives. */
  async function editFeature(change: object, message: string, shown?: FeatureChange) {
    if (!editor) return false;
    const sent = send("/map-places", { feature: change }, message);
    return shown ? optimistic({ features: shown }, sent) : sent;
  }

  async function addFeature(type: FeatureType, point: Point) {
    const saved = await editFeature({ action: "add", type, ...point }, `Added ${featureName(type).toLowerCase()}.`);
    if (saved && saved.id) {
      remember(featureAddEntry({ id: saved.id, type, ...point }, featureName(type).toLowerCase()));
      choosePlace(saved.id);
    }
  }

  /** What was carried from the panel, or waited for a click, goes where the pointer or the click is. */
  function dropCarried(source: Carried, point?: Point) {
    setPlacing(undefined);
    if (!point) return;
    if (source.kind === "place") void dropPlace(source.id, point);
    else if (!city && editor) void addFeature(source.type as FeatureType, point);
  }

  /** The places above `place`, nearest first. */
  function* ancestorsOf(place: MapListPlace) {
    for (let up = place.parentId ? byId.get(place.parentId) : undefined, guard = 0; up && guard < 50; up = up.parentId ? byId.get(up.parentId) : undefined, guard++) yield up;
  }

  async function dropPlace(id: string, point: Point) {
    // A drag from the list may end on a list that is no longer shown, so it cannot be left to say so.
    setCarrying(undefined);
    if (selectedIds.has(id) && selectedIds.size > 1) {
      if (!editor) return;
      let target = point;
      if (city) [target.x, target.y] = toWorld(city, point.x, point.y);
      const originFeature = featureById.get(id);
      const originPlace = byId.get(id);
      const origin = originFeature ? { x: originFeature.x, y: originFeature.y } : originPlace ? position(originPlace) : undefined;
      if (!origin) return;
      const dx = target.x - origin.x, dy = target.y - origin.y;
      const batch: object[] = [], entries: Entry[] = [], moved: Record<string, Override> = {}, movedFeatures: Record<string, Point> = {};
      for (const selectedId of selectedIds) {
        const place = byId.get(selectedId);
        if (place) {
          const at = position(place);
          if (at) {
            const x = Math.max(0, Math.min(100, at.x + dx)), y = Math.max(0, Math.min(100, at.y + dy));
            batch.push({ placeId: selectedId, x, y });
            moved[selectedId] = { x, y, hidden: false };
            entries.push(placeEntry(selectedId, place.name, stoodAt(place), { x, y }));
          }
        }
        const feature = featureById.get(selectedId);
        if (feature) {
          const x = Math.max(0, Math.min(100, feature.x + dx)), y = Math.max(0, Math.min(100, feature.y + dy));
          batch.push({ feature: { action: "move", id: selectedId, x, y } });
          movedFeatures[selectedId] = { x, y };
          entries.push(moveFeatureEntry(selectedId, featureName(feature.type), { x: feature.x, y: feature.y }, { x, y }));
        }
      }
      if (batch.length && await optimistic({ places: moved, features: (list) => list.map((entry) => entry.id in movedFeatures ? { ...entry, ...movedFeatures[entry.id] } as MapFeature : entry) },
        send("/map-places", { batch }, `Moved ${batch.length} selected item${batch.length === 1 ? "" : "s"} together.`))) {
        remember(combine(`move of ${batch.length} selected item${batch.length === 1 ? "" : "s"}`, entries));
      }
      return;
    }
    const feature = featureById.get(id);
    if (feature) {
      if (!city && await editFeature({ action: "move", id, ...point }, "Feature moved.", editingFeature(id, (entry) => ({ ...entry, ...point })))) {
        remember(moveFeatureEntry(id, featureName(feature.type), { x: feature.x, y: feature.y }, point));
      }
      return;
    }
    const place = byId.get(id);
    if (!editor || !place?.type || (city && !joiners.includes(place.type))) return;
    let { x, y } = point;
    // On a city's sheet the drop is in the city's coordinates; places keep world percentages.
    if (city) [x, y] = toWorld(city, x, y).map((value) => +Math.max(0, Math.min(100, value)).toFixed(8));
    // The engine's answers below can wait behind a build, so the place stands where it was dropped meanwhile.
    const shown = provisional({ [id]: { x, y, hidden: false } });
    let message = "Location saved.";
    let parentId: string | undefined;
    const parent = place.parentId ? byId.get(place.parentId) : undefined;
    // A place without a parent dropped in a city view becomes part of that city, when the project can hold parents.
    const adopt = !parent && city && editor.records ? cityId : undefined;
    if (parent || adopt) {
      const area = await ask({ kind: "area", id, input: adopt ? { ...input, places: input.places.map((other) => other.id === id ? { ...other, parentId: adopt } : other) } : input });
      if (area?.kind === "polygon" && !area.points.length) {
        edit.setNotice({ text: "There is no dry settlement footprint to place this inside. Add land or move the settlement first.", error: true });
        setLayers((previous) => rolledBack(previous, shown));
        return;
      }
      const kept = area && clampInto(area, x, y, world.height);
      if (kept?.moved) {
        ({ x, y } = kept);
        // a place in a district is kept inside the city that holds it
        const holder = parent?.type === "district" ? [...ancestorsOf(parent)].find((a) => isSizedSettlement(a.type)) ?? parent : parent ?? cityPlace;
        message = `Kept inside ${holder?.name}`;
      } else if (adopt) message = `Now inside ${cityPlace?.name}`;
      parentId = adopt;
    } else if (!city && editor.records && (joiners.includes(place.type) || settlementTypes.includes(place.type))) {
      // A settlement joins the realm or region whose land it is dropped in.
      const target = await ask({ kind: "join", input, x, y, drop: { id, type: place.type } });
      if (target !== undefined && target !== id) {
        parentId = target;
        message = `Now inside ${byId.get(target)?.name ?? "it"}`;
      }
    }
    // a district inside another, and what stands in it, stays on its parent's ground
    const rings = city ? holderRings(id) : undefined;
    if (city && rings) {
      const [cx, cy] = toCity(city, x, y), to = clampIntoRings(rings, cx * 10, cy * 7);
      if (to.moved) {
        [x, y] = toWorld(city, to.x / 10, to.y / 7).map((value) => +Math.max(0, Math.min(100, value)).toFixed(8));
        message = `Kept inside ${holderOf(id)?.name}`;
      }
    }
    // Dropping outside what the text says is allowed, and says so.
    const gaps = await ask({ kind: "gaps", input, id, x, y });
    if (gaps.length) message += ` ${gaps.join(" ")}`;
    const before = stoodAt(place);
    selectPlace(id);
    const saved = await optimistic({ places: { [id]: { x, y, hidden: false } } }, send("/map-places", { placeId: id, x, y, parentId }, message), shown);
    if (saved) remember(placeEntry(id, place.name, before, { x, y, parentId }));
  }

  async function removeFromMap(id: string) {
    const place = byId.get(id);
    if (await optimistic({ places: { [id]: { x: undefined, y: undefined, hidden: true } } }, send("/map-places", { placeId: id, unplace: true }, "Removed from the map."))
      && place?.x !== undefined && place.y !== undefined) remember(removalEntry(id, place.name, { x: place.x, y: place.y }));
  }

  async function pinPlace(id: string) {
    const place = byId.get(id), at = position(place);
    if (!editor || !place || !at) return;
    const before = stoodAt(place);
    if (await optimistic({ places: { [id]: { x: at.x, y: at.y } } }, send("/map-places", { placeId: id, x: at.x, y: at.y }, "Pinned suggested spot."))) remember(placeEntry(id, place.name, before, at, `pin of ${place.name}`));
  }

  async function pinSuggested(only?: Set<string>) {
    const spots = { ...world.autoPlaced, ...(city?.autoPlaced ?? {}) };
    const ids = Object.keys(spots).filter((id) => (!only || only.has(id)) && byId.has(id) && byId.get(id)?.x === undefined);
    if (!editor || !ids.length) return;
    const overrides = Object.fromEntries(ids.map((id) => [id, spots[id]]));
    const entries = ids.map((id) => placeEntry(id, byId.get(id)!.name, stoodAt(byId.get(id)!), spots[id]));
    const batch = ids.map((id) => ({ placeId: id, ...spots[id] }));
    if (await optimistic({ places: overrides }, send("/map-places", { batch }, `Pinned ${ids.length} suggested spot${ids.length === 1 ? "" : "s"}.`))) remember(combine(`pin of ${ids.length} suggested spot${ids.length === 1 ? "" : "s"}`, entries));
  }

  async function removeSelected(ids: Set<string> = selectedIds) {
    if (!editor || !ids.size) return;
    if (city && cityId && ids.has(cityId)) {
      edit.setNotice({ text: "The open city cannot be removed here. Deselect it or return to the world map.", error: true });
      return;
    }
    const placeIds = [...ids].filter((id) => {
      const place = byId.get(id);
      return place && Boolean(position(place));
    });
    const featureIds = [...ids].filter((id) => featureById.has(id));
    const roadIds = [...ids].filter((id) => world.roads.some((entry) => entry.roadId === id));
    if (placeIds.length + featureIds.length + roadIds.length !== ids.size) {
      edit.setNotice({ text: "Some selected items are no longer on the map. Clear the selection and try again.", error: true });
      return;
    }
    const counts = [
      `${placeIds.length} place${placeIds.length === 1 ? "" : "s"}`,
      `${featureIds.length} unnamed feature${featureIds.length === 1 ? "" : "s"}`,
      `${roadIds.length} road${roadIds.length === 1 ? "" : "s"}`,
    ].join(", ");
    // A few can be put back with Undo; a lot deserves a question first.
    if (ids.size > 5 && !window.confirm(`Remove ${counts} from the map? You can undo it.`)) return;
    const batch = [
      ...roadIds.map((id) => ({ feature: { action: "unroad" as const, id } })),
      ...placeIds.map((placeId) => ({ placeId, unplace: true as const })),
      ...featureIds.map((id) => ({ feature: { action: "remove" as const, id } })),
    ];
    const stored = (id: string) => featureList.find((entry) => entry.id === id)!;
    const removing = {
      roads: roadIds.map(stored), features: featureIds.map(stored),
      places: placeIds.map((id) => ({ id, ...stoodAt(byId.get(id)!) })),
      attached: featureList.filter((entry) => entry.type === "road" && (featureIds.includes(entry.fromId) || featureIds.includes(entry.toId))),
    };
    const gone = { places: Object.fromEntries(placeIds.map((id) => [id, { x: undefined, y: undefined, hidden: true }])), features: removingFeatures([...roadIds, ...featureIds], true) };
    if (await optimistic(gone, send("/map-places", { batch }, `Removed ${counts}.`))) {
      remember(removeManyEntry(`removal of ${ids.size} item${ids.size === 1 ? "" : "s"}`, removing));
      setSelectedIds(new Set());
      if (placeId && ids.has(placeId)) selectPlace(undefined);
      if (roadId && ids.has(roadId)) selectRoad(undefined);
    }
  }

  async function saveReach(id: string, reach: number | null) {
    const feature = featureById.get(id), place = byId.get(id), before = (feature ?? place)?.reach;
    if (reach === before || (reach === null && before === undefined)) return setReachDraft(undefined);
    // The layer takes over from the draft in the same render, so the slider does not jump back.
    const saved = feature
      ? editFeature({ action: "reach", id, reach }, "Reach saved.", editingFeature(id, ({ reach: _, ...rest }) => ({ ...rest, ...(reach === null ? {} : { reach }) }) as MapFeature))
      : optimistic({ places: { [id]: { reach: reach ?? undefined } } }, send("/map-places", { placeId: id, reach }, "Reach saved."));
    setReachDraft(undefined);
    if (await saved) remember(reachEntry(ownerOf(id), nameOfOwner(id), before, reach));
  }

  async function saveSettlement(id: string, settings: SettlementSettings) {
    if (!editor) return false;
    const feature = featureById.get(id), owner = feature ?? byId.get(id), before: SettlementValues = { population: owner?.population, density: owner?.density, ...planOf(owner ?? {}) };
    const message = planKeys.some((key) => settings[key] !== undefined) && settings.population === undefined && settings.density === undefined ? "Layout saved." : "Population and density saved.";
    const saved = feature ? await editFeature({ action: "settlement", id, settings }, message,
      editingFeature(id, (entry) => {
        const rest = Object.fromEntries(Object.entries(settings).filter(([key]) => !(planKeys as readonly string[]).includes(key))), next = { ...entry, ...rest } as Record<string, unknown>;
        applyPlan(next, settings);
        return next as typeof entry;
      }))
      : await optimistic({ places: { [id]: settledPlace(owner ?? {}, settings) } }, send("/map-places", { placeId: id, settlement: settings }, message));
    if (saved) remember(settlementEntry(ownerOf(id), nameOfOwner(id), before, settings));
    return Boolean(saved);
  }

  async function saveAutomaticRoads(id: string, autoRoads: boolean) {
    if (!editor) return;
    const message = autoRoads ? "Automatic roads enabled." : "Automatic roads disabled. You can still draw roads here.";
    const feature = featureById.get(id), before = (feature ?? byId.get(id))?.autoRoads;
    const saved = feature
      ? await editFeature({ action: "auto-roads", id, autoRoads }, message, editingFeature(id, (entry) => ({ ...entry, autoRoads })))
      : await optimistic({ places: { [id]: { autoRoads } } }, send("/map-places", { placeId: id, autoRoads }, message));
    if (saved) remember(autoRoadsEntry(ownerOf(id), nameOfOwner(id), before, autoRoads));
  }

  async function saveDistrictWall(id: string, walled: boolean) {
    if (!editor) return;
    const before = byId.get(id)?.walled;
    if (await optimistic({ places: { [id]: { walled } } }, send("/map-places", { placeId: id, walled }, walled ? "District wall added." : "District wall removed."))) remember(wallEntry(id, nameOfOwner(id), before, walled));
  }

  async function saveWallShape(id: string, wallShape: number | null) {
    if (!editor) return;
    const before = byId.get(id)?.wallShape;
    if (await optimistic({ places: { [id]: { wallShape: wallShape ?? undefined } } }, send("/map-places", { placeId: id, wallShape }, wallShape ? "Wall shape saved." : "Wall shape back to automatic."))) remember(wallShapeEntry(id, nameOfOwner(id), before, wallShape));
  }

  async function saveTint(id: string, tint: Tint | null) {
    if (!editor) return;
    const before = byId.get(id)?.tint;
    if (await optimistic({ places: { [id]: { tint: tint ?? undefined } } }, send("/map-places", { placeId: id, tint }, tint ? "District tint saved." : "District tint back to automatic."))) remember(tintEntry(id, nameOfOwner(id), before, tint));
  }

  /** What the city round a district says its quarters are like, for a district that sets nothing of its own. */
  function inheritedCharacter(owner: { parentId?: string }) {
    let quarter: QuarterKind | undefined, ruined: boolean | undefined;
    for (let at = owner.parentId ? byId.get(owner.parentId) : undefined, guard = 0; at && guard < 20; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) {
      quarter ??= at.quarter; ruined ??= at.ruined;
    }
    return { quarter: quarter ?? "common", ruined: ruined ?? false };
  }

  async function saveCharacter(id: string, change: { quarter?: QuarterKind | null; ruined?: boolean | null }) {
    if (!editor) return;
    const place = byId.get(id), before = { quarter: place?.quarter, ruined: place?.ruined };
    const patch = Object.fromEntries(Object.entries(change).map(([key, value]) => [key, value ?? undefined]));
    if (await optimistic({ places: { [id]: patch } }, send("/map-places", { placeId: id, character: change }, "District saved."))) remember(characterEntry(id, nameOfOwner(id), before, change));
  }

  async function saveOnWall(id: string, onWall: boolean) {
    if (!editor) return;
    const place = byId.get(id), before = place?.onWall;
    // A place that only stands where the map suggests has no spot for the wall to run through: it is pinned where it stands, in the same step.
    const auto = onWall && place && place.x === undefined ? position(place) : undefined;
    const message = onWall ? "Place put on the wall." : "Place taken off the wall.";
    const sent = auto ? send("/map-places", { batch: [{ placeId: id, x: auto.x, y: auto.y }, { placeId: id, onWall }] }, message) : send("/map-places", { placeId: id, onWall }, message);
    if (!await optimistic({ places: { [id]: { onWall, ...(auto ? { x: auto.x, y: auto.y } : {}) } } }, sent)) return;
    if (auto) remember(combine(`wall position of ${nameOfOwner(id)}`, [placeEntry(id, nameOfOwner(id), stoodAt(place!), auto), onWallEntry(id, nameOfOwner(id), before, onWall)]));
    else remember(onWallEntry(id, nameOfOwner(id), before, onWall));
  }

  /** Changes the extra blobs of a place or feature, showing `next` until the saved project arrives. */
  async function editBlob(id: string, change: object, next: MapBlob[], message: string, label: string) {
    if (!editor) return;
    const feature = featureById.get(id), before = (feature ?? byId.get(id))?.blobs ?? [];
    const saved = feature
      ? editFeature({ action: "blob", id, blob: change }, message, editingFeature(id, ({ blobs: _, ...rest }) => ({ ...rest, ...(next.length ? { blobs: next } : {}) }) as MapFeature))
      : optimistic({ places: { [id]: { blobs: next } } }, send("/map-places", { placeId: id, blob: change }, message));
    // The layer takes over from the draft in the same render, so the slider does not jump back.
    setBlobDraft(undefined);
    if (await saved) remember(blobsEntry(ownerOf(id), nameOfOwner(id), label, before, next));
  }

  /** A new blob stands next to the last one, the same size. */
  function addBlob() {
    const owner = selectedFeature ?? selectedPlace;
    if (!owner || owner.x === undefined || owner.y === undefined || !owner.type) return;
    const blobs = owner.blobs ?? [], last = blobs.at(-1), terrainType = owner.type in defaultReach;
    const settlementReach = isSizedSettlement(owner.type) ? Math.sqrt(settlementSize(owner.type, owner).areaKm2 / Math.PI) / widthKm * 100 : undefined;
    // a district's blob is about the size of a landmark, in the city's own view
    const districtReach = city && owner.type === "district" ? +(DISTRICT_SIZE / city.zoom).toFixed(8) : undefined;
    const reach = Math.min(24, last?.reach ?? settlementReach ?? districtReach ?? (terrainType ? owner.reach ?? defaultReach[owner.type as keyof typeof defaultReach] : territoryTypes.includes(owner.type) ? 6 : 3));
    const from = last ?? { x: owner.x, y: owner.y }, round = (value: number) => +Math.max(0, Math.min(100, value)).toFixed(8);
    const x = round(from.x + reach * 1.2 > 100 ? from.x - reach * 1.2 : from.x + reach * 1.2), y = round(from.y);
    void editBlob(owner.id, { action: "add", x, y, reach }, [...blobs, { x, y, reach }], "Blob added.", "adding a blob");
  }

  function moveBlob(index: number, point: Point) {
    const owner = selectedFeature ?? selectedPlace, blobs = owner?.blobs;
    if (!owner || !blobs?.[index]) return;
    const [x, y] = (city ? toWorld(city, point.x, point.y) : [point.x, point.y]).map((value) => +Math.max(0, Math.min(100, value)).toFixed(8));
    void editBlob(owner.id, { action: "move", index, x, y }, blobs.map((blob, at) => at === index ? { ...blob, x, y } : blob), "Blob moved.", "moving a blob");
  }

  function sizeBlob(index: number, reach: number) {
    const owner = selectedFeature ?? selectedPlace, blobs = owner?.blobs;
    if (!owner || !blobs?.[index]) return;
    if (blobs[index].reach === reach) return setBlobDraft(undefined);
    void editBlob(owner.id, { action: "reach", index, reach }, blobs.map((blob, at) => at === index ? { ...blob, reach } : blob), "Blob size saved.", "resizing a blob");
  }

  function removeBlob(index: number) {
    const owner = selectedFeature ?? selectedPlace;
    if (owner?.blobs?.[index]) void editBlob(owner.id, { action: "remove", index }, owner.blobs.filter((_, at) => at !== index), "Blob removed.", "removing a blob");
  }

  async function removeFeature(id: string) {
    const feature = featureList.find((entry) => entry.id === id);
    const attached = featureList.filter((entry) => entry.type === "road" && (entry.fromId === id || entry.toId === id));
    const saved = await editFeature({ action: "remove", id }, "Feature removed.",
      removingFeatures([id], true));
    if (saved) {
      if (feature) remember(featureRemoveEntry(feature, featureName((feature as Exclude<MapFeature, { type: "road" }>).type), attached));
      selectPlace(undefined);
    }
  }

  async function removeRoad(id: string) {
    const road = featureList.find((entry) => entry.id === id);
    const saved = await editFeature({ action: "unroad", id }, "Road removed.", removingFeatures([id]));
    if (saved) {
      if (road) remember(roadRemoveEntry(road));
      selectRoad(undefined);
    }
  }

  /** Sets the size of the selected road. On a road the author drew it is kept on that road; on a generated one it is drawn as a road of its own between the same two places, which the map then treats as that leg. */
  async function saveRoadClass(next: RoadClass | null) {
    if (!editor || !road) return;
    if (drawnRoad?.type === "road") {
      const id = drawnRoad.id, before = drawnRoad.roadClass;
      if (before === (next ?? undefined)) return;
      const saved = await editFeature({ action: "roadclass", id, roadClass: next }, next ? "Road size saved." : "Road size back to automatic.",
        (list) => list.map((entry) => entry.id === id && entry.type === "road" ? (({ roadClass: _, ...rest }) => ({ ...rest, ...(next ? { roadClass: next } : {}) }))(entry) as MapFeature : entry));
      if (saved) remember(roadClassEntry(id, before, next));
      return;
    }
    if (!next) return;
    const from = roadEnd(road.fromId), to = roadEnd(road.toId);
    if (!from || !to) return edit.setNotice({ text: "This road does not join two locations, so its size cannot be set.", error: true });
    const saved = await editFeature({ action: "road", fromId: from, toId: to, roadClass: next }, "Road size saved.");
    if (saved && saved.id) {
      remember(roadSizeEntry({ id: saved.id, type: "road", fromId: from, toId: to, roadClass: next }));
      selectRoad(saved.id);
    }
  }

  async function makeLocation(event: FormEvent) {
    event.preventDefault();
    const name = promoting?.name.trim();
    if (!promoting || !name) return;
    // The new location needs the project to have it before anything can refer to it, so nothing else is edited meanwhile.
    const saved = await exclusive(() => editFeature({ action: "promote", id: promoting.id, name }, `${name} is now a location. Undo and redo start over.`));
    if (saved) {
      // The feature is gone and a location has taken its place under a new ID, which what came before cannot find.
      mapHistory.clear();
      setPromoting(undefined);
      if (saved.id) selectPlace(saved.id);
    }
  }

  /** Runs what needs the saved project before anything else can follow, with the controls for it locked. */
  async function exclusive<T>(task: () => Promise<T>) {
    setLocked(true);
    try { return await task(); } finally { setLocked(false); }
  }

  /** Undo and redo take their turns, each after the edits on their way are saved, so they take back what the author last did and not what was saved last. */
  const stepping = useRef<Promise<unknown>>(Promise.resolve());
  function step(direction: "undo" | "redo") {
    if (!editor) return;
    setPlacing(undefined);
    stepping.current = stepping.current.then(() => takeStep(direction));
  }
  /** Undo and redo send what the edit stored, as one save. If that fails, the project changed in the meantime, and the history cannot be trusted. */
  async function takeStep(direction: "undo" | "redo") {
    await allSaved();
    const now = mapHistory.now(), entry = direction === "undo" ? now.past.at(-1) : now.future.at(-1);
    if (!entry) return;
    if (await send("/map-places", asRequest(direction === "undo" ? entry.undo : entry.redo), `${direction === "undo" ? "Undid" : "Redid"} ${entry.label}.`)) {
      if (direction === "undo") mapHistory.undone(); else mapHistory.redone();
      setSelectedIds(new Set());
    } else mapHistory.clear();
  }

  function toggleRoadMode(on: boolean) {
    setRoadMode(on);
    setRoadFrom(undefined);
    edit.setNotice(on ? { text: "Click a place or feature, then the one it should join." } : undefined);
  }

  /** The ID a road's file knows a spot by: a feature's own, or the location behind a place. */
  const roadEnd = (id: string) => featureById.has(id) ? id : byId.get(id)?.locationId;
  async function pickRoadEnd(id: string) {
    if (!editor) return;
    if (!roadEnd(id)) return edit.setNotice({ text: `${nameOf(id)} is not a location yet, so a road cannot end there.`, error: true });
    if (roadFrom === undefined) {
      setRoadFrom(id);
      return edit.setNotice({ text: `Road from ${nameOf(id)}. Now click where it should go.` });
    }
    if (roadFrom === id) {
      setRoadFrom(undefined);
      return edit.setNotice({ text: "Click a place or feature, then the one it should join." });
    }
    const from = roadFrom;
    setRoadFrom(undefined);
    if (!await ask({ kind: "route", input, from, to: id })) {
      return edit.setNotice({ text: `No land route between ${nameOf(from)} and ${nameOf(id)}. Choose two places connected by land.`, error: true });
    }
    const fromId = roadEnd(from)!, toId = roadEnd(id)!;
    const saved = await editFeature({ action: "road", fromId, toId }, `Road added from ${nameOf(from)} to ${nameOf(id)}.`);
    if (saved && saved.id) {
      remember(roadAddEntry({ id: saved.id, type: "road", fromId, toId }));
      selectRoad(saved.id);
    }
  }

  async function addLocation(event: FormEvent) {
    event.preventDefault();
    const name = form.name.trim();
    if (!editor || locked || !name || !form.type) return;
    // Locked so that a second press does not add it twice before the form is cleared.
    const saved = await exclusive(() => record({ type: "add", kind: "location", values: { name, type: form.type, ...(form.parentId || cityId ? { parentId: form.parentId || cityId } : {}) } },
      `Added ${name}. Drag it onto the map.`));
    if (saved) {
      setForm({ name: "", type: "", parentId: "" });
      if (saved.id) selectPlace(saved.id);
    }
  }

  async function saveSize(event: FormEvent) {
    event.preventDefault();
    const settings: { widthKm?: number; heightKm?: number } = {};
    if (width !== undefined) settings.widthKm = Number(width);
    if (height !== undefined) settings.heightKm = Number(height);
    const sizes = Object.values(settings);
    if (!editor || hold || !sizes.length || !sizes.every((km) => Number.isFinite(km) && km > 0 && km <= 100000)) return;
    if (await exclusive(() => send("/map-places", { settings }, "Map size saved."))) {
      // A size that was never stored goes back to not being stored.
      remember(settingsEntry("map size", { widthKm: widthKm === defaultWidthKm ? null : widthKm, heightKm: heightKm ?? null }, settings));
      setWidth(undefined);
      setHeight(undefined);
    }
  }
  async function newNoise() {
    if (!editor || hold || !window.confirm("Make new terrain noise? The coastlines and land shapes change. You can undo it.")) return;
    const settings = { seed: Math.floor(Math.random() * 1_000_000) + 1 };
    if (await exclusive(() => send("/map-places", { settings }, "New terrain noise saved."))) remember(settingsEntry("new terrain noise", { seed: seed === defaultSeed ? null : seed }, settings));
  }
  const heightNow = heightKm ?? Math.round(widthKm * defaultHeightRatio * 100) / 100;
  const sizeValid = [width, height].every((km) => km === undefined || (Number(km) > 0 && Number(km) <= 100000)) && (width !== undefined || height !== undefined);

  function chooseCharacter(id: string) {
    setSelectedIds(new Set());
    selectPlace(undefined);
    selectRoad(undefined);
    selectCharacter(id);
  }
  function choosePlace(id: string) {
    setSelectedIds(new Set());
    selectCharacter(undefined);
    selectRoad(undefined);
    selectPlace(id);
  }
  function chooseRoad(id: string) {
    setSelectedIds(new Set());
    selectCharacter(undefined);
    selectPlace(undefined);
    selectRoad(id);
  }
  function chooseTool(next: Tool) {
    if (next === "road") {
      setSelectionMode(false);
      if (!roadMode) toggleRoadMode(true);
      return;
    }
    if (roadMode) toggleRoadMode(false);
    setSelectionMode(next === "box");
  }
  function chooseTab(next: PanelTab) {
    setTab(next);
    if (next !== "selected") localStorage.setItem("atlas-map-tab", next);
  }
  function togglePanel(open: boolean) {
    setPanelOpen(open);
    localStorage.setItem("atlas-map-panel", open ? "open" : "closed");
  }
  /** Search lives in the Places tab, which is brought up first. */
  function focusSearch() {
    if (tab === "places" && panelOpen) {
      search.current?.focus({ preventScroll: true });
      search.current?.select();
      return;
    }
    wantSearch.current = true;
    chooseTab("places");
    setPanelOpen(true);
  }
  useEffect(() => {
    if (!wantSearch.current || tab !== "places" || !panelOpen) return;
    wantSearch.current = false;
    search.current?.focus({ preventScroll: true });
    search.current?.select();
  }, [tab, panelOpen]);
  // The panel is remembered on this computer; a narrow screen starts with its sheet down.
  useEffect(() => {
    const stored = localStorage.getItem("atlas-map-tab"), open = localStorage.getItem("atlas-map-panel");
    if (stored === "places" || stored === "map") setTab(stored);
    setPanelOpen(open ? open === "open" : !matchMedia("(max-width: 899px)").matches);
    const timer = setTimeout(() => setSlides(true), 100);
    return () => clearTimeout(timer);
  }, []);
  // Selecting something shows it; clearing the selection goes back to the list it was picked from.
  const picked = [placeId, roadId, characterId, ...selectedIds].filter(Boolean).join("|");
  useEffect(() => {
    if (picked) {
      if (tab !== "selected") cameFrom.current = tab === "places" ? "places" : undefined;
      setTab("selected");
    } else {
      if (tab === "selected" && cameFrom.current === "places") setTab("places");
      cameFrom.current = undefined;
    }
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps -- only a change of selection moves the tab
  /** Picking from the list selects the place, and while the list is filtered it also centres the view on it. */
  function pickFromList(place: MapListPlace) {
    choosePlace(place.id);
    const found = filtering ? position(place) : undefined, at = found && onSheet(found.x, found.y);
    if (at) setFocus({ ...at, at: Date.now() });
  }

  // The keys of the map work wherever the focus is, except in a text field; Esc cancels what waits for a click, leaves road mode, then clears the search.
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null, typing = inTextField(target);
      if (event.key === "Delete") {
        const ids = selectionForDelete(event, typing, Boolean(editor) && !roadMode, selectedIds, selectedSpot?.id, road?.roadId);
        if (!ids) return;
        event.preventDefault();
        void removeSelected(ids);
        return;
      }
      if (event.key === "Escape") {
        if (placing) setPlacing(undefined);
        else if (selectedIds.size) { setSelectedIds(new Set()); setSelectionMode(false); }
        else if (roadMode) { setRoadMode(false); setRoadFrom(undefined); edit.setNotice(undefined); }
        else if (query || chips.length) { setQuery(""); setChips([]); }
        else return;
        if (target === search.current) search.current?.blur();
        return;
      }
      // The panel and the sliders keep the arrow keys to scroll and to slide.
      const shortcut = shortcutFor(event, typing, Boolean(target?.closest(".map-panel, input, select")));
      if (!shortcut || (event.repeat && !/^(zoom|pan)/.test(shortcut))) return;
      const view = canvasApi.current, editing = Boolean(editor);
      if (shortcut === "open") {
        if (openHref && !target?.closest("button, a")) router.push(openHref);
      } else if (shortcut === "back") {
        if (!cityId || target?.closest("button, a")) return;
        router.push(worldHref);
      } else if (shortcut === "undo" || shortcut === "redo") {
        if (!editing) return;
        void step(shortcut);
      } else if (shortcut === "select" || shortcut === "box" || shortcut === "road") {
        if (!editing || (shortcut === "road" && city)) return;
        chooseTool(shortcut);
      } else if (shortcut === "search") focusSearch();
      else if (shortcut === "help") setHelpOpen((open) => !open);
      else if (!view) return;
      else if (shortcut === "zoom-in") view.zoomBy(1.5);
      else if (shortcut === "zoom-out") view.zoomBy(1 / 1.5);
      else if (shortcut === "reset") view.reset();
      else if (shortcut === "pan-left") view.pan(40, 0);
      else if (shortcut === "pan-right") view.pan(-40, 0);
      else if (shortcut === "pan-up") view.pan(0, 40);
      else view.pan(0, -40);
      event.preventDefault();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  // What an undo, a redo or another tab took off the map cannot stay selected.
  useEffect(() => {
    if (placeId && !byId.has(placeId) && !featureById.has(placeId)) selectPlace(undefined);
    // A road just added is not in the map until its build lands.
    if (roadId && !stale && !world.roads.some((entry) => roadKey(entry) === roadId)) selectRoad(undefined);
  }, [placeId, roadId, byId, featureById, world, stale]);
  /** A click on a Place button or a tile of the tray: the next click on the map puts it there. A second click cancels. */
  function armPlacing(source: Carried) {
    if (!editor) return;
    if (JSON.stringify(placing) === JSON.stringify(source)) return setPlacing(undefined);
    if (roadMode) toggleRoadMode(false);
    setSelectionMode(false);
    setPlacing(source);
    edit.setNotice(undefined);
  }

  // Terrain, territories and settlements can carry extra blobs: on the world map, or in the city's own view for that city. A district has them in the view of the city it belongs to.
  const ownerType = selectedPlace?.type ?? selectedFeature?.type, owner = selectedFeature ?? selectedPlace;
  const inDistrict = Boolean(city && owner && !selectedFeature && ownerType === "district"), zoom = city?.zoom ?? 1;
  /** Metres of radius per percent of the map's width. */
  const metresPerReach = widthKm * 10;
  const blobbable = Boolean(editor && owner && ownerType && owner.x !== undefined && (inDistrict || ((ownerType in defaultReach || settlementTypes.includes(ownerType) || territoryTypes.includes(ownerType)) && (!city || owner.id === cityId))));
  const blobs = blobbable ? owner?.blobs ?? [] : [];
  const blobNow = (index: number) => blobDraft && blobDraft.id === owner?.id && blobDraft.index === index ? blobDraft.value : blobs[index].reach;
  // A settlement's blobs, and a district's in its city, are sized against the settlement's own radius.
  const guideOf = (place?: { type?: string; population?: number | null; density?: number | null }) => place && isSizedSettlement(place.type) ? Math.sqrt(settlementSize(place.type, place).areaKm2 / Math.PI) / widthKm * 100 : undefined;
  const guideReach = inDistrict ? guideOf(cityPlace) : guideOf(owner);
  const blobSpots = blobs.map((blob, index) => {
    const [x, y] = city ? toCity(city, blob.x, blob.y) : [blob.x, blob.y];
    return { x, y, r: blobNow(index) * 10 * (city?.zoom ?? 1) };
  });
  const blobProps: BlobProps | undefined = blobbable && owner && ownerType ? {
    sizes: blobs.map((_, index) => blobNow(index)), disabled: false, max: 16, guide: guideReach, settlement: isSizedSettlement(ownerType) && !inDistrict,
    onAdd: addBlob, onDraft: (index, value) => setBlobDraft({ id: owner.id, index, value }),
    onSave: () => blobDraft && sizeBlob(blobDraft.index, blobDraft.value), onRemove: removeBlob,
  } : undefined;

  // On the world map, the city the selection lies in (or is) has a button in the top bar; it opens with the selection kept.
  const cityOfSelection = !city && selectedPlace ? cityOf(byId, selectedPlace.id, (place) => Boolean(place.type && openable.includes(place.type) && position(place))) : undefined;
  const openHref = cityOfSelection && selectedPlace ? cityHref(cityOfSelection.id, selectedPlace.id) : undefined;
  const canvas = <MapCanvas world={world} city={city ?? undefined} cityName={city && cityPlace ? cityPlace.name : undefined} widthKm={widthKm} title={bookTitle} caption={frame ? `Chapter ${frame.number} · ${frame.title}` : undefined} chapterNumber={frame?.number}
    reader={reader} readerOn={readerOn} onReader={storyPlaced ? chooseReader : undefined} journey={journey} spots={spots} standing={standing} selectedCharacter={selectedCharacter?.id} openCluster={openCluster} onOpenCluster={setOpenCluster}
    onReset={() => setCityFit(undefined)}
    selected={selectedSpot && { ...selectedSpot, reach: selectedPlace?.reach ?? selectedFeature?.reach }} selectedRoad={roadId}
    reachDraft={reachDraft && reachDraft.id === placeId ? (inDistrict ? reachDraft.value / metresPerReach : reachDraft.value) : undefined} zone={city ? holderZone : zone?.d} onCarry={(id) => setCarrying(id && byId.has(id) ? id : undefined)}
    editable={Boolean(editor)} roadMode={roadMode} roadFrom={roadFrom} focus={focus}
    selectedIds={selectedIds} selectionMode={selectionMode}
    onToggleSelection={toggleSelection} onSelectionBox={selectBox}
    onSelectCharacter={chooseCharacter} onSelectPlace={choosePlace} onSelectRoad={chooseRoad} onPickRoadEnd={pickRoadEnd}
    blobs={blobSpots} onMoveBlob={moveBlob}
    onOpenPlace={openCity} onDropPlace={dropPlace} api={canvasApi} placing={Boolean(placing)} onPlaceAt={(point) => placing && dropCarried(placing, point)} />;

  const details = selectedPlace && model.placeDetails[selectedPlace.id];
  const parent = selectedPlace?.parentId ? byId.get(selectedPlace.parentId) : undefined;
  const chapters = details && (frame ? details.chapters.filter(({ number }) => number <= frame.number) : details.chapters);
  const description = details && placeDescription(details, frame?.number);
  const terrain = (selectedPlace?.type ?? selectedFeature?.type) && (selectedPlace?.type ?? selectedFeature?.type)! in defaultReach;
  const territory = selectedPlace && world.territories.find(({ id }) => id === selectedPlace.id);
  const log = city ? city.log : world.log;
  const reachOwner = selectedPlace ?? selectedFeature, reachType = selectedPlace?.type ?? selectedFeature?.type;
  // In a city's view a castle, temple, market, harbour, park or gate has a size, not a reach on the world map.
  const landmark = Boolean(city && isLandmarkType(reachType));
  // A district in its city's view has a size in metres of radius, so the number does not move with the view's zoom; 0 is auto (a share of the city). It is stored as a reach, in percent of the map's width: 1 % is 10 m per km of the map's width.
  const districtSized = Boolean(city && reachType === "district" && !selectedFeature);
  const cityRadiusM = city ? Math.sqrt(Math.abs(polygonArea(city.wall)) / Math.PI) * widthKm / city.zoom : 0;
  const sizeMax = Math.max(DISTRICT_MIN_M * 2, Math.round(cityRadiusM * DISTRICT_MAX_SHARE / 10) * 10);
  const reachNow = reachOwner && (reachDraft?.id === reachOwner.id ? reachDraft.value : districtSized ? sizeMetres(reachOwner.reach, widthKm) : reachOwner.reach ?? (landmark ? landmarkSize[reachType as LandmarkType] : defaultReach[reachType as keyof typeof defaultReach]));
  const reachProps: ReachProps | undefined = editor && (terrain || landmark || districtSized) && reachOwner && reachNow !== undefined && reachOwner.x !== undefined ? {
    value: reachNow, ...(landmark ? { label: "Size", min: sizeRange.min, max: sizeRange.max } : districtSized ? { label: "Size", min: 0, max: sizeMax, step: 10, unit: "m", auto: "auto (a share of the city)" } : {}), disabled: false, onDraft: (value) => setReachDraft({ id: reachOwner.id, value: districtSized && value > 0 && value < DISTRICT_MIN_M ? (reachNow >= DISTRICT_MIN_M ? 0 : DISTRICT_MIN_M) : value }),
    onSave: () => reachDraft && void saveReach(reachDraft.id, districtSized ? (reachDraft.value > 0 ? reachOfMetres(reachDraft.value, widthKm) : null) : reachDraft.value),
    onDefault: reachOwner.reach !== undefined ? () => void saveReach(reachOwner.id, null) : undefined,
  } : undefined;
  const settlementControls = owner && isSizedSettlement(owner.type) && <SettlementControls
    key={`${owner.id}:${owner.type}:${owner.population}:${owner.density}`} type={owner.type} values={owner} stats={world.settlements[owner.id]}
    unnamed={featureById.has(owner.id)}
    disabled={false} onSave={editor ? (settings) => saveSettlement(owner.id, settings) : undefined} />;
  const roadProps: RoadProps | undefined = owner ? {
    disabled: !editor,
    autoRoads: isRoadEndpoint(owner.type) ? { checked: owner.autoRoads !== false, onChange: (on) => void saveAutomaticRoads(owner.id, on) } : undefined,
    wall: owner.type === "district" && !featureById.has(owner.id) ? { checked: owner.walled === true, onChange: (on) => void saveDistrictWall(owner.id, on) } : undefined,
    wallShape: owner.type === "district" && !featureById.has(owner.id) ? { value: owner.wallShape, onChange: (value) => void saveWallShape(owner.id, value) } : undefined,
    character: owner.type === "district" && !featureById.has(owner.id) ? { quarter: owner.quarter, ruined: owner.ruined, inherited: inheritedCharacter(owner), onChange: (change) => void saveCharacter(owner.id, change) } : undefined,
    tint: owner.type === "district" && !featureById.has(owner.id) ? { value: owner.tint, onChange: (value) => void saveTint(owner.id, value) } : undefined,
    onWall: selectedPlace && selectedPlace === owner && selectedPlace.parentId && selectedPlace.type !== "district" && selectedPlace.type !== "room" && (isInner(selectedPlace.type!) || selectedPlace.type === "castle")
      ? { checked: selectedPlace.onWall === true, onChange: (on) => void saveOnWall(selectedPlace.id, on) } : undefined,
    crossroads: owner.type === "crossroads",
  } : undefined;

  const selectedCard = (
    <>
    {selectedFeature ? (
      <DetailCard selectionKey={selectedFeature.id} label="Selected unnamed feature" title={featureName(selectedFeature.type)}
        basics={<>
          <p className="muted">Not part of the story: it shapes the map, has no label and is not in the Locations list.</p>
          {editor?.records && <div className="map-edit-buttons"><button type="button" className="map-control" disabled={hold} onClick={() => setPromoting({ id: selectedFeature.id, name: "" })}>Make it a location</button></div>}
          {editor?.records && promoting?.id === selectedFeature.id && (
            <form className="map-form" onSubmit={makeLocation}>
              <label>Name of the new location
                <input value={promoting.name} required autoFocus disabled={hold} onChange={(event) => setPromoting({ id: promoting.id, name: event.currentTarget.value })} />
              </label>
              <div className="map-edit-buttons">
                <button type="submit" disabled={hold || !promoting.name.trim()}>Create location</button>
                <button type="button" className="map-control" onClick={() => setPromoting(undefined)}>Cancel</button>
              </div>
            </form>
          )}
        </>}
        reach={reachProps} blobs={blobProps} settlement={settlementControls || undefined} roads={roadProps}
        actions={editor && <div className="map-edit-buttons"><button type="button" className="map-control" onClick={() => void removeFeature(selectedFeature.id)}>Remove</button></div>} />
    ) : road ? (
      <section className="panel map-place-card" id="map-place-card" aria-label="Selected road">
        <header>
          <h3>Road</h3>
          <p className="muted">{nameOf(road.fromId)} to {nameOf(road.toId)} · {Math.round(road.km)} km</p>
          <p className="muted">{roadClassNames[road.class]} · {drawnRoad?.type === "road" && drawnRoad.roadClass ? "set by you" : "automatic (from traffic)"}</p>
        </header>
        {editor && (
          <div className="map-road-control" role="group" aria-label="Road size">
            <div className="map-segments">
              {([null, "king", "road", "track", "path"] as const).map((value) => (
                <button key={value ?? "auto"} type="button" className="map-control" disabled={hold} aria-pressed={(drawnRoad?.type === "road" ? drawnRoad.roadClass ?? null : null) === value}
                  onClick={() => void saveRoadClass(value)}>{value ? roadClassNames[value] : "Auto"}</button>
              ))}
            </div>
            <p className="muted">Auto sizes the road by the traffic between the places it joins.</p>
          </div>
        )}
        {editor && road.roadId && <div className="map-edit-buttons"><button type="button" className="map-control" onClick={() => void removeRoad(road.roadId!)}>Remove</button></div>}
      </section>
    ) : selectedPlace ? (
      <DetailCard selectionKey={selectedPlace.id} label="Selected location" title={<Link href={selectedPlace.href}>{selectedPlace.name}</Link>}
        basics={<>
          <p className="muted">
            {selectedPlace.type ? placeTypeLabels[selectedPlace.type] : "Needs a type"}
            {parent && <> · Inside <Link href={parent.href}>{parent.name}</Link></>}
            {selectedPlace.type && <> · {statusText[status(selectedPlace)]}</>}
          </p>
          {description && <p className="place-description">{description}</p>}
          {selectedPlace.type && territoryTypes.includes(selectedPlace.type) && !city && (
            <p className="muted">{territory
              ? `${Math.round(territory.area * (widthKm / 1000) ** 2).toLocaleString("en-US")} km² · ${territory.members} ${territory.members === 1 ? "settlement" : "settlements"}`
              : "No land yet. Place a city, town, village, port or castle inside it."}</p>
          )}
        </>}
        reach={reachProps} blobs={blobProps} settlement={settlementControls || undefined} roads={roadProps}
        conditions={selectedPlace.conditions && selectedPlace.conditions.length > 0 ? (
          <ul className="map-conditions" role="list" aria-label="Conditions from the text">
            {selectedPlace.conditions.map((condition, index) => {
              const check = world.conditionChecks.find((entry) => entry.placeId === selectedPlace.id && entry.index === index);
              return (
                <li key={index} data-ok={check?.ok ?? undefined}>
                  <span aria-label={check?.ok ? "Met" : check?.ok === false ? "Not met" : "Not measured"}>{check?.ok ? "✓" : check?.ok === false ? "⚠" : "–"}</span>
                  <span>{describeCondition(condition, nameOf(condition.to))}</span>
                  {check?.ok !== true && check && <small className="muted">{check.text}</small>}
                </li>
              );
            })}
          </ul>
        ) : undefined}
        appearances={chapters && chapters.length > 0 ? <PlaceAppearances chapters={chapters} /> : undefined}
        actions={<>
          {editor && status(selectedPlace) === "auto" && (
            <div className="map-edit-buttons"><button type="button" className="map-control" onClick={() => void pinPlace(selectedPlace.id)}>Pin here</button></div>
          )}
          {editor && selectedPlace.x !== undefined && selectedPlace.id !== cityId && (
            <div className="map-edit-buttons"><button type="button" className="map-control" onClick={() => void removeFromMap(selectedPlace.id)}>Remove from map</button></div>
          )}
        </>} />
    ) : (
      <section className="panel map-character-card" id="map-character-card" aria-label="Selected character" aria-live="polite">
        {selectedCharacter ? <CharacterDetail character={selectedCharacter} placeName={selectedCharacter.placeName} />
          : <p className="muted">Select a place or character on the map to see details.</p>}
      </section>
    )}
    </>
  );
  const clusterList = (
    <>
    {clusterMembers.length > 1 && (
      <section className="panel map-character-list" aria-label="Characters at this place">
        <h3>At {clusterMembers[0].spotName || "this place"}</h3>
        <ul role="list">
          {clusterMembers.map(({ character }) => (
            <li key={character.id}>
              <button type="button" className="map-list-button" onClick={() => chooseCharacter(character.id)} aria-pressed={selectedCharacter?.id === character.id}>
                <span><i className="dot" style={{ background: character.look.color }} aria-hidden="true" />{character.name}</span>
                <small>{statusLabel(character)}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
    )}
    </>
  );
  const multiCard = (
    <>
    {editor && selectedIds.size > 0 && (
      <section className="panel map-place-card" aria-label="Selected map items">
        <h3>{selectedIds.size} selected</h3>
        <p className="muted">{[...selectedIds].map((id) => byId.get(id)?.name ?? (featureById.get(id) ? featureName(featureById.get(id)!.type) : nameOf(id))).join(", ")}</p>
        <div className="map-edit-buttons">
          <button type="button" className="map-control" onClick={() => void removeSelected()}>Remove from map</button>
          <button type="button" className="map-control" onClick={() => void pinSuggested(selectedIds)}>Pin</button>
          <button type="button" className="map-control" onClick={() => setSelectedIds(new Set())}>Clear</button>
        </div>
        <p className="muted">Drag one selected marker to move the selection together.</p>
      </section>
    )}
    </>
  );
  const characters = (
    <>
    {frame && (
      <section className="panel map-character-list" aria-label="Characters in view">
        {onMap.size > 0 && <>
          <h3>On the map</h3>
          <ul role="list">
            {standing.map(({ character }) => (
              <li key={character.id}>
                <button type="button" className="map-list-button" onClick={() => chooseCharacter(character.id)} aria-pressed={selectedCharacter?.id === character.id}>
                  <span><i className="dot" style={{ background: character.look.color }} aria-hidden="true" />{character.name}</span>
                  <small>{character.status === "last-known" && "Last known · "}{character.placeName}</small>
                </button>
              </li>
            ))}
          </ul>
        </>}
        {visible.length > onMap.size && <>
          <h3>{city ? "Not in this city" : "Not on the map"}</h3>
          <ul role="list">
            {visible.filter(({ id }) => !onMap.has(id)).map((character) => (
              <li key={character.id}>
                <button type="button" className="map-list-button" onClick={() => chooseCharacter(character.id)} aria-pressed={selectedCharacter?.id === character.id}>
                  <span><i className="dot" style={{ background: character.look.color }} aria-hidden="true" />{character.name}</span>
                  <small>{character.placeName ?? "Location unknown"}</small>
                </button>
              </li>
            ))}
          </ul>
        </>}
        {visible.length === 0 && <p className="muted">No characters in view for this chapter.</p>}
        {frame.characters.length > 0 && (
          <details className="map-filter">
            <summary>Filter characters</summary>
            {frame.characters.map(({ id, name }) => (
              <label key={id}><input type="checkbox" checked={!filtered.includes(id)}
                onChange={(event) => {
                  const show = event.currentTarget.checked;
                  setFiltered((previous) => show ? previous.filter((item) => item !== id) : [...previous, id]);
                }} /> {name}</label>
            ))}
          </details>
        )}
      </section>
    )}
    </>
  );

  const carryHint = holding && zone && !city
    ? `${byId.get(holding)?.name}: the shaded ground meets what the text says about it.${zone.cells === 0 ? " No ground meets all of it." : ""} You can still drop it elsewhere.` : undefined;
  const placingHint = placing ? `Click the map to place ${placing.label} · Esc to cancel${zone && !city ? ". The shaded ground meets what the text says about it." : ""}` : undefined;
  const hint = placingHint ?? carryHint ?? (edit.notice && !edit.notice.error ? edit.notice.text : undefined);

  return (
    <div className="map-view">
      <MapDefs />
      {listDrag.carry && <div className="map-drag-chip" style={{ left: listDrag.carry.x, top: listDrag.carry.y }} aria-hidden="true">{listDrag.carry.source.label}</div>}
      <TopBar frames={model.frames} index={index} onChapter={setChapter} city={city && cityPlace ? cityPlace.name : undefined} worldHref={worldHref} openCity={cityOfSelection && openHref ? { name: cityOfSelection.name, href: openHref } : undefined}
        panelOpen={panelOpen} onPanel={() => togglePanel(!panelOpen)} editing={Boolean(editor)}
        undo={nextUndo?.label} redo={nextRedo?.label} onUndo={() => void step("undo")} onRedo={() => void step("redo")} helpOpen={helpOpen} onHelp={setHelpOpen}>
        <SavePill busy={edit.saving} notice={edit.notice} onReload={edit.reload} />
      </TopBar>
      <div className="map-body" data-panel={panelOpen ? "open" : "closed"}>
        <div className="map-stage">
          {canvas}
          {editor && <ToolRail tool={roadMode ? "road" : selectionMode ? "box" : "select"} onTool={chooseTool} road={!city} />}
          <HintChip text={hint} temporary={!placingHint && !carryHint && edit.notice?.saved} />
        </div>
        <Panel tab={tab} onTab={chooseTab} open={panelOpen} onOpen={togglePanel} slides={slides} selected={Boolean(picked)}>{{
          places: <PlacesTab inCity={Boolean(city)} cityName={cityPlace?.name} depthBase={cityPlace?.depth ?? 0} editing={Boolean(editor)} records={Boolean(editor?.records)} busy={locked}
            suggested={Object.keys(city?.autoPlaced ?? world.autoPlaced).length} onPinAll={() => void pinSuggested()}
            search={search} query={query} onQuery={setQuery} chips={chips} onChips={setChips} filtering={filtering} shown={shown} listed={listed} matched={matched}
            onSearchEnter={() => {
              const first = listed.find((place) => matched.has(place.id) && position(place)) ?? listed.find((place) => matched.has(place.id));
              if (first) pickFromList(first);
            }}
            selectedId={placeId} status={status} statusText={statusText}
            locked={(place) => Boolean(city && place.type && !joiners.includes(place.type))}
            onPick={pickFromList} onGrab={listDrag.start} armed={placing} onArm={armPlacing}
            onType={(place, type) => void record({ type: "set", key: `place:${place.id}`, values: { type } }, `${place.name} is now ${placeTypeLabels[type].toLowerCase()}.`)}
            form={form} onForm={setForm} onAdd={addLocation} formTypes={city ? joiners : undefined} formParent={cityId}
            trayTypes={!city} featureName={featureName} />,
          selected: <SelectedTab card={selectedCard} cluster={clusterList} multi={multiCard} />,
          map: <MapTab characters={characters} log={log}
            settings={editor && !city ? { width: width ?? String(widthKm), height: height ?? String(heightNow), busy: hold, valid: sizeValid, onWidth: setWidth, onHeight: setHeight, onSubmit: saveSize,
              onNoise: () => void newNoise() } : undefined} />,
        }}</Panel>
      </div>
    </div>
  );
}
