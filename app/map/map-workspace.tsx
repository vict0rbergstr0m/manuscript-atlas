"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { allowedArea, buildCity, buildWorld, clampInto, defaultReach, joinTarget, settlementTypes, toCity, toWorld, type MapInput } from "../../lib/map-gen";
import type { EditAction } from "../../lib/schema/edit-actions";
import { mappedPlaceId } from "../../lib/schema/place-names";
import { placeTypeGroups, placeTypeLabels, type PlaceType } from "../../lib/schema/place-types";
import type { CharacterPosition, MapEditor, MapListPlace, MapModel } from "../map-data";
import { PlaceAppearances, placeDescription } from "../place-details";
import { useManuscriptEdit } from "../use-manuscript-edit";
import { MapCanvas, startPlaceDrag, statusLabel, type Point, type Spot, type Standing } from "./map-canvas";
import { MapDefs } from "./map-defs";
import { TypeIcon } from "./sheet";

export const defaultSeed = 1;
export const defaultWidthKm = 400;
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

type Override = { x?: number; y?: number; reach?: number };

function TypeOptions({ only }: { only?: PlaceType[] }) {
  return placeTypeGroups.map(([group, list]) => ({ group, list: list.filter((type) => !only || only.includes(type)) })).filter(({ list }) => list.length).map(({ group, list }) => (
    <optgroup key={group} label={group}>
      {list.map((type) => <option key={type} value={type}>{placeTypeLabels[type]}</option>)}
    </optgroup>
  ));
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

export function MapWorkspace({ model, places, seed = defaultSeed, widthKm = defaultWidthKm, editor, initialChapter, highlightedPlace, cityId }: {
  model: MapModel;
  places: MapListPlace[];
  seed?: number;
  widthKm?: number;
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
  const [placeId, selectPlace] = useState(() => places.find(({ id, locationId }) => id === highlightedPlace || locationId === highlightedPlace)?.id);
  /** What the author just changed, shown until the saved project arrives. It belongs to one list of places. */
  const [pending, setPending] = useState<{ base: MapListPlace[]; at: Record<string, Override> }>();
  const [reachDraft, setReachDraft] = useState<{ id: string; value: number }>();
  const [form, setForm] = useState({ name: "", type: "", parentId: "" });
  const [width, setWidth] = useState<string>();
  const edit = useManuscriptEdit();

  const list = useMemo(() => {
    const at = pending?.base === places ? pending.at : undefined;
    return at ? places.map((place) => place.id in at ? { ...place, ...at[place.id] } : place) : places;
  }, [places, pending]);
  const byId = useMemo(() => new Map(list.map((place) => [place.id, place])), [list]);
  // The engine caches on the identity of its input, so a change must make a new object.
  const input = useMemo<MapInput>(() => ({
    seed, widthKm,
    places: list.flatMap(({ id, name, type, parentId, x, y, reach }) => type ? [{
      id, name, type, ...(parentId ? { parentId } : {}), ...(x !== undefined && y !== undefined ? { x, y } : {}), ...(reach !== undefined ? { reach } : {}),
    }] : []),
  }), [list, seed, widthKm]);
  const world = useMemo(() => buildWorld(input), [input]);
  // A place that is not a placed city, town or port has no map of its own, and the world shows instead.
  const city = useMemo(() => cityId ? buildCity(input, cityId) : null, [input, cityId]);
  const cityPlace = city ? byId.get(cityId!) : undefined;
  const inCity = (place: MapListPlace) => {
    for (let at: MapListPlace | undefined = place, guard = 0; at && guard < 50; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) if (at.id === cityId) return true;
    return false;
  };
  /** What the side list shows: everything, or in a city view the city and what lies inside it. */
  const shown = city ? list.filter(inCity) : list;

  const index = Math.max(0, model.frames.findIndex(({ id }) => id === chapterId));
  const frame = model.frames[index];
  const selectedPlace = placeId ? byId.get(placeId) : undefined;

  function position(place?: MapListPlace) {
    return place?.x !== undefined && place.y !== undefined ? { x: place.x, y: place.y } : place && world.autoPlaced[place.id];
  }
  /** Where something at a location stands: its own spot, an automatic one, or the nearest placed place around it. `within` says the city shown is at or above that place. */
  function spotOf(locationId: string) {
    let found: Point | undefined, within = false;
    for (let at = byId.get(mappedPlaceId(locationId)), guard = 0; at && guard < 50; at = at.parentId ? byId.get(at.parentId) : undefined, guard++) {
      within ||= at.id === cityId;
      found ??= position(at);
      if (found && (within || !city)) break;
    }
    return found && { ...found, within };
  }
  /** World percent to the percent of the sheet shown; undefined when it falls off a city sheet. */
  function onSheet(x: number, y: number): Point | undefined {
    if (!city) return { x, y };
    const [cx, cy] = toCity(city, x, y);
    return cx >= 0 && cx <= 100 && cy >= 0 && cy <= 100 ? { x: Math.round(cx * 100) / 100, y: Math.round(cy * 100) / 100 } : undefined;
  }

  const visible = (frame?.characters ?? []).filter(({ id }) => !filtered.includes(id));
  const standing: Standing[] = visible.flatMap((character) => {
    const found = character.locationId ? spotOf(character.locationId) : undefined;
    const spot = found && (!city || found.within) ? onSheet(found.x, found.y) : undefined;
    return spot ? [{ character, ...spot, placeName: character.placeName ?? "" }] : [];
  });
  const onMap = new Set(standing.map(({ character }) => character.id));
  const selectedCharacter = visible.find(({ id }) => id === characterId);
  const spots: Spot[] = shown.flatMap((place) => {
    const found = place.type && position(place), at = found && onSheet(found.x, found.y);
    return at && place.type ? [{ id: place.id, name: place.name, type: place.type, ...at, ...(place.id === cityId ? { fixed: true } : {}) }] : [];
  });
  const selectedSpot = spots.find(({ id }) => id === placeId);

  const cityHref = (id: string, place?: string) => mapHref({ chapter: frame?.id ?? chapterId, city: id, place });
  const worldHref = mapHref({ chapter: frame?.id ?? chapterId, place: cityId });
  function openCity(id: string) {
    const place = byId.get(id);
    if (id !== cityId && place?.type && openable.includes(place.type) && position(place)) router.push(cityHref(id));
  }

  const status = (place: MapListPlace) => !place.type ? "needs-type" : place.x !== undefined ? "placed" : world.autoPlaced[place.id] ? "auto" : "unplaced";
  const statusText = { "needs-type": "Needs a type", placed: "Placed", auto: "Auto-placed", unplaced: "Not placed" };

  const send = (url: string, body: object, message: string) => edit.save(url, {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ manuscript: editor!.manuscript, revision: editor!.revision, ...body }),
  }, message);
  const record = (action: EditAction, message: string) => send("/edit", { action }, message);

  async function dropPlace(id: string, point: Point) {
    const place = byId.get(id);
    if (!editor || edit.busy || !place?.type || (city && !joiners.includes(place.type))) return;
    let { x, y } = point;
    // On a city's sheet the drop is in the city's coordinates; places keep world percentages.
    if (city) [x, y] = toWorld(city, x, y).map((value) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100);
    let message = "Location saved.";
    let parentId: string | undefined;
    const parent = place.parentId ? byId.get(place.parentId) : undefined;
    // A place without a parent dropped in a city view becomes part of that city, when the project can hold parents.
    const adopt = !parent && city && editor.records ? cityId : undefined;
    if (parent || adopt) {
      const area = allowedArea(adopt ? { ...input, places: input.places.map((other) => other.id === id ? { ...other, parentId: adopt } : other) } : input, id);
      const kept = area && clampInto(area, x, y);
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
    setPending({ base: places, at: { ...(pending?.base === places ? pending.at : {}), [id]: { x, y } } });
    selectPlace(id);
    const saved = await send("/map-places", { placeId: id, x, y, parentId }, message);
    if (!saved) setPending(undefined);
  }

  async function removeFromMap(id: string) {
    setPending({ base: places, at: { ...(pending?.base === places ? pending.at : {}), [id]: { x: undefined, y: undefined } } });
    if (!await send("/map-places", { placeId: id, unplace: true }, "Removed from the map.")) setPending(undefined);
  }

  async function saveReach(id: string, reach: number | null) {
    const at = pending?.base === places ? pending.at : {};
    setPending({ base: places, at: { ...at, [id]: { ...at[id], reach: reach ?? undefined } } });
    const saved = await send("/map-places", { placeId: id, reach }, "Reach saved.");
    setReachDraft(undefined);
    if (!saved) setPending(undefined);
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

  async function saveWidth(event: FormEvent) {
    event.preventDefault();
    const km = Number(width);
    if (!editor || edit.busy || !Number.isFinite(km) || km <= 0) return;
    if (await send("/map-places", { settings: { widthKm: km } }, "Map width saved.")) setWidth(undefined);
  }

  function chooseCharacter(id: string) {
    selectPlace(undefined);
    selectCharacter(id);
  }
  function choosePlace(id: string) {
    selectCharacter(undefined);
    selectPlace(id);
  }

  const canvas = <MapCanvas world={world} city={city ?? undefined} widthKm={widthKm} spots={spots} standing={standing} selectedCharacter={selectedCharacter?.id}
    selected={selectedSpot && { ...selectedSpot, reach: selectedPlace?.reach }} reachDraft={reachDraft?.id === placeId ? reachDraft?.value : undefined}
    editable={Boolean(editor) && !edit.busy} onSelectCharacter={chooseCharacter} onSelectPlace={choosePlace} onOpenPlace={openCity} onDropPlace={dropPlace} />;

  const details = selectedPlace && model.placeDetails[selectedPlace.id];
  const parent = selectedPlace?.parentId ? byId.get(selectedPlace.parentId) : undefined;
  const chapters = details && (frame ? details.chapters.filter(({ number }) => number <= frame.number) : details.chapters);
  const description = details && placeDescription(details, frame?.number);
  const terrain = selectedPlace?.type && selectedPlace.type in defaultReach;
  const canOpen = Boolean(selectedSpot && selectedPlace?.type && openable.includes(selectedPlace.type) && selectedPlace.id !== cityId);
  const territory = selectedPlace && world.territories.find(({ id }) => id === selectedPlace.id);
  const log = city ? city.log : world.log;
  const reachNow = selectedPlace && (reachDraft?.id === selectedPlace.id ? reachDraft.value : selectedPlace.reach ?? defaultReach[selectedPlace.type as keyof typeof defaultReach]);

  const sidebar = (
    <aside className="map-sidebar">
      <div aria-live="polite">
        {edit.busy ? <p className="map-notice" role="status">Saving map changes…</p>
          : edit.notice && <p className={edit.notice.error ? "map-notice error" : "map-notice"} role={edit.notice.error ? "alert" : "status"}>
            {edit.notice.text}{edit.notice.conflict && <> <button type="button" className="quiet-button" onClick={edit.reload}>Refresh data</button></>}
          </p>}
      </div>

      {selectedPlace ? (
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
            {chapters && <PlaceAppearances chapters={chapters} />}
            {canOpen && <div className="map-edit-buttons"><Link className="map-control" href={cityHref(selectedPlace.id)}>Open city map</Link></div>}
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

      <section className="panel" aria-labelledby="map-places-heading">
        <h3 id="map-places-heading">Locations</h3>
        <p className="muted">{city ? (editor ? "Drag a district, inn or temple onto the city, or move one that is already there." : `${cityPlace?.name} and what lies inside it.`)
          : editor ? "Drag a location onto the map, or move a place that is already there." : "Everything on the map, nested like the Locations page."}</p>
        <ul className="map-list" role="list">
          {shown.map((place) => {
            const state = status(place);
            // Only what lives inside a settlement can be put on a city's sheet.
            const locked = Boolean(city && place.type && !joiners.includes(place.type));
            const draggable = Boolean(editor) && !edit.busy && state !== "needs-type" && !locked;
            return (
              <li key={place.id} data-status={state} data-locked={locked || undefined} aria-current={place.id === placeId}
                style={{ paddingInlineStart: `${0.3 + (place.depth - (cityPlace?.depth ?? 0)) * 1.1}rem` }}
                draggable={draggable} onDragStart={draggable ? (event) => startPlaceDrag(event, place.id) : undefined}>
                {place.type && <TypeIcon type={place.type} />}
                <button type="button" onClick={() => choosePlace(place.id)}>{place.name}</button>
                {state === "needs-type" && editor?.records ? (
                  <select aria-label={`Type of ${place.name}`} value="" disabled={edit.busy}
                    onChange={(event) => void record({ type: "set", key: `place:${place.id}`, values: { type: event.currentTarget.value } }, `${place.name} is now ${placeTypeLabels[event.currentTarget.value as PlaceType].toLowerCase()}.`)}>
                    <option value="">Needs a type</option>
                    <TypeOptions />
                  </select>
                ) : <small>{locked && state === "unplaced" ? "Not for a city" : statusText[state]}</small>}
              </li>
            );
          })}
        </ul>
        {shown.length === 0 && <p className="muted">No locations yet.</p>}
        {editor?.records && (
          <details>
            <summary>New location</summary>
            <form className="map-form" onSubmit={addLocation}>
              <label>Name<input value={form.name} required disabled={edit.busy} onChange={(event) => setForm({ ...form, name: event.currentTarget.value })} /></label>
              <label>Type
                <select value={form.type} required disabled={edit.busy} onChange={(event) => setForm({ ...form, type: event.currentTarget.value })}>
                  <option value="">Choose a type</option>
                  <TypeOptions only={city ? joiners : undefined} />
                </select>
              </label>
              <label>Inside
                <select value={form.parentId || cityId || ""} disabled={edit.busy} onChange={(event) => setForm({ ...form, parentId: event.currentTarget.value })}>
                  {!city && <option value="">Nowhere</option>}
                  {shown.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <div className="map-edit-buttons"><button type="submit" disabled={edit.busy || !form.name.trim() || !form.type}>Add location</button></div>
            </form>
          </details>
        )}
      </section>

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

      {editor && !city && (
        <section className="panel" aria-labelledby="map-settings-heading">
          <h3 id="map-settings-heading">Map settings</h3>
          <form className="map-form" onSubmit={saveWidth}>
            <label>Map width in km
              <input type="number" min="1" max="100000" step="any" value={width ?? String(widthKm)} disabled={edit.busy}
                onChange={(event) => setWidth(event.currentTarget.value)} />
            </label>
            <div className="map-edit-buttons">
              <button type="submit" disabled={edit.busy || width === undefined || !(Number(width) > 0)}>Save width</button>
              <button type="button" className="map-control" disabled={edit.busy}
                onClick={() => void send("/map-places", { settings: { seed: Math.floor(Math.random() * 1_000_000) + 1 } }, "New terrain noise saved.")}>New terrain noise</button>
            </div>
          </form>
        </section>
      )}

      <section className="panel" aria-labelledby="map-rules-heading">
        <h3 id="map-rules-heading">What the rules did</h3>
        {log.length > 0 ? (
          <ul className="map-rules" role="list">
            {log.map(({ level, text }, at) => <li key={at} data-level={level}>{level === "warn" && <span className="eyebrow">Warning · </span>}{text}</li>)}
          </ul>
        ) : <p className="muted">Nothing yet. Give locations a type and place them, and the map follows.</p>}
      </section>
    </aside>
  );

  return (
    <div className="map-view">
      <MapDefs />
      {frame && <>
        <div className="map-view-heading">
          <div>
            <p className="eyebrow">Chapter {frame.number} of {model.frames.length}</p>
            <h3>{frame.title}</h3>
            {frame.settings.length > 0 && <p className="muted">{frame.settings.join(" · ")}</p>}
          </div>
          <div className="map-navigation">
            <button type="button" className="map-control" disabled={index === 0} onClick={() => setChapter(model.frames[index - 1].id)}>← Previous</button>
            <button type="button" className="map-control" disabled={index === model.frames.length - 1} onClick={() => setChapter(model.frames[index + 1].id)}>Next →</button>
          </div>
        </div>
        <nav className="map-chapter-strip" aria-label="Map chapters">
          {model.frames.map((chapter) => (
            <button type="button" key={chapter.id} className="map-control" aria-pressed={chapter.id === frame.id}
              aria-label={`Chapter ${chapter.number}`} onClick={() => setChapter(chapter.id)}>{chapter.number}</button>
          ))}
        </nav>
      </>}
      {city && cityPlace && (
        <nav className="map-crumbs" aria-label="Map level">
          <Link href={worldHref}>World map</Link> <span aria-hidden="true">›</span> <b>{cityPlace.name}</b>
        </nav>
      )}
      <div className="map-layout">
        {canvas}
        {sidebar}
      </div>
    </div>
  );
}
