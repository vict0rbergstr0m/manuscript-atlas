"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { CatalogPlace, CharacterPosition, MapEditor, MapModel, Place, PlaceDetails } from "./map-data";
import { draftPoint, MapEditControls, PlaceCatalog, PlaceCoordinates, PlaceDescriptionEditor, placeDragType, startPlaceDrag, type LocationDraft, type Point } from "./map-editor";
import { PlaceAppearances, placeDescription } from "./place-details";
import { useManuscriptEdit } from "./use-manuscript-edit";

const homeCamera = { zoom: 1, x: 0, y: 0 };

function statusLabel(character: CharacterPosition) {
  if (character.status === "known") return "Known location";
  if (character.status === "last-known") return `Last known · Ch. ${character.source.chapterNumber}`;
  return "Location unknown";
}

function placeMarkers(characters: CharacterPosition[]) {
  const groups = new Map<string, CharacterPosition[]>();
  for (const character of characters) {
    if (!character.place) continue;
    const { x, y } = character.place;
    const key = `${x},${y}`;
    const group = groups.get(key) ?? [];
    group.push(character);
    groups.set(key, group);
  }

  return [...groups.values()].flatMap((group) => group.map((character, index) => {
    const place = character.place!;
    const columns = Math.min(3, group.length);
    const column = index % columns;
    const row = Math.floor(index / columns);
    const onRight = place.x > 80;
    const onLeft = place.x < 20;
    const offsetX = 52 * (onLeft ? column : onRight ? column - columns + 1 : column - (columns - 1) / 2);
    const below = place.y < 24;
    const offsetY = (below ? 1 : -1) * (31 + 52 * row);
    return { character, place, offsetX, offsetY };
  }));
}

