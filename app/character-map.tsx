"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { CharacterPosition, MapEditor, MapModel, Place } from "./map-data";
import { draftPoint, MapEditControls, type LocationDraft } from "./map-editor";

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

function MapCanvas({ model, places, settings, characters, selected, onSelect, pin, onPlace, highlightedPlace }: {
  model: MapModel;
  places: Place[];
  settings: string[];
  characters: CharacterPosition[];
  selected?: string;
  onSelect: (id: string) => void;
  pin?: Place;
  highlightedPlace?: string;
  onPlace?: (point: { x: number; y: number }) => void;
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

  function move(dx: number, dy: number, zoomDelta = 0) {
    setCamera((previous) => {
      const zoom = Math.max(1, Math.min(3, previous.zoom + zoomDelta));
      const limitX = Math.max(0, (baseWidth * zoom - size.width) / 2) + 32;
      const limitY = Math.max(0, (baseWidth * zoom / ratio - size.height) / 2) + 32;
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
    const box = terrain.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      onPlace({ x: Math.round(x * 10000) / 100, y: Math.round(y * 10000) / 100 });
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
        data-editing={Boolean(onPlace)}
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
          {width > 0 && places.map((place) => (
            <span className="map-place" key={place.id} data-current={place.id === highlightedPlace || activePlaces.has(place.id) || settings.includes(place.name)}
              data-highlighted={place.id === highlightedPlace}
              style={{ left: `${place.x}%`, top: `${place.y}%` }}>
              <span>{place.name}</span>
            </span>
          ))}
          {width > 0 && pin && (
            <span className="map-edit-pin" aria-label={`New position for ${pin.name}`}
              style={{ left: `${pin.x}%`, top: `${pin.y}%` }} />
          )}
          {width > 0 && placeMarkers(characters).map(({ character, place, offsetX, offsetY }) => (
            <button type="button" className="map-marker" key={`${character.id}:${character.status}`}
              data-status={character.status} style={{ left: `calc(${place.x}% + ${offsetX}px)`, top: `calc(${place.y}% + ${offsetY}px)` }}
              aria-pressed={selected === character.id} aria-controls="map-character-card"
              aria-label={`${character.name} · ${place.name} · ${statusLabel(character)}`}
              title={`${character.name} · ${statusLabel(character)}`}
              onClick={() => onSelect(character.id)}>
              {character.name.split(/\s+/)[0]}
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
      {character.place && <p>{character.place.name}</p>}
      <div className="timeline-links">
        <Link href={source.sceneId ? `/scenes/${source.sceneId}` : `/chapters/${source.chapterId}`}>
          Ch. {source.chapterNumber}{source.sceneTitle && ` · ${source.sceneTitle}`}
        </Link>
        <Link href={`/characters/${character.id}`}>Character sheet</Link>
      </div>
    </>
  );
}

export function CharacterMap({ model, editor, chapterId, onChapterChange, highlightedPlace }: {
  model: MapModel | null;
  editor?: MapEditor;
  chapterId?: string;
  highlightedPlace?: string;
  onChapterChange: (id: string) => void;
}) {
  const [filtered, setFiltered] = useState<string[]>([]);
  const [selectedId, select] = useState<string>();
  const [draft, setDraft] = useState<LocationDraft | null>(null);
  const index = Math.max(0, model?.frames.findIndex(({ id }) => id === chapterId) ?? 0);
  const frame = model?.frames[index];
  const editingPlace = editor?.locations.find(({ id }) => id === draft?.id);
  const point = draft && draftPoint(draft);
  const controls = editor
    ? <MapEditControls editor={editor} draft={draft} setDraft={setDraft} />
    : <p className="muted">Open a master JSON to upload a map or edit locations.</p>;
  const pin = editingPlace && point ? { ...editingPlace, ...point } : undefined;
  const placeAt = editingPlace
    ? ({ x, y }: { x: number; y: number }) => setDraft({ id: editingPlace.id, x: String(x), y: String(y) })
    : undefined;

  if (!model) {
    return <section className="map-view">{controls}<p className="panel muted">Upload a map image to get started.</p></section>;
  }
  if (!frame) {
    return (
      <section className="map-view">
        {controls}
        <MapCanvas key={model.image} model={model} places={editor?.locations ?? []} settings={[]} characters={[]} onSelect={select} pin={pin} onPlace={placeAt} highlightedPlace={highlightedPlace} />
      </section>
    );
  }

  const visible = frame.characters.filter(({ id }) => !filtered.includes(id));
  const selected = visible.find(({ id }) => id === selectedId);
  const placed = visible.filter(({ place }) => place);
  const unplaced = visible.filter(({ place }) => !place);

  return (
    <section className="map-view" aria-labelledby="map-heading">
      {controls}
      <div className="map-view-heading">
        <div>
          <p className="eyebrow">Chapter {frame.number} of {model.frames.length}</p>
          <h2 id="map-heading">{frame.title}</h2>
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
        <MapCanvas key={model.image} model={model} places={draft ? editor?.locations ?? frame.places : frame.places}
          settings={frame.settings} characters={visible} selected={selected?.id} onSelect={select} pin={pin} onPlace={placeAt} highlightedPlace={highlightedPlace} />
        <aside className="map-sidebar">
          <section className="panel map-character-card" id="map-character-card" aria-label="Selected character" aria-live="polite">
            {selected ? <CharacterDetail character={selected} /> : <p className="muted">Select a character to see their location and supporting scene.</p>}
          </section>
          <section className="panel map-character-list" aria-label="Characters in view">
            {placed.length > 0 && (
              <>
                <h3>On the map</h3>
                <ul role="list">
                  {placed.map((character) => (
                    <li key={character.id}>
                      <button type="button" className="map-list-button" onClick={() => select(character.id)} aria-pressed={selected?.id === character.id}>
                        <span>{character.name}</span><small>{character.status === "last-known" && "Last known · "}{character.place?.name}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {unplaced.length > 0 && (
              <>
                <h3>Location unknown</h3>
                <ul role="list">
                  {unplaced.map((character) => (
                    <li key={character.id}>
                      <button type="button" className="map-list-button" onClick={() => select(character.id)} aria-pressed={selected?.id === character.id}>{character.name}</button>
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
        </aside>
      </div>
    </section>
  );
}
