import type { FormEvent, PointerEvent, RefObject } from "react";
import { featureTypes, placeTypeGroups, placeTypeLabels, type FeatureType, type PlaceType } from "../../../lib/schema/place-types";
import type { MapListPlace } from "../../map-data";
import { PlaceIcon } from "../icons";
import { TypeIcon } from "../sheet";
import type { Carried } from "../use-list-drag";

export const statusChips = ["Not placed", "Needs a type", "Placed"];
export const kindChips = placeTypeGroups.map(([group]) => group);

export function TypeOptions({ only }: { only?: PlaceType[] }) {
  return placeTypeGroups.map(([group, list]) => ({ group, list: list.filter((type) => !only || only.includes(type)) })).filter(({ list }) => list.length).map(({ group, list }) => (
    <optgroup key={group} label={group}>
      {list.map((type) => <option key={type} value={type}>{placeTypeLabels[type]}</option>)}
    </optgroup>
  ));
}

type Status = "needs-type" | "placed" | "auto" | "unplaced";

/** The locations: pin the suggested spots, search and filter, drag onto the map, and add one. */
export function PlacesTab({ inCity, cityName, depthBase, editing, records, busy, suggested, onPinAll, search, query, onQuery, chips, onChips, filtering, shown, listed, matched, onSearchEnter, selectedId,
  status, statusText, locked, onPick, onGrab, armed, onArm, onType, form, onForm, onAdd, formTypes, formParent, trayTypes, featureName }: {
  inCity: boolean;
  cityName?: string;
  /** The depth of the open city, which the list is indented from. */
  depthBase: number;
  editing: boolean;
  /** The project can hold new locations and types. */
  records: boolean;
  /** A location is being added, so the form and the type pickers wait. */
  busy: boolean;
  /** How many places have a suggested spot that is not pinned. */
  suggested: number;
  onPinAll: () => void;
  search: RefObject<HTMLInputElement | null>;
  query: string; onQuery: (value: string) => void;
  chips: string[]; onChips: (chips: string[]) => void;
  filtering: boolean;
  shown: MapListPlace[]; listed: MapListPlace[]; matched: Set<string>;
  onSearchEnter: () => void;
  selectedId?: string;
  status: (place: MapListPlace) => Status;
  statusText: Record<Status, string>;
  locked: (place: MapListPlace) => boolean;
  onPick: (place: MapListPlace) => void;
  /** A press on a row or tile that may become a drag to the map. */
  onGrab: (event: PointerEvent, source: Carried) => void;
  /** What waits for a click on the map, and the click that makes a place or tile wait (or stop waiting). */
  armed?: Carried;
  onArm: (source: Carried) => void;
  onType: (place: MapListPlace, type: PlaceType) => void;
  form: { name: string; type: string; parentId: string };
  onForm: (form: { name: string; type: string; parentId: string }) => void;
  onAdd: (event: FormEvent) => void;
  /** The types a new location can have, when not all. */
  formTypes?: PlaceType[];
  /** The place a new location is inside by default: the open city. */
  formParent?: string;
  /** The unnamed features to drag onto the map, on the world map only. */
  trayTypes: boolean;
  featureName: (type: FeatureType) => string;
}) {
  /** A finger scrolls the list, so it drags from the grip only; a mouse or pen drags from anywhere on the row. */
  const grab = (event: PointerEvent, source: Carried, grip = true) => {
    if (event.pointerType === "touch" && grip && !(event.target as Element).closest(".map-grip")) return;
    onGrab(event, source);
  };
  return (
    <div className="map-places">
      <div className="map-places-head">
        <p className="muted">{inCity ? (editing ? "Drag a district, inn or temple onto the city, or press Place and click the city." : `${cityName} and what lies inside it.`)
          : editing ? "Drag a location onto the map, or press Place and click the map." : "Everything on the map, nested like the Locations page."}</p>
        {editing && suggested > 0 && <button type="button" className="map-control" onClick={onPinAll}>Pin all suggested spots</button>}
        <div className="map-search" role="search">
          <input ref={search} type="search" placeholder="Search names and aliases (/)" aria-label="Search locations" value={query}
            onChange={(event) => onQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              onSearchEnter();
            }} />
          <div className="map-chips" role="group" aria-label="Filter locations">
            {[...statusChips, ...kindChips].map((chip) => (
              <button key={chip} type="button" aria-pressed={chips.includes(chip)}
                onClick={() => onChips(chips.includes(chip) ? chips.filter((item) => item !== chip) : [...chips, chip])}>{chip}</button>
            ))}
          </div>
          <p className="muted map-count" role="status">
            {filtering ? `${matched.size} of ${shown.length}` : `${shown.length} ${shown.length === 1 ? "location" : "locations"}`}
            {filtering && <> <button type="button" className="quiet-button" onClick={() => { onQuery(""); onChips([]); }}>Clear</button></>}
          </p>
        </div>
        {editing && trayTypes && (
          <details className="map-tray-box" open>
            <summary id="map-features-heading" title="Drag a tile onto the map, or click one and then the map, as often as you like. Land creates islands and crossroads guide road routes. They shape the map but are not locations; use Road to join two places.">Unnamed features</summary>
            <ul className="map-tray" role="list">
              {featureTypes.map((type) => (
                <li key={type}>
                  <button type="button" className="map-tile" aria-pressed={armed?.kind === "feature" && armed.type === type}
                    title={`Drag ${featureName(type).toLowerCase()} onto the map, or click it and then the map`}
                    onPointerDown={(event) => grab(event, { kind: "feature", type, label: featureName(type) }, false)}
                    onClick={() => onArm({ kind: "feature", type, label: featureName(type) })}>
                    <TypeIcon type={type} /><span>{placeTypeLabels[type]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <h3 id="map-places-heading" className="visually-hidden">Locations</h3>
      <ul className="map-list" role="list" aria-labelledby="map-places-heading">
        {listed.map((place) => {
          const state = status(place), lock = locked(place);
          const draggable = editing && state !== "needs-type" && !lock;
          const source: Carried = { kind: "place", id: place.id, label: place.name };
          return (
            <li key={place.id} data-status={state} data-locked={lock || undefined} data-context={(filtering && !matched.has(place.id)) || undefined} aria-current={place.id === selectedId}
              style={{ paddingInlineStart: `${0.3 + (place.depth - depthBase) * 1.1}rem` }}
              data-draggable={draggable || undefined} onPointerDown={draggable ? (event) => grab(event, source) : undefined}>
              {draggable && <span className="map-grip" aria-hidden="true">⋮⋮</span>}
              {place.type && <TypeIcon type={place.type} />}
              <button type="button" onClick={() => onPick(place)}>{place.name}</button>
              {state === "needs-type" && records ? (
                <select aria-label={`Type of ${place.name}`} value="" disabled={busy} onChange={(event) => onType(place, event.currentTarget.value as PlaceType)}>
                  <option value="">Needs a type</option>
                  <TypeOptions />
                </select>
              ) : <small>{lock && state === "unplaced" ? "Not for a city" : statusText[state]}</small>}
              {draggable && state === "unplaced" && (
                <button type="button" className="map-place-button" aria-pressed={armed?.kind === "place" && armed.id === place.id} aria-label={`Place ${place.name}`}
                  title={armed?.kind === "place" && armed.id === place.id ? "Click the map, or here again to cancel" : "Place: then click the map"} onClick={() => onArm(source)}>
                  <PlaceIcon />
                </button>
              )}
            </li>
          );
        })}
        {shown.length === 0 && <li className="muted">No locations yet.</li>}
        {shown.length > 0 && listed.length === 0 && <li className="muted">Nothing matches.</li>}
      </ul>
      {editing && records && (
        <details className="map-new-location">
          <summary>New location</summary>
          <form className="map-form" onSubmit={onAdd}>
            <label>Name<input value={form.name} required disabled={busy} onChange={(event) => onForm({ ...form, name: event.currentTarget.value })} /></label>
            <label>Type
              <select value={form.type} required disabled={busy} onChange={(event) => onForm({ ...form, type: event.currentTarget.value })}>
                <option value="">Choose a type</option>
                <TypeOptions only={formTypes} />
              </select>
            </label>
            <label>Inside
              <select value={form.parentId || formParent || ""} disabled={busy} onChange={(event) => onForm({ ...form, parentId: event.currentTarget.value })}>
                {!inCity && <option value="">Nowhere</option>}
                {shown.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <div className="map-edit-buttons"><button type="submit" disabled={busy || !form.name.trim() || !form.type}>Add location</button></div>
          </form>
        </details>
      )}
    </div>
  );
}
