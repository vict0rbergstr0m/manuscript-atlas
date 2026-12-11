"use client";

import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { defaultReach, type CityMap, type World } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";
import type { CharacterPosition } from "../map-data";
import { GeneratedCity } from "./generated-city";
import { GeneratedMap } from "./generated-map";

export type Point = { x: number; y: number };
export const placeDragType = "application/x-atlas-place";
const homeCamera = { zoom: 1, x: 0, y: 0 };
/** The sheet is 1000 x 700. */
const ratio = 10 / 7;

export function startPlaceDrag(event: DragEvent, id: string) {
  event.dataTransfer.setData(placeDragType, id);
  event.dataTransfer.effectAllowed = "move";
}

/** A place that has a spot on the map, in percent of the sheet shown. A fixed one can be selected but not moved. */
export type Spot = { id: string; name: string; type: PlaceType; x: number; y: number; fixed?: boolean };
export type Standing = { character: CharacterPosition; x: number; y: number; placeName: string };

export function statusLabel(character: CharacterPosition) {
  if (character.status === "known") return "Known location";
  if (character.status === "last-known") return `Last known · Ch. ${character.source.chapterNumber}`;
  return "Location unknown";
}

/** Characters at the same spot fan out above it. */
function fan(standing: Standing[]) {
  const groups = new Map<string, Standing[]>();
  for (const item of standing) {
    const key = `${item.x},${item.y}`;
    groups.set(key, [...groups.get(key) ?? [], item]);
  }
  return [...groups.values()].flatMap((group) => group.map((item, index) => {
    const columns = Math.min(3, group.length), column = index % columns, row = Math.floor(index / columns);
    const onRight = item.x > 80, onLeft = item.x < 20;
    const offsetX = 52 * (onLeft ? column : onRight ? column - columns + 1 : column - (columns - 1) / 2);
    const offsetY = (item.y < 24 ? 1 : -1) * (31 + 52 * row);
    return { ...item, offsetX, offsetY };
  }));
}