function MapCanvas({ model, places, settings, characters, selected, onSelect, pin, onPlace, highlightedPlace,
  authorPlaces, onSelectPlace, onDropPlace, focusPoint }: {
  model: MapModel;
  places: Place[];
  settings: string[];
  characters: CharacterPosition[];
  selected?: string;
  onSelect: (id: string) => void;
  pin?: Place;
  highlightedPlace?: string;
  onPlace?: (point: Point) => void;
  authorPlaces?: Map<string, CatalogPlace>;
  onSelectPlace: (id: string) => void;
  onDropPlace?: (id: string, point: Point) => void;
  focusPoint?: Point;
}) {
  const [camera, setCamera] = useState(homeCamera);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ratio, setRatio] = useState(4 / 3);
  const [imageFailed, setImageFailed] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const terrain = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const baseWidth = Math.max(0, Math.min(size.width - 56, (size.height - 64) * ratio));
  const width = baseWidth * camera.zoom;
  const height = width / ratio;

  useEffect(() => {
    if (!focusPoint) return;
    setCamera((previous) => ({
      ...previous,
      x: (0.5 - focusPoint.x / 100) * baseWidth * previous.zoom,
      y: (0.5 - focusPoint.y / 100) * baseWidth * previous.zoom / ratio,
    }));
  }, [baseWidth, focusPoint, ratio]);

  function move(dx: number, dy: number, zoomDelta = 0) {
    setCamera((previous) => {
      const zoom = Math.max(1, Math.min(3, previous.zoom + zoomDelta));
      const limitX = Math.max(32, baseWidth * zoom / 2);
      const limitY = Math.max(32, baseWidth * zoom / ratio / 2);
      return {
        zoom,
        x: Math.max(-limitX, Math.min(limitX, previous.x + dx)),
        y: Math.max(-limitY, Math.min(limitY, previous.y + dy)),
      };
    });
  }

  const activePlaces = new Set(characters.map(({ place }) => place?.id));

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function dragMap(event: PointerEvent<HTMLDivElement>) {
    const previous = drag.current;
    if (!previous || previous.id !== event.pointerId) return;
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    if (onPlace && !previous.moved && Math.hypot(dx, dy) < 5) return;
    if (!dx && !dy) return;
    move(dx, dy);
    drag.current = { id: previous.id, x: event.clientX, y: event.clientY, moved: true };
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    drag.current = null;
    if (!onPlace || !gesture || gesture.id !== event.pointerId || gesture.moved ||
        Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 5) return;
    const point = pointAt(event.clientX, event.clientY);
    if (point) onPlace(point);
  }

  function pointAt(clientX: number, clientY: number) {
    const box = terrain.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    const x = (clientX - box.left) / box.width;
    const y = (clientY - box.top) / box.height;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      return { x: Math.round(x * 10000) / 100, y: Math.round(y * 10000) / 100 };
    }
  }

  return (
    <div className="map-board">
      <div className="map-board-tools" aria-label="Map controls" role="group">
        <button type="button" className="map-control" aria-label="Zoom out" disabled={camera.zoom <= 1} onClick={() => move(0, 0, -0.5)}>−</button>
        <button type="button" className="map-control" aria-label="Zoom in" disabled={camera.zoom >= 3} onClick={() => move(0, 0, 0.5)}>+</button>
        <button type="button" className="map-control" onClick={() => setCamera(homeCamera)}>Reset map</button>
      </div>
      <div className="map-window" ref={viewport} role="region" aria-label="Character map. Use the arrow keys to pan." tabIndex={0}
        data-editing={Boolean(authorPlaces)} data-zoomed={camera.zoom > 1 || undefined}
        onDragOver={(event) => {
          if (!onDropPlace || !event.dataTransfer.types.includes(placeDragType)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          const id = event.dataTransfer.getData(placeDragType);
          if (!onDropPlace || !id) return;
          event.preventDefault();
          const point = pointAt(event.clientX, event.clientY);
          if (point) onDropPlace(id, point);
        }}
        onPointerDown={startDrag} onPointerMove={dragMap} onPointerUp={finishDrag} onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const movement = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key];
          if (movement) {
            event.preventDefault();
            move(movement[0], movement[1]);
          }
        }}>
        <div className="map-terrain" ref={terrain} data-demo={model.demo} data-fit={camera.zoom === 1}
          style={{ width, height, left: (size.width - width) / 2 + camera.x, top: (size.height - height) / 2 + camera.y }}>
          {model.image && !imageFailed && (
            // The local atlas serves the selected master's image using its original dimensions.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="map-background" src={model.image} alt="" draggable={false} loading="lazy"
              onLoad={(event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                if (naturalHeight) setRatio(naturalWidth / naturalHeight);
              }}
              onError={() => setImageFailed(true)} />
          )}
          {width > 0 && places.map((place) => {
            const authorPlace = authorPlaces?.get(place.id);
            const highlighted = place.id === highlightedPlace;
            const style = { left: `${place.x}%`, top: `${place.y}%` };
            return (
              <button type="button" className="map-place map-place-button" key={place.id} style={style}
                data-current={Boolean(authorPlace) || highlighted || activePlaces.has(place.id) || settings.includes(place.name)}
                data-highlighted={highlighted} aria-pressed={highlighted} aria-controls="map-place-card"
                draggable={Boolean(authorPlace && onDropPlace)}
                onDragStart={authorPlace && onDropPlace ? (event) => startPlaceDrag(event, authorPlace.id) : undefined}
                onClick={() => onSelectPlace(place.id)}><span>{place.name}</span></button>
            );
          })}
          {width > 0 && pin && (
            <span className="map-edit-pin" aria-label={`New position for ${pin.name}`}
              style={{ left: `${pin.x}%`, top: `${pin.y}%` }} />
          )}
          {width > 0 && placeMarkers(characters).map(({ character, place, offsetX, offsetY }) => (
            <button type="button" className="map-marker" key={`${character.id}:${character.status}`}
              data-status={character.status} data-portrait={character.look.portrait ? "" : undefined}
              style={{
                left: `calc(${place.x}% + ${offsetX}px)`, top: `calc(${place.y}% + ${offsetY}px)`,
                background: character.look.color, color: character.look.ink,
              }}
              aria-pressed={selected === character.id} aria-controls="map-character-card"
              aria-label={`${character.name} · ${place.name} · ${statusLabel(character)}`}
              title={`${character.name} · ${statusLabel(character)}`}
              onClick={() => onSelect(character.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local file served by the app */}
              {character.look.portrait && <img src={character.look.portrait} alt="" draggable={false} />}
              <span>{character.short}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="map-key">
        <span><i aria-hidden="true" /> Known in chapter</span>
        <span><i aria-hidden="true" /> Last known</span>
      </div>
      {imageFailed && <p className="map-image-status muted">The background image could not be loaded.</p>}
    </div>
  );
}

function CharacterDetail({ character }: { character: CharacterPosition }) {
  const source = character.source;
  return (
    <>
      <h3>{character.name}</h3>
      <p className="eyebrow">{statusLabel(character)}</p>
      {character.placeName && <p>{character.placeName}</p>}
      <div className="timeline-links">
        <Link href={source.sceneId ? `/scenes/${source.sceneId}` : `/chapters/${source.chapterId}`}>
          Ch. {source.chapterNumber}{source.sceneTitle && ` · ${source.sceneTitle}`}
        </Link>
        <Link href={`/characters/${character.id}`}>Character sheet</Link>
      </div>
    </>
  );
}

function MapPlaceCard({ place, frame, children }: {
  place: PlaceDetails;
  frame?: MapModel["frames"][number];
  children?: React.ReactNode;
}) {
  const chapters = frame ? place.chapters.filter(({ number }) => number <= frame.number) : place.chapters;
  const description = placeDescription(place, frame?.number);
  const first = chapters[0];
  const href = frame ? `${place.href}?${new URLSearchParams({ through: frame.id })}` : place.href;
  return (
    <section className="panel map-place-card" id="map-place-card" aria-label="Selected location">
      <header>
        <h3>{place.name}</h3>
        {first && <p className="muted">First appearance · Chapter {first.number} · {first.title}</p>}
        {description && <p className="place-description">{description}</p>}
      </header>
      <h4>Chapters and scenes</h4>
      <PlaceAppearances chapters={chapters} />
      <Link href={href}>Open place page</Link>
      {children}
    </section>
  );
}

export function CharacterMap({ model, editor, chapterId, onChapterChange, highlightedPlace }: {
  model: MapModel;
  editor?: MapEditor;
  chapterId?: string;
  highlightedPlace?: string;
  onChapterChange: (id: string) => void;
}) {
  const [filtered, setFiltered] = useState<string[]>([]);
  const [selectedId, select] = useState<string>();
  const [selectedPinId, selectPin] = useState(highlightedPlace);
  const [draft, setDraft] = useState<LocationDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const [focusPoint, setFocusPoint] = useState<Point>();
  const edit = useManuscriptEdit();
  const index = Math.max(0, model.frames.findIndex(({ id }) => id === chapterId));
  const frame = model.frames[index];
  const editingPlace = editor?.locations.find(({ id }) => id === draft?.id);
  const point = draft && draftPoint(draft);
  const visiblePinId = frame?.places.find(({ id }) => id === selectedPinId)?.id;
  const readingPlace = visiblePinId ? model.placeDetails[visiblePinId] : undefined;

  useEffect(() => {
    if (selectedPinId && !visiblePinId) selectPin(undefined);
  }, [selectedPinId, visiblePinId]);

  function chooseCharacter(id: string) {
    selectPin(undefined);
    select(id);
  }

  function choosePlace(place: CatalogPlace) {
    const { pin } = place;
    setDraft((current) => current?.id === place.id ? current : {
      id: place.id, x: pin ? String(pin.x) : "", y: pin ? String(pin.y) : "",
    });
    setFocusPoint(pin && { x: pin.x, y: pin.y });
    if (draft?.id !== place.id) edit.setNotice(undefined);
  }

  async function savePlace(id: string, point: Point) {
    if (!editor || edit.busy || !editor.locations.some((place) => place.id === id)) return;
    const saved = await edit.save("/map-image", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manuscript: editor.manuscript, revision: editor.revision, placeId: id, ...point }),
    }, "Location saved.");
    if (saved) setDraft({ id, x: String(point.x), y: String(point.y) });
  }

  async function saveDescription(description: string, visibleFromChapterId?: string) {
    if (!editor || !editingPlace || edit.busy) return false;
    const saved = await edit.save("/place-description", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manuscript: editor.manuscript, revision: editor.revision,
        placeId: editingPlace.id, description, visibleFromChapterId }),
    }, "Description saved.");
    return Boolean(saved);
  }

  function upload(file: File) {
    if (!editor) return;
    const form = new FormData();
    form.set("image", file);
    form.set("manuscript", editor.manuscript);
    form.set("revision", editor.revision);
    void edit.save("/map-image", { method: "POST", body: form }, "Map background saved.");
  }

  const controls = editor
    ? <MapEditControls editor={editor} editing={editing} busy={edit.busy}
        notice={editingPlace && edit.notice?.conflict ? undefined : edit.notice} upload={upload} toggle={() => {
        setEditing(!editing);
        setDraft(null);
        setFocusPoint(undefined);
        edit.setNotice(undefined);
      }} />
    : <p className="muted">Open a master JSON to upload a map or edit locations.</p>;
  const pin = editing && editingPlace && point &&
    (editingPlace.pin?.x !== point.x || editingPlace.pin?.y !== point.y)
    ? { id: editingPlace.id, name: editingPlace.name, ...point }
    : undefined;
  const placeAt = editing && editingPlace && !edit.busy
    ? ({ x, y }: Point) => setDraft({ id: editingPlace.id, x: String(x), y: String(y) })
    : undefined;
  const authorPlaces = editing && editor
    ? new Map(editor.locations.flatMap((place) => place.pin ? [[place.pin.id, place] as const] : []))
    : undefined;

  if (!model.configured && !editing) {
    return <div className="panel map-empty"><p className="muted">No map yet. Upload a map image to see who is where.</p>{controls}</div>;
  }

  const visible = (frame?.characters ?? []).filter(({ id }) => !filtered.includes(id));
  const selected = visible.find(({ id }) => id === selectedId);
  const placed = visible.filter(({ place }) => place);
  const unplaced = visible.filter(({ place }) => !place);
  const canvas = <MapCanvas key={model.image} model={model}
    places={authorPlaces ? [...authorPlaces.values()].flatMap((place) => place.pin ?? []) : frame?.places ?? []}
    settings={frame?.settings ?? []} characters={editing ? [] : visible} selected={selected?.id} onSelect={chooseCharacter} pin={pin} onPlace={placeAt}
    highlightedPlace={editing ? editingPlace?.pin?.id : visiblePinId} authorPlaces={authorPlaces}
    onSelectPlace={(id) => {
      if (authorPlaces) {
        const place = authorPlaces.get(id);
        if (place && !edit.busy) choosePlace(place);
      } else {
        select(undefined);
        selectPin(id);
      }
    }} onDropPlace={editing && !edit.busy ? savePlace : undefined} focusPoint={focusPoint} />;
  const authorSidebar = editing && editor && (
    <>
      {editingPlace && draft && (
        <MapPlaceCard key={editingPlace.id} place={editingPlace}>
          <PlaceDescriptionEditor place={editingPlace} chapters={model.frames} busy={edit.busy} save={saveDescription} />
          {edit.notice?.conflict && <>
            <p className="error" role="alert">{edit.notice.text}</p>
            <button type="button" className="map-control" disabled={edit.busy} onClick={edit.reload}>Refresh data</button>
          </>}
          <PlaceCoordinates draft={draft} busy={edit.busy} update={setDraft} save={savePlace} />
        </MapPlaceCard>
      )}
      <PlaceCatalog places={editor.locations} activeId={draft?.id} busy={edit.busy} select={choosePlace} />
    </>
  );
  if (!frame) {
    return <div className="map-view">{controls}<div className="map-layout">{canvas}<aside className="map-sidebar">{authorSidebar}</aside></div></div>;
  }

  return (
    <div className="map-view">
      {controls}
      <div className="map-view-heading">
        <div>
          <p className="eyebrow">Chapter {frame.number} of {model.frames.length}</p>
          <h3>{frame.title}</h3>
          {frame.settings.length > 0 && <p className="muted">{frame.settings.join(" · ")}</p>}
        </div>
        <div className="map-navigation">
          <button type="button" className="map-control" disabled={index === 0}
            onClick={() => onChapterChange(model.frames[index - 1].id)}>← Previous</button>
          <button type="button" className="map-control" disabled={index === model.frames.length - 1}
            onClick={() => onChapterChange(model.frames[index + 1].id)}>Next →</button>
        </div>
      </div>
      <nav className="map-chapter-strip" aria-label="Map chapters">
        {model.frames.map((chapter) => (
          <button type="button" key={chapter.id} className="map-control" aria-pressed={chapter.id === frame.id}
            aria-label={`Chapter ${chapter.number}`}
            onClick={() => onChapterChange(chapter.id)}>{chapter.number}</button>
        ))}
      </nav>
      <div className="map-layout">
        {canvas}
        <aside className="map-sidebar">
          {editing ? authorSidebar : <>
          {readingPlace ? <MapPlaceCard key={readingPlace.id} place={readingPlace} frame={frame} /> : (
            <section className="panel map-character-card" id="map-character-card" aria-label="Selected character" aria-live="polite">
              {selected ? <CharacterDetail character={selected} /> : <p className="muted">Select a place or character on the map to see details.</p>}
            </section>
          )}
          <section className="panel map-character-list" aria-label="Characters in view">
            {placed.length > 0 && (
              <>
                <h3>On the map</h3>
                <ul role="list">
                  {placed.map((character) => (
                    <li key={character.id}>
                      <button type="button" className="map-list-button" onClick={() => chooseCharacter(character.id)} aria-pressed={selected?.id === character.id}>
                        <span><i className="dot" style={{ background: character.look.color }} aria-hidden="true" />{character.name}</span><small>{character.status === "last-known" && "Last known · "}{character.place?.name}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {unplaced.length > 0 && (
              <>
                <h3>Not on the map</h3>
                <ul role="list">
                  {unplaced.map((character) => (
                    <li key={character.id}>
                      <button type="button" className="map-list-button" onClick={() => chooseCharacter(character.id)} aria-pressed={selected?.id === character.id}>
                        <span><i className="dot" style={{ background: character.look.color }} aria-hidden="true" />{character.name}</span><small>{character.placeName ?? "Location unknown"}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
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
          </>}
        </aside>
      </div>
    </div>
  );
}
