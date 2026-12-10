"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { CatalogPlace, MapEditor } from "./map-data";

export type LocationDraft = { id: string; x: string; y: string };
export type Point = { x: number; y: number };
export const placeDragType = "application/x-atlas-place";

export function startPlaceDrag(event: DragEvent, id: string) {
  event.dataTransfer.setData(placeDragType, id);
  event.dataTransfer.effectAllowed = "move";
}

export function draftPoint(draft: LocationDraft) {
  const x = Number(draft.x);
  const y = Number(draft.y);
  if (!draft.x.trim() || !draft.y.trim() || !Number.isFinite(x) || !Number.isFinite(y) ||
      x < 0 || x > 100 || y < 0 || y > 100) return null;
  return { x, y };
}

export function MapEditControls({ editor, editing, toggle, busy, notice, upload }: {
  editor: MapEditor;
  editing: boolean;
  toggle: () => void;
  busy: boolean;
  notice?: { text: string; error?: boolean };
  upload: (file: File) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <section className="panel map-edit-panel" aria-label="Map editing">
      <div className="map-edit-buttons">
        <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>Upload map</button>
        <input ref={fileInput} type="file" accept=".png,.jpeg,.jpg,.webp" aria-label="Map image file" hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) upload(file);
          }} />
        <button type="button" className="map-control" disabled={busy || editor.locations.length === 0} aria-pressed={editing}
          onClick={toggle}>{editing ? "Close location editor" : "Edit locations"}</button>
      </div>
      {busy && <p className="muted" role="status">Saving map changes…</p>}
      {notice && !busy && <p className={notice.error ? "error" : "muted"} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
  );
}

export function PlaceCatalog({ places, draft, busy, select, update, save }: {
  places: CatalogPlace[];
  draft: LocationDraft | null;
  busy: boolean;
  select: (place: CatalogPlace) => void;
  update: (draft: LocationDraft) => void;
  save: (id: string, point: Point) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const list = useRef<HTMLUListElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const active = places.find(({ id }) => id === draft?.id);
  const visible = places.filter(({ name, pin }) =>
    name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter === "all" || Boolean(pin) === (filter === "placed")));

  useEffect(() => {
    const row = selected.current;
    const container = list.current;
    if (!row || !container) return;
    const bounds = container.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top) container.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) container.scrollTop += item.bottom - bounds.bottom;
  }, [draft?.id]);

  return (
    <section className="panel place-catalog" aria-labelledby="place-catalog-heading">
      <h3 id="place-catalog-heading">Locations</h3>
      <p className="muted">Drag a place onto the map, or select it and click its position.</p>
      <label>Find a location<input type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} /></label>
      <label>Placement
        <select value={filter} onChange={(event) => setFilter(event.currentTarget.value)}>
          <option value="all">All locations ({places.length})</option>
          <option value="placed">Placed</option>
          <option value="unplaced">Unplaced</option>
        </select>
      </label>
      <ul ref={list} className="place-catalog-list" role="list">
        {visible.map((place) => (
          <li key={place.id}>
            <button type="button" className="map-list-button" aria-pressed={draft?.id === place.id}
              ref={draft?.id === place.id ? selected : undefined} disabled={busy}
              draggable={!busy} onDragStart={(event) => startPlaceDrag(event, place.id)} onClick={() => select(place)}>
              <span>{place.name}</span><small>{place.pin ? "Placed" : "Unplaced"}</small>
            </button>
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="muted">No matching locations.</p>}
      {active && draft && (
        <form className="map-edit-form" onSubmit={(event) => {
          event.preventDefault();
          const point = draftPoint(draft);
          if (point) save(draft.id, point);
        }}>
          <h4>{active.name}</h4>
          <p><Link href={active.href}>Place page</Link> · {active.scenes.length} {active.scenes.length === 1 ? "scene" : "scenes"}</p>
          <div className="map-edit-fields">
            <label>X (%) <input type="number" step="any" min={0} max={100} required value={draft.x} disabled={busy}
              onChange={(event) => update({ ...draft, x: event.currentTarget.value })} /></label>
            <label>Y (%) <input type="number" step="any" min={0} max={100} required value={draft.y} disabled={busy}
              onChange={(event) => update({ ...draft, y: event.currentTarget.value })} /></label>
            <button type="submit" disabled={busy || !draftPoint(draft)}>Save location</button>
          </div>
        </form>
      )}
    </section>
  );
}