export function MapCanvas({ world, city, widthKm, spots, standing, selectedCharacter, selected, reachDraft, editable, onSelectCharacter, onSelectPlace, onOpenPlace, onDropPlace }: {
  world: World;
  /** When given, this city is drawn instead of the world. */
  city?: CityMap;
  widthKm: number;
  spots: Spot[];
  standing: Standing[];
  selectedCharacter?: string;
  selected?: Spot & { reach?: number };
  /** The terrain reach being tried with the slider, in percent. */
  reachDraft?: number;
  editable: boolean;
  onSelectCharacter: (id: string) => void;
  onSelectPlace: (id: string) => void;
  onOpenPlace?: (id: string) => void;
  onDropPlace: (id: string, point: Point) => void;
}) {
  const [camera, setCamera] = useState(homeCamera);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [borders, setBorders] = useState(true);
  const [ghost, setGhost] = useState<Point & { id: string }>();
  const viewport = useRef<HTMLDivElement>(null);
  const terrain = useRef<HTMLDivElement>(null);
  const pan = useRef<{ id: number; x: number; y: number } | null>(null);
  const grab = useRef<{ id: string; pointer: number; x: number; y: number; moved: boolean; fixed?: boolean } | null>(null);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const baseWidth = Math.max(0, Math.min(size.width - 56, (size.height - 64) * ratio));
  const width = baseWidth * camera.zoom;
  const height = width / ratio;

  function move(dx: number, dy: number, zoomDelta = 0) {
    setCamera((previous) => {
      const zoom = Math.max(1, Math.min(3, previous.zoom + zoomDelta));
      const limitX = Math.max(32, baseWidth * zoom / 2), limitY = Math.max(32, baseWidth * zoom / ratio / 2);
      return {
        zoom,
        x: Math.max(-limitX, Math.min(limitX, previous.x + dx)),
        y: Math.max(-limitY, Math.min(limitY, previous.y + dy)),
      };
    });
  }

  /** Percent of the sheet under the pointer; `clamp` keeps a point that is just outside on the edge. */
  function pointAt(clientX: number, clientY: number, clamp = false): Point | undefined {
    const box = terrain.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    let x = (clientX - box.left) / box.width, y = (clientY - box.top) / box.height;
    if (!clamp && (x < 0 || x > 1 || y < 0 || y > 1)) return;
    x = Math.max(0, Math.min(1, x));
    y = Math.max(0, Math.min(1, y));
    return { x: Math.round(x * 10000) / 100, y: Math.round(y * 10000) / 100 };
  }

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function dragPan(event: PointerEvent<HTMLDivElement>) {
    const previous = pan.current;
    if (!previous || previous.id !== event.pointerId) return;
    const dx = event.clientX - previous.x, dy = event.clientY - previous.y;
    if (!dx && !dy) return;
    move(dx, dy);
    pan.current = { id: previous.id, x: event.clientX, y: event.clientY };
  }

  // A place is picked up with the pointer: a short press selects it, a longer drag moves it and saves on release.
  function pick(event: PointerEvent<SVGElement>, id: string, fixed?: boolean) {
    if (event.button !== 0) return;
    event.stopPropagation();
    grab.current = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false, fixed };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function carry(event: PointerEvent<SVGElement>) {
    const held = grab.current;
    if (!held || held.pointer !== event.pointerId || !editable || held.fixed) return;
    if (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < 5) return;
    held.moved = true;
    const point = pointAt(event.clientX, event.clientY, true);
    if (point) setGhost({ id: held.id, ...point });
  }

  function drop(event: PointerEvent<SVGElement>) {
    const held = grab.current;
    grab.current = null;
    setGhost(undefined);
    if (!held || held.pointer !== event.pointerId) return;
    if (!held.moved) return onSelectPlace(held.id);
    const point = pointAt(event.clientX, event.clientY);
    if (point) onDropPlace(held.id, point);
  }

  const reachDefault = selected && defaultReach[selected.type as keyof typeof defaultReach];
  const reachPx = reachDefault === undefined ? 0 : (reachDraft ?? selected?.reach ?? reachDefault) * 10;

  return (
    <div className="map-board">
      <div className="map-board-tools" aria-label="Map controls" role="group">
        {!city && world.territories.length > 0 && <button type="button" className="map-control" aria-pressed={borders} onClick={() => setBorders(!borders)}>Borders</button>}
        <button type="button" className="map-control" aria-label="Zoom out" disabled={camera.zoom <= 1} onClick={() => move(0, 0, -0.5)}>−</button>
        <button type="button" className="map-control" aria-label="Zoom in" disabled={camera.zoom >= 3} onClick={() => move(0, 0, 0.5)}>+</button>
        <button type="button" className="map-control" onClick={() => setCamera(homeCamera)}>Reset map</button>
      </div>
      <div className="map-window" ref={viewport} role="region" aria-label="Map. Use the arrow keys to pan." tabIndex={0}
        data-zoomed={camera.zoom > 1 || undefined}
        onDragOver={(event) => {
          if (!editable || !event.dataTransfer.types.includes(placeDragType)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          const id = event.dataTransfer.getData(placeDragType);
          if (!editable || !id) return;
          event.preventDefault();
          const point = pointAt(event.clientX, event.clientY);
          if (point) onDropPlace(id, point);
        }}
        onPointerDown={startPan} onPointerMove={dragPan} onPointerUp={() => { pan.current = null; }}
        onLostPointerCapture={() => { pan.current = null; }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const movement = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key];
          if (movement) {
            event.preventDefault();
            move(movement[0], movement[1]);
          }
        }}>
        <div className="map-terrain" ref={terrain} data-editing={editable}
          style={{ width, height, left: (size.width - width) / 2 + camera.x, top: (size.height - height) / 2 + camera.y }}>
          {width > 0 && (() => {
            const overlay = <>
              {selected && <circle className="sel" cx={selected.x * 10} cy={selected.y * 7} r="15" />}
              {reachPx > 0 && selected && <circle className="rad" cx={selected.x * 10} cy={selected.y * 7} r={reachPx} />}
              {spots.map(({ id, name, type, x, y, fixed }) => (
                <g key={id}>
                  {(type === "building" || type === "room") && !city && <circle className="handle-dot" cx={x * 10} cy={y * 7} r="3.5" />}
                  {(type === "realm" || type === "region") && (editable || id === selected?.id) && (
                    <use className="crown" data-selected={id === selected?.id || undefined} href={`#g-${type}`} transform={`translate(${x * 10} ${y * 7}) scale(1.3)`} />
                  )}
                  <circle className="handle" cx={x * 10} cy={y * 7} r="12" onPointerDown={(event) => pick(event, id, fixed)}
                    onPointerMove={carry} onPointerUp={drop} onDoubleClick={() => onOpenPlace?.(id)}
                    onLostPointerCapture={() => { grab.current = null; setGhost(undefined); }}>
                    <title>{name}</title>
                  </circle>
                </g>
              ))}
              {ghost && <circle className="ghost" cx={ghost.x * 10} cy={ghost.y * 7} r="10" />}
            </>;
            return city
              ? <GeneratedCity city={city} widthKm={widthKm} role="img" aria-label="Generated city map">{overlay}</GeneratedCity>
              : <GeneratedMap world={world} widthKm={widthKm} borders={borders} role="img" aria-label="Generated map">{overlay}</GeneratedMap>;
          })()}
          {width > 0 && fan(standing).map(({ character, x, y, placeName, offsetX, offsetY }) => (
            <button type="button" className="map-marker" key={`${character.id}:${character.status}`}
              data-status={character.status} data-portrait={character.look.portrait ? "" : undefined}
              style={{ left: `calc(${x}% + ${offsetX}px)`, top: `calc(${y}% + ${offsetY}px)`, background: character.look.color, color: character.look.ink }}
              aria-pressed={selectedCharacter === character.id} aria-controls="map-character-card"
              aria-label={`${character.name} · ${placeName} · ${statusLabel(character)}`}
              title={`${character.name} · ${statusLabel(character)}`}
              onClick={() => onSelectCharacter(character.id)}>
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
    </div>
  );
}
