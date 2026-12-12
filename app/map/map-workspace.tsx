"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { allowedArea, allowedZone, conditionGaps, buildCity, buildWorld, canRouteRoad, clampInto, defaultReach, joinTarget, mapInput, settlementTypes, toCity, toWorld } from "../../lib/map-gen";
import { isSizedSettlement, settlementSize, type SettlementSettings, type SettlementValues } from "../../lib/schema/settlement";
import type { EditAction } from "../../lib/schema/edit-actions";
import type { MapBlob, MapFeature } from "../../lib/schema/map";
import { describeCondition } from "../../lib/schema/conditions";
import { mappedPlaceId } from "../../lib/schema/place-names";
import { isRoadEndpoint, placeTypeGroups, placeTypeLabels, type FeatureType, type PlaceType } from "../../lib/schema/place-types";
import type { CharacterPosition, MapEditor, MapListPlace, MapModel } from "../map-data";
import { PlaceAppearances, placeDescription } from "../place-details";
import { useManuscriptEdit } from "../use-manuscript-edit";
import { clusterKey } from "./character-clusters";
import { MapCanvas, startFeatureDrag, startPlaceDrag, statusLabel, type Point, type Spot, type Standing } from "./map-canvas";
import { MapDefs } from "./map-defs";
import { selectionForDelete } from "./map-keyboard";
import { SettlementControls } from "./settlement-controls";
import { Panel, type PanelTab } from "./panel/panel";
import { MapTab } from "./panel/map-tab";
import { PlacesTab, kindChips, statusChips } from "./panel/places-tab";
import { SelectedTab } from "./panel/selected-tab";
import { HintChip, SavePill } from "./status";
import { ToolRail, type Tool } from "./tool-rail";
import { TopBar } from "./top-bar";

export const defaultSeed = 1;
export const defaultWidthKm = 400;
/** A map is this much as tall as it is wide, until it is given a height. */
export const defaultHeightRatio = 0.7;
const noFeatures: MapFeature[] = [];
const featureName = (type: FeatureType) => `Unnamed ${placeTypeLabels[type].toLowerCase()}`;
const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
/** The types that live inside a settlement: dropping one near a city or town makes it part of it, if it has no parent yet, and only these can be dropped in a city view. */
const joiners: PlaceType[] = ["district", "inn", "temple", "building", "room"];
const openable: PlaceType[] = ["city", "town", "port"];
const territoryTypes: PlaceType[] = ["realm", "region"];

/** The map page's address: the world, or a city's own map. */
export function mapHref(query: { chapter?: string; city?: string; place?: string }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  return `/map${params.size ? `?${params}` : ""}`;
}

type Override = SettlementValues & { x?: number; y?: number; reach?: number; blobs?: MapBlob[]; hidden?: boolean; autoRoads?: boolean; walled?: boolean };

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

export function MapWorkspace({ model, places, seed = defaultSeed, widthKm = defaultWidthKm, heightKm, features = noFeatures, editor, initialChapter, highlightedPlace, cityId }: {
  model: MapModel;
  places: MapListPlace[];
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
  /** What the author just changed, shown until the saved project arrives. It belongs to one list of places. */
  const [pending, setPending] = useState<{ base: MapListPlace[]; at: Record<string, Override> }>();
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
  const [pendingFeatures, setPendingFeatures] = useState<{ base: MapFeature[]; next: MapFeature[] }>();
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

  const list = useMemo(() => {
    const at = pending?.base === places ? pending.at : undefined;
    return at ? places.map((place) => place.id in at ? { ...place, ...at[place.id] } : place) : places;
  }, [places, pending]);
  const byId = useMemo(() => new Map(list.map((place) => [place.id, place])), [list]);
  const featureList = pendingFeatures?.base === features ? pendingFeatures.next : features;
  const featureById = useMemo(() => new Map(featureList.flatMap((feature) => feature.type === "road" ? [] : [[feature.id, feature] as const])), [featureList]);
  // The engine caches on the identity of its input, so a change must make a new object.
  const input = useMemo(() => mapInput(list, featureList, seed, widthKm, heightKm), [list, seed, widthKm, heightKm, featureList]);
  const world = useMemo(() => buildWorld(input), [input]);
  // While a place with conditions is dragged, the ground that meets them is shaded.
  const zone = useMemo(() => carrying ? allowedZone(input, carrying) : null, [input, carrying]);
  // A place that is not a placed city, town or port has no map of its own, and the world shows instead.
  const city = useMemo(() => cityId ? buildCity(input, cityId, cityFit?.id === cityId ? cityFit.zoom : undefined) : null, [input, cityId, cityFit]);
  useEffect(() => {
    if (city && cityId && cityFit?.id !== cityId) setCityFit({ id: cityId, zoom: city.zoom });
  }, [city, cityId, cityFit]);
  const cityPlace = city ? byId.get(cityId!) : undefined;
  /** What the side list shows: everything, or in a city view the city and what lies inside it. */
  const shown = useMemo(() => {
    if (!city) return list;
    return list.filter((place) => {
      for (let at: MapListPlace | undefined = place, guard = 0; at && guard < 50; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) if (at.id === cityId) return true;
      return false;
    });
  }, [city, list, byId, cityId]);

  const index = Math.max(0, model.frames.findIndex(({ id }) => id === chapterId));
  const frame = model.frames[index];
  const selectedPlace = placeId ? byId.get(placeId) : undefined;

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
  const clusterMembers = openCluster ? standing.filter(({ x, y }) => clusterKey(x, y) === openCluster).sort((a, b) => Number(a.character.status === "last-known") - Number(b.character.status === "last-known") || a.character.name.localeCompare(b.character.name)) : [];
  // A cluster is opened for one chapter and one map.
  useEffect(() => setOpenCluster(undefined), [chapterId, cityId]);
  /* eslint-disable react-hooks/exhaustive-deps -- position and onSheet only read these */
  const spots = useMemo<Spot[]>(() => {
    const out: Spot[] = shown.flatMap((place) => {
      const found = place.type && position(place), at = found && onSheet(found.x, found.y);
      return at && place.type ? [{ id: place.id, name: place.name, type: place.type, ...at,
        ...(place.id === cityId ? { fixed: true } : {}),
        ...(place.x === undefined && (world.autoPlaced[place.id] || city?.autoPlaced[place.id]) ? { auto: true } : {}) }] : [];
    });
    // Unnamed features belong to the world, not to a city's sheet.
    if (!city) for (const feature of featureById.values()) out.push({ id: feature.id, name: featureName(feature.type), type: feature.type, x: feature.x, y: feature.y, unnamed: true });
    return out;
  }, [shown, city, world, cityId, featureById]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const selectedSpot = spots.find(({ id }) => id === placeId);
  const selectedFeature = placeId ? featureById.get(placeId) : undefined;
  const nameOf = (id: string) => byId.get(id)?.name ?? (featureById.get(id) ? featureName(featureById.get(id)!.type) : "a place");
  const road = roadId ? world.roads.find((entry) => entry.roadId === roadId) : undefined;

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

  const send = (url: string, body: object, message: string) => edit.save(url, {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ manuscript: editor!.manuscript, revision: editor!.revision, ...body }),
  }, message);
  const record = (action: EditAction, message: string) => send("/edit", { action }, message);

  /** Saves a change to the features, showing `next` until the saved project arrives. */
  async function editFeature(change: object, message: string, next?: MapFeature[]): Promise<false | { saved: true; id?: string }> {
    if (!editor || edit.busy) return false;
    if (next) setPendingFeatures({ base: features, next });
    const saved = await send("/map-places", { feature: change }, message);
    if (!saved) setPendingFeatures(undefined);
    return saved;
  }

  async function addFeature(type: FeatureType, point: Point) {
    const saved = await editFeature({ action: "add", type, ...point }, `Added ${featureName(type).toLowerCase()}.`);
    if (saved && saved.id) choosePlace(saved.id);
  }

  async function dropPlace(id: string, point: Point) {
    // A drag from the list may end on a list that is no longer shown, so it cannot be left to say so.
    setCarrying(undefined);
    if (selectedIds.has(id) && selectedIds.size > 1) {
      if (!editor || edit.busy) return;
      let target = point;
      if (city) [target.x, target.y] = toWorld(city, point.x, point.y);
      const originFeature = featureById.get(id);
      const originPlace = byId.get(id);
      const origin = originFeature ? { x: originFeature.x, y: originFeature.y } : originPlace ? position(originPlace) : undefined;
      if (!origin) return;
      const dx = target.x - origin.x, dy = target.y - origin.y;
      const batch: object[] = [];
      for (const selectedId of selectedIds) {
        const place = byId.get(selectedId);
        if (place) {
          const at = position(place);
          if (at) batch.push({ placeId: selectedId, x: Math.max(0, Math.min(100, at.x + dx)), y: Math.max(0, Math.min(100, at.y + dy)), parentId: place.parentId });
        }
        const feature = featureById.get(selectedId);
        if (feature) batch.push({ feature: { action: "move", id: selectedId, x: Math.max(0, Math.min(100, feature.x + dx)), y: Math.max(0, Math.min(100, feature.y + dy)) } });
      }
      if (batch.length) await send("/map-places", { batch }, `Moved ${batch.length} selected item${batch.length === 1 ? "" : "s"} together.`);
      return;
    }
    const feature = featureById.get(id);
    if (feature) {
      if (!city) await editFeature({ action: "move", id, ...point }, "Feature moved.", featureList.map((entry) => entry.id === id ? { ...feature, ...point } : entry));
      return;
    }
    const place = byId.get(id);
    if (!editor || edit.busy || !place?.type || (city && !joiners.includes(place.type))) return;
    let { x, y } = point;
    // On a city's sheet the drop is in the city's coordinates; places keep world percentages.
    if (city) [x, y] = toWorld(city, x, y).map((value) => +Math.max(0, Math.min(100, value)).toFixed(8));
    let message = "Location saved.";
    let parentId: string | undefined;
    const parent = place.parentId ? byId.get(place.parentId) : undefined;
    // A place without a parent dropped in a city view becomes part of that city, when the project can hold parents.
    const adopt = !parent && city && editor.records ? cityId : undefined;
    if (parent || adopt) {
      const area = allowedArea(adopt ? { ...input, places: input.places.map((other) => other.id === id ? { ...other, parentId: adopt } : other) } : input, id);
      if (area?.kind === "polygon" && !area.points.length) {
        edit.setNotice({ text: "There is no dry settlement footprint to place this inside. Add land or move the settlement first.", error: true });
        return;
      }
      const kept = area && clampInto(area, x, y, world.height);
      if (kept?.moved) {
        ({ x, y } = kept);
        message = `Kept inside ${(parent ?? cityPlace)?.name}`;
      } else if (adopt) message = `Now inside ${cityPlace?.name}`;
      parentId = adopt;
    } else if (!city && editor.records && (joiners.includes(place.type) || settlementTypes.includes(place.type))) {
      // A settlement joins the realm or region whose land it is dropped in.
      const target = joinTarget(input, x, y, { id, type: place.type });
      if (target !== undefined && target !== id) {
        parentId = target;
        message = `Now inside ${byId.get(target)?.name ?? "it"}`;
      }
    }
    // Dropping outside what the text says is allowed, and says so.
    const gaps = conditionGaps(input, id, x, y);
    if (gaps.length) message += ` ${gaps.join(" ")}`;
    setPending({ base: places, at: { ...(pending?.base === places ? pending.at : {}), [id]: { x, y, hidden: false } } });
    selectPlace(id);
    const saved = await send("/map-places", { placeId: id, x, y, parentId }, message);
    if (!saved) setPending(undefined);
  }

  async function removeFromMap(id: string) {
    setPending({ base: places, at: { ...(pending?.base === places ? pending.at : {}), [id]: { x: undefined, y: undefined, hidden: true } } });
    if (!await send("/map-places", { placeId: id, unplace: true }, "Removed from the map.")) setPending(undefined);
  }

  async function pinPlace(id: string) {
    const place = byId.get(id), at = position(place);
    if (!editor || edit.busy || !place || !at) return;
    setPending({ base: places, at: { ...(pending?.base === places ? pending.at : {}), [id]: { x: at.x, y: at.y } } });
    if (!await send("/map-places", { placeId: id, x: at.x, y: at.y, parentId: place.parentId }, "Pinned suggested spot.")) setPending(undefined);
  }

  async function pinSuggested(only?: Set<string>) {
    const spots = { ...world.autoPlaced, ...(city?.autoPlaced ?? {}) };
    const ids = Object.keys(spots).filter((id) => (!only || only.has(id)) && byId.has(id) && byId.get(id)?.x === undefined);
    if (!editor || edit.busy || !ids.length) return;
    const at = pending?.base === places ? pending.at : {};
    const overrides = Object.fromEntries(ids.map((id) => [id, spots[id]]));
    setPending({ base: places, at: { ...at, ...overrides } });
    const batch = ids.map((id) => ({ placeId: id, ...spots[id], parentId: byId.get(id)?.parentId }));
    if (!await send("/map-places", { batch }, `Pinned ${ids.length} suggested spot${ids.length === 1 ? "" : "s"}.`)) setPending(undefined);
  }

  async function removeSelected(ids: Set<string> = selectedIds) {
    if (!editor || edit.busy || !ids.size) return;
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
    if (!window.confirm(`Remove ${counts} from the map?`)) return;
    const batch = [
      ...roadIds.map((id) => ({ feature: { action: "unroad" as const, id } })),
      ...placeIds.map((placeId) => ({ placeId, unplace: true as const })),
      ...featureIds.map((id) => ({ feature: { action: "remove" as const, id } })),
    ];
    if (await send("/map-places", { batch }, `Removed ${counts}.`)) {
      setSelectedIds(new Set());
      if (placeId && ids.has(placeId)) selectPlace(undefined);
      if (roadId && ids.has(roadId)) selectRoad(undefined);
    }
  }

  async function saveReach(id: string, reach: number | null) {
    const feature = featureById.get(id);
    if (feature) {
      const { reach: _, ...rest } = feature;
      await editFeature({ action: "reach", id, reach }, "Reach saved.", featureList.map((entry) => entry.id === id ? { ...rest, ...(reach === null ? {} : { reach }) } : entry));
      setReachDraft(undefined);
      return;
    }

    const at = pending?.base === places ? pending.at : {};
    setPending({ base: places, at: { ...at, [id]: { ...at[id], reach: reach ?? undefined } } });
    const saved = await send("/map-places", { placeId: id, reach }, "Reach saved.");
    setReachDraft(undefined);
    if (!saved) setPending(undefined);
  }

  async function saveSettlement(id: string, settings: SettlementSettings) {
    if (!editor || edit.busy) return false;
    const feature = featureById.get(id);
    if (feature) return Boolean(await editFeature({ action: "settlement", id, settings }, "Population and density saved.",
      featureList.map((entry) => entry.id === id ? { ...feature, ...settings } : entry)));
    return Boolean(await send("/map-places", { placeId: id, settlement: settings }, "Population and density saved."));
  }

  async function saveAutomaticRoads(id: string, autoRoads: boolean) {
    if (!editor || edit.busy) return;
    const message = autoRoads ? "Automatic roads enabled." : "Automatic roads disabled. You can still draw roads here.";
    const feature = featureById.get(id);
    if (feature) {
      await editFeature({ action: "auto-roads", id, autoRoads }, message, featureList.map((entry) => entry.id === id ? { ...feature, autoRoads } : entry));
    } else {
      const at = pending?.base === places ? pending.at : {};
      setPending({ base: places, at: { ...at, [id]: { ...at[id], autoRoads } } });
      if (!await send("/map-places", { placeId: id, autoRoads }, message)) setPending(undefined);
    }
  }

  async function saveDistrictWall(id: string, walled: boolean) {
    if (!editor || edit.busy) return;
    const at = pending?.base === places ? pending.at : {};
    setPending({ base: places, at: { ...at, [id]: { ...at[id], walled } } });
    if (!await send("/map-places", { placeId: id, walled }, walled ? "District wall added." : "District wall removed.")) setPending(undefined);
  }

  /** Changes the extra blobs of a place or feature, showing `next` until the saved project arrives. */
  async function editBlob(id: string, change: object, next: MapBlob[], message: string) {
    if (!editor || edit.busy) return;
    const feature = featureById.get(id);
    if (feature) {
      const { blobs: _, ...rest } = feature;
      await editFeature({ action: "blob", id, blob: change }, message, featureList.map((entry) => entry.id === id ? { ...rest, ...(next.length ? { blobs: next } : {}) } : entry));
    } else {
      const at = pending?.base === places ? pending.at : {};
      setPending({ base: places, at: { ...at, [id]: { ...at[id], blobs: next } } });
      if (!await send("/map-places", { placeId: id, blob: change }, message)) setPending(undefined);
    }
    setBlobDraft(undefined);
  }

  /** A new blob stands next to the last one, the same size. */
  function addBlob() {
    const owner = selectedFeature ?? selectedPlace;
    if (!owner || owner.x === undefined || owner.y === undefined || !owner.type) return;
    const blobs = owner.blobs ?? [], last = blobs.at(-1), terrainType = owner.type in defaultReach;
    const settlementReach = isSizedSettlement(owner.type) ? Math.sqrt(settlementSize(owner.type, owner).areaKm2 / Math.PI) / widthKm * 100 : undefined;
    const reach = Math.min(24, last?.reach ?? settlementReach ?? (terrainType ? owner.reach ?? defaultReach[owner.type as keyof typeof defaultReach] : territoryTypes.includes(owner.type) ? 6 : 3));
    const from = last ?? { x: owner.x, y: owner.y }, round = (value: number) => +Math.max(0, Math.min(100, value)).toFixed(8);
    const x = round(from.x + reach * 1.2 > 100 ? from.x - reach * 1.2 : from.x + reach * 1.2), y = round(from.y);
    void editBlob(owner.id, { action: "add", x, y, reach }, [...blobs, { x, y, reach }], "Blob added.");
  }

  function moveBlob(index: number, point: Point) {
    const owner = selectedFeature ?? selectedPlace, blobs = owner?.blobs;
    if (!owner || !blobs?.[index]) return;
    const [x, y] = (city ? toWorld(city, point.x, point.y) : [point.x, point.y]).map((value) => +Math.max(0, Math.min(100, value)).toFixed(8));
    void editBlob(owner.id, { action: "move", index, x, y }, blobs.map((blob, at) => at === index ? { ...blob, x, y } : blob), "Blob moved.");
  }

  function sizeBlob(index: number, reach: number) {
    const owner = selectedFeature ?? selectedPlace, blobs = owner?.blobs;
    if (!owner || !blobs?.[index]) return;
    void editBlob(owner.id, { action: "reach", index, reach }, blobs.map((blob, at) => at === index ? { ...blob, reach } : blob), "Blob size saved.");
  }

  function removeBlob(index: number) {
    const owner = selectedFeature ?? selectedPlace;
    if (owner?.blobs?.[index]) void editBlob(owner.id, { action: "remove", index }, owner.blobs.filter((_, at) => at !== index), "Blob removed.");
  }

  async function removeFeature(id: string) {
    const saved = await editFeature({ action: "remove", id }, "Feature removed.",
      featureList.filter((entry) => entry.id !== id && (entry.type !== "road" || (entry.fromId !== id && entry.toId !== id))));
    if (saved) selectPlace(undefined);
  }

  async function removeRoad(id: string) {
    const saved = await editFeature({ action: "unroad", id }, "Road removed.", featureList.filter((entry) => entry.id !== id));
    if (saved) selectRoad(undefined);
  }

  async function makeLocation(event: FormEvent) {
    event.preventDefault();
    const name = promoting?.name.trim();
    if (!promoting || !name) return;
    const saved = await editFeature({ action: "promote", id: promoting.id, name }, `${name} is now a location.`);
    if (saved) {
      setPromoting(undefined);
      if (saved.id) selectPlace(saved.id);
    }
  }

  function toggleRoadMode(on: boolean) {
    setRoadMode(on);
    setRoadFrom(undefined);
    edit.setNotice(on ? { text: "Click a place or feature, then the one it should join." } : undefined);
  }

  /** The ID a road's file knows a spot by: a feature's own, or the location behind a place. */
  const roadEnd = (id: string) => featureById.has(id) ? id : byId.get(id)?.locationId;
  async function pickRoadEnd(id: string) {
    if (!editor || edit.busy) return;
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
    if (!canRouteRoad(input, from, id)) {
      return edit.setNotice({ text: `No land route between ${nameOf(from)} and ${nameOf(id)}. Choose two places connected by land.`, error: true });
    }
    const saved = await editFeature({ action: "road", fromId: roadEnd(from), toId: roadEnd(id) }, `Road added from ${nameOf(from)} to ${nameOf(id)}.`);
    if (saved && saved.id) selectRoad(saved.id);
  }

  async function addLocation(event: FormEvent) {
    event.preventDefault();
    const name = form.name.trim();
    if (!editor || edit.busy || !name || !form.type) return;
    const saved = await record({ type: "add", kind: "location", values: { name, type: form.type, ...(form.parentId || cityId ? { parentId: form.parentId || cityId } : {}) } },
      `Added ${name}. Drag it onto the map.`);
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
    if (!editor || edit.busy || !sizes.length || !sizes.every((km) => Number.isFinite(km) && km > 0 && km <= 100000)) return;
    if (await send("/map-places", { settings }, "Map size saved.")) { setWidth(undefined); setHeight(undefined); }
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

  // "/" jumps to the search; Esc leaves road mode, then clears the search.
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null, typing = target?.closest("input, textarea, select, [contenteditable]");
      if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        focusSearch();
      } else if (event.key === "Backspace" && cityId && !typing && !event.ctrlKey && !event.metaKey && !event.altKey && !target?.closest("button, a")) {
        event.preventDefault();
        router.push(worldHref);
      } else if (event.key === "Delete") {
        const ids = selectionForDelete(event, Boolean(typing), Boolean(editor) && !edit.busy && !roadMode, selectedIds, selectedSpot?.id, roadId);
        if (!ids) return;
        event.preventDefault();
        void removeSelected(ids);
      } else if (event.key === "Escape") {
        if (selectedIds.size) { setSelectedIds(new Set()); setSelectionMode(false); }
        else if (roadMode) { setRoadMode(false); setRoadFrom(undefined); edit.setNotice(undefined); }
        else if (query || chips.length) { setQuery(""); setChips([]); }
        else return;
        if (target === search.current) search.current?.blur();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });

  // Terrain, territories and settlements can carry extra blobs: on the world map, or in the city's own view for that city.
  const ownerType = selectedPlace?.type ?? selectedFeature?.type, owner = selectedFeature ?? selectedPlace;
  const blobbable = Boolean(editor && owner && ownerType && owner.x !== undefined && (ownerType in defaultReach || settlementTypes.includes(ownerType) || territoryTypes.includes(ownerType)) && (!city || owner.id === cityId));
  const blobs = blobbable ? owner?.blobs ?? [] : [];
  const blobNow = (index: number) => blobDraft && blobDraft.id === owner?.id && blobDraft.index === index ? blobDraft.value : blobs[index].reach;
  const guideReach = owner && isSizedSettlement(owner.type) ? Math.sqrt(settlementSize(owner.type, owner).areaKm2 / Math.PI) / widthKm * 100 : undefined;
  const blobSpots = blobs.map((blob, index) => {
    const [x, y] = city ? toCity(city, blob.x, blob.y) : [blob.x, blob.y];
    return { x, y, r: blobNow(index) * 10 * (city?.zoom ?? 1) };
  });
  const blobControls = blobbable && (
    <div className="map-blobs">
      {isSizedSettlement(ownerType) && <p className="muted small">Blobs guide the shape; population and density set the total area.</p>}
      <div className="map-edit-buttons">
        <button type="button" className="map-control" disabled={edit.busy || blobs.length >= 16} onClick={addBlob}>Add blob</button>
      </div>
      {blobs.length > 0 && (
        <ul className="map-blob-list" role="list">
          {blobs.map((_, index) => (
            <li key={index}>
              <label>Blob {index + 2}: {Number(blobNow(index).toPrecision(3))}% of the width
                <input type="range" min={guideReach ? Math.min(blobNow(index), Math.max(0.000001, guideReach / 10)) : Math.min(0.5, blobNow(index))}
                  max={guideReach ? Math.min(24, Math.max(blobNow(index), guideReach * 4)) : 24} step={guideReach ? "any" : "0.5"} value={blobNow(index)} disabled={edit.busy}
                  onChange={(event) => setBlobDraft({ id: owner!.id, index, value: Number(event.currentTarget.value) })}
                  onPointerUp={() => blobDraft && sizeBlob(blobDraft.index, blobDraft.value)}
                  onKeyUp={() => blobDraft && sizeBlob(blobDraft.index, blobDraft.value)} />
              </label>
              <button type="button" className="map-control" disabled={edit.busy} onClick={() => removeBlob(index)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const canOpen = Boolean(selectedSpot && selectedPlace?.type && openable.includes(selectedPlace.type) && selectedPlace.id !== cityId);
  const canvas = <MapCanvas world={world} city={city ?? undefined} widthKm={widthKm} spots={spots} standing={standing} selectedCharacter={selectedCharacter?.id} openCluster={openCluster} onOpenCluster={setOpenCluster}
    onReset={() => setCityFit(undefined)}
    selected={selectedSpot && { ...selectedSpot, reach: selectedPlace?.reach ?? selectedFeature?.reach }} selectedRoad={roadId}
    reachDraft={reachDraft?.id === placeId ? reachDraft?.value : undefined} zone={zone?.d} onCarry={setCarrying}
    editable={Boolean(editor) && !edit.busy} roadMode={roadMode} roadFrom={roadFrom} focus={focus}
    selectedIds={selectedIds} selectionMode={selectionMode}
    onToggleSelection={toggleSelection} onSelectionBox={selectBox}
    onSelectCharacter={chooseCharacter} onSelectPlace={choosePlace} onSelectRoad={chooseRoad} onPickRoadEnd={pickRoadEnd}
    blobs={blobSpots} onMoveBlob={moveBlob}
    onOpenPlace={openCity} onDropPlace={dropPlace} onDropFeature={addFeature} />;

  const details = selectedPlace && model.placeDetails[selectedPlace.id];
  const parent = selectedPlace?.parentId ? byId.get(selectedPlace.parentId) : undefined;
  const chapters = details && (frame ? details.chapters.filter(({ number }) => number <= frame.number) : details.chapters);
  const description = details && placeDescription(details, frame?.number);
  const terrain = (selectedPlace?.type ?? selectedFeature?.type) && (selectedPlace?.type ?? selectedFeature?.type)! in defaultReach;
  const territory = selectedPlace && world.territories.find(({ id }) => id === selectedPlace.id);
  const log = city ? city.log : world.log;
  const reachOwner = selectedPlace ?? selectedFeature, reachType = selectedPlace?.type ?? selectedFeature?.type;
  const reachNow = reachOwner && (reachDraft?.id === reachOwner.id ? reachDraft.value : reachOwner.reach ?? defaultReach[reachType as keyof typeof defaultReach]);
  const settlementControls = owner && isSizedSettlement(owner.type) && <SettlementControls
    key={`${owner.id}:${owner.type}:${owner.population}:${owner.density}`} type={owner.type} values={owner} stats={world.settlements[owner.id]}
    unnamed={featureById.has(owner.id)}
    disabled={edit.busy} onSave={editor ? (settings) => saveSettlement(owner.id, settings) : undefined} />;
  const roadControls = owner && isRoadEndpoint(owner.type) && <div className="map-road-control">
    <label><input type="checkbox" checked={owner.autoRoads !== false} disabled={!editor || edit.busy}
      onChange={(event) => void saveAutomaticRoads(owner.id, event.currentTarget.checked)} />Automatic roads</label>
    <p className="muted small">Switch off to leave this place out of generated world-map connections. Manual roads and roads passing nearby are still allowed.</p>
  </div>;
  const wallControls = owner?.type === "district" && !featureById.has(owner.id) && <div className="map-road-control">
    <label><input type="checkbox" checked={owner.walled === true} disabled={!editor || edit.busy}
      onChange={(event) => void saveDistrictWall(owner.id, event.currentTarget.checked)} />Has its own wall</label>
    <p className="muted small">Draws a wall around this district inside the city wall, with gates where main streets cross it. Visible in the city view.</p>
  </div>;
  const crossroadsHelp = owner?.type === "crossroads" && <p className="muted small">Roads prefer to pass through this junction when the terrain-cost detour is at most 35%. Drag it to guide nearby routes, or connect it manually. It does not create land or force a road.</p>;

  const selectedCard = (
    <>
    {selectedFeature ? (
      <section className="panel map-place-card" id="map-place-card" aria-label="Selected unnamed feature">
        <header>
          <h3>{featureName(selectedFeature.type)}</h3>
          <p className="muted">Not part of the story: it shapes the map, has no label and is not in the Locations list.</p>
        </header>
        {editor && terrain && reachNow !== undefined && (
          <label className="map-card-fields">Reach: {reachNow}% of the width
            <input type="range" min="1" max="50" step="0.5" value={reachNow} disabled={edit.busy}
              onChange={(event) => setReachDraft({ id: selectedFeature.id, value: Number(event.currentTarget.value) })}
              onPointerUp={() => reachDraft && void saveReach(reachDraft.id, reachDraft.value)}
              onKeyUp={() => reachDraft && void saveReach(reachDraft.id, reachDraft.value)} />
          </label>
        )}
        {blobControls}
        {settlementControls}
        {roadControls}
        {wallControls}
        {crossroadsHelp}
        {editor && (
          <div className="map-edit-buttons">
            <button type="button" className="map-control" disabled={edit.busy} onClick={() => void removeFeature(selectedFeature.id)}>Remove</button>
            {editor.records && <button type="button" className="map-control" disabled={edit.busy} onClick={() => setPromoting({ id: selectedFeature.id, name: "" })}>Make it a location</button>}
            {terrain && selectedFeature.reach !== undefined && (
              <button type="button" className="map-control" disabled={edit.busy} onClick={() => void saveReach(selectedFeature.id, null)}>Default reach</button>
            )}
          </div>
        )}
        {editor?.records && promoting?.id === selectedFeature.id && (
          <form className="map-form" onSubmit={makeLocation}>
            <label>Name of the new location
              <input value={promoting.name} required autoFocus disabled={edit.busy} onChange={(event) => setPromoting({ id: promoting.id, name: event.currentTarget.value })} />
            </label>
            <div className="map-edit-buttons">
              <button type="submit" disabled={edit.busy || !promoting.name.trim()}>Create location</button>
              <button type="button" className="map-control" onClick={() => setPromoting(undefined)}>Cancel</button>
            </div>
          </form>
        )}
      </section>
    ) : road ? (
      <section className="panel map-place-card" id="map-place-card" aria-label="Selected road">
        <header>
          <h3>Road</h3>
          <p className="muted">{nameOf(road.fromId)} to {nameOf(road.toId)} · {Math.round(road.km)} km</p>
        </header>
        {editor && <div className="map-edit-buttons"><button type="button" className="map-control" disabled={edit.busy} onClick={() => void removeRoad(roadId!)}>Remove</button></div>}
      </section>
    ) : selectedPlace ? (
      <section className="panel map-place-card" id="map-place-card" aria-label="Selected location">
        <>
          <header>
            <h3><Link href={selectedPlace.href}>{selectedPlace.name}</Link></h3>
            <p className="muted">
              {selectedPlace.type ? placeTypeLabels[selectedPlace.type] : "Needs a type"}
              {parent && <> · Inside <Link href={parent.href}>{parent.name}</Link></>}
              {selectedPlace.type && <> · {statusText[status(selectedPlace)]}</>}
            </p>
            {description && <p className="place-description">{description}</p>}
          </header>
          {selectedPlace.type && territoryTypes.includes(selectedPlace.type) && !city && (
            <p className="muted">{territory
              ? `${Math.round(territory.area * (widthKm / 1000) ** 2).toLocaleString("en-US")} km² · ${territory.members} ${territory.members === 1 ? "settlement" : "settlements"}`
              : "No land yet. Place a city, town, village, port or castle inside it."}</p>
          )}
          {editor && terrain && selectedPlace.x !== undefined && (
            <label className="map-card-fields">Reach: {reachNow}% of the width
              <input type="range" min="1" max="50" step="0.5" value={reachNow} disabled={edit.busy}
                onChange={(event) => setReachDraft({ id: selectedPlace.id, value: Number(event.currentTarget.value) })}
                onPointerUp={() => reachDraft && void saveReach(reachDraft.id, reachDraft.value)}
                onKeyUp={() => reachDraft && void saveReach(reachDraft.id, reachDraft.value)} />
            </label>
          )}
          {blobControls}
          {settlementControls}
          {roadControls}
          {wallControls}
          {crossroadsHelp}
          {selectedPlace.conditions && selectedPlace.conditions.length > 0 && (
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
          )}
          {chapters && <PlaceAppearances chapters={chapters} />}
          {editor && status(selectedPlace) === "auto" && (
            <div className="map-edit-buttons"><button type="button" className="map-control" disabled={edit.busy} onClick={() => void pinPlace(selectedPlace.id)}>Pin here</button></div>
          )}
          {editor && selectedPlace.x !== undefined && selectedPlace.id !== cityId && (
            <div className="map-edit-buttons">
              <button type="button" className="map-control" disabled={edit.busy} onClick={() => void removeFromMap(selectedPlace.id)}>Remove from map</button>
              {editor && terrain && selectedPlace.reach !== undefined && (
                <button type="button" className="map-control" disabled={edit.busy} onClick={() => void saveReach(selectedPlace.id, null)}>Default reach</button>
              )}
            </div>
          )}
        </>
      </section>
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
          <button type="button" className="map-control" disabled={edit.busy} onClick={() => void removeSelected()}>Remove from map</button>
          <button type="button" className="map-control" disabled={edit.busy} onClick={() => void pinSuggested(selectedIds)}>Pin</button>
          <button type="button" className="map-control" disabled={edit.busy} onClick={() => setSelectedIds(new Set())}>Clear</button>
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

  const carryHint = carrying && zone && !city
    ? `${byId.get(carrying)?.name}: the shaded ground meets what the text says about it.${zone.cells === 0 ? " No ground meets all of it." : ""} You can still drop it elsewhere.` : undefined;
  const hint = carryHint ?? (edit.notice && !edit.notice.error ? edit.notice.text : undefined);

  return (
    <div className="map-view">
      <MapDefs />
      <TopBar frames={model.frames} index={index} onChapter={setChapter} city={city && cityPlace ? cityPlace.name : undefined} worldHref={worldHref}
        openCityHref={canOpen && selectedPlace ? cityHref(selectedPlace.id) : undefined} panelOpen={panelOpen} onPanel={() => togglePanel(!panelOpen)}>
        <SavePill busy={edit.busy} notice={edit.notice} onReload={edit.reload} />
      </TopBar>
      <div className="map-body" data-panel={panelOpen ? "open" : "closed"}>
        <div className="map-stage">
          {canvas}
          {editor && <ToolRail tool={roadMode ? "road" : selectionMode ? "box" : "select"} onTool={chooseTool} road={!city} disabled={edit.busy} />}
          <HintChip text={hint} temporary={!carryHint && edit.notice?.saved} />
        </div>
        <Panel tab={tab} onTab={chooseTab} open={panelOpen} onOpen={togglePanel} slides={slides} selected={Boolean(picked)}>{{
          places: <PlacesTab inCity={Boolean(city)} cityName={cityPlace?.name} depthBase={cityPlace?.depth ?? 0} editing={Boolean(editor)} records={Boolean(editor?.records)} busy={edit.busy}
            suggested={Object.keys(city?.autoPlaced ?? world.autoPlaced).length} onPinAll={() => void pinSuggested()}
            search={search} query={query} onQuery={setQuery} chips={chips} onChips={setChips} filtering={filtering} shown={shown} listed={listed} matched={matched}
            onSearchEnter={() => {
              const first = listed.find((place) => matched.has(place.id) && position(place)) ?? listed.find((place) => matched.has(place.id));
              if (first) pickFromList(first);
            }}
            selectedId={placeId} status={status} statusText={statusText}
            locked={(place) => Boolean(city && place.type && !joiners.includes(place.type))}
            onPick={pickFromList} onDragStart={(event, id) => { startPlaceDrag(event, id); setCarrying(id); }} onDragEnd={() => setCarrying(undefined)}
            onType={(place, type) => void record({ type: "set", key: `place:${place.id}`, values: { type } }, `${place.name} is now ${placeTypeLabels[type].toLowerCase()}.`)}
            form={form} onForm={setForm} onAdd={addLocation} formTypes={city ? joiners : undefined} formParent={cityId}
            trayTypes={!city} featureName={featureName} onFeatureDrag={startFeatureDrag} />,
          selected: <SelectedTab card={selectedCard} cluster={clusterList} multi={multiCard} />,
          map: <MapTab characters={characters} log={log}
            settings={editor && !city ? { width: width ?? String(widthKm), height: height ?? String(heightNow), busy: edit.busy, valid: sizeValid, onWidth: setWidth, onHeight: setHeight, onSubmit: saveSize,
              onNoise: () => void send("/map-places", { settings: { seed: Math.floor(Math.random() * 1_000_000) + 1 } }, "New terrain noise saved.") } : undefined} />,
        }}</Panel>
      </div>
    </div>
  );
}
