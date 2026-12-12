"use client";

import Link from "next/link";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent } from "react";
import { cull, defaultReach, iconScale, labelScale, opacityAt, rankOf, scaleBar, thresholds, type Candidate, type CityMap, type World } from "../../lib/map-gen";
import type { FeatureType, PlaceType } from "../../lib/schema/place-types";
import type { CharacterPosition } from "../map-data";
import { LIFT, layoutClusters, OPEN_ZOOM, type Cluster, type Dot, type Member } from "./character-clusters";
import { GeneratedCity } from "./generated-city";
import { GeneratedMap } from "./generated-map";
import { Compass, curve } from "./sheet";

export type Point = { x: number; y: number };
export const placeDragType = "application/x-atlas-place";
/** A tile of the "Unnamed features" tray: the type to add. */
export const featureDragType = "application/x-atlas-feature";
export const MIN_ZOOM = 0.5, MAX_ZOOM = 12;
const noBlobs: { x: number; y: number; r: number }[] = [];
type Camera = { zoom: number; x: number; y: number };
const homeCamera: Camera = { zoom: 1, x: 0, y: 0 };

export function loadIconSize(storage: Pick<Storage, "getItem" | "removeItem">) {
  const stored = storage.getItem("atlas-map-icon-size");
  if (stored === null) return 100;
  const value = Number(stored);
  if (Number.isInteger(value) && value >= 25 && value <= 200 && value % 5 === 0) return value;
  console.warn("Discarding an invalid saved map icon size; using 100%.");
  storage.removeItem("atlas-map-icon-size");
  return 100;
}

export function startPlaceDrag(event: DragEvent, id: string) {
  event.dataTransfer.setData(placeDragType, id);
  event.dataTransfer.effectAllowed = "move";
}

export function startFeatureDrag(event: DragEvent, type: FeatureType) {
  event.dataTransfer.setData(featureDragType, type);
  event.dataTransfer.effectAllowed = "copy";
}

/** A place that has a spot on the map, in percent of the sheet shown. A fixed one can be selected but not moved. */
export type Spot = { id: string; name: string; type: PlaceType; x: number; y: number; fixed?: boolean; /** An unnamed feature. */ unnamed?: boolean; /** A deterministic suggested position, not pinned yet. */ auto?: boolean };
export type Standing = { character: CharacterPosition; x: number; y: number; placeName: string; /** The place the dot stands at, which may hold the character's own. */ spotName: string };

export function statusLabel(character: CharacterPosition) {
  if (character.status === "known") return "Known location";
  if (character.status === "last-known") return `Last known · Ch. ${character.source.chapterNumber}`;
  return "Location unknown";
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const stop = (event: PointerEvent) => event.stopPropagation();
const none: never[] = [];
/** Handles of places that are not terrain, which have no reach, grow with the icons. */
const handleOf = (type: PlaceType, handle: number, symbolScale: number) => type in defaultReach ? handle : handle * Math.max(1, symbolScale);

// The overlay's layers are memoised, with stable props, so a drag or a click redraws only what it changes.
type SpotHandlers = {
  pick: (event: PointerEvent<SVGElement>, id: string, fixed?: boolean) => void;
  carry: (event: PointerEvent<SVGElement>) => void;
  drop: (event: PointerEvent<SVGElement>) => void;
  open: (id: string) => void;
  lost: () => void;
};

const RoadHits = memo(function RoadHits({ roads, selectedRoad, onSelect }: { roads: { roadId: string; d: string }[]; selectedRoad?: string; onSelect: (id: string) => void }) {
  return roads.map(({ roadId, d }) => (
    <g key={roadId}>
      {selectedRoad === roadId && <path className="road-sel" d={d} />}
      <path className="road-hit" d={d} onPointerDown={stop} onClick={() => onSelect(roadId)} />
    </g>
  ));
});

const SpotHandles = memo(function SpotHandles({ spots, visible, city, editable, selectedId, selectedIds, handle, symbolScale, kx, ky, on }: {
  spots: Spot[]; visible: Set<string>; city: boolean; editable: boolean; selectedId?: string; selectedIds?: Set<string>;
  handle: number; symbolScale: number; kx: number; ky: number; on: SpotHandlers;
}) {
  return spots.map(({ id, name, type, x, y, fixed, unnamed, auto }) => (
    <g key={id}>
      {visible.has(id) && ((type === "building" || type === "room") && !city || (unnamed && type in defaultReach)) && <circle className="handle-dot" cx={x * kx} cy={y * ky} r={Math.min(3.5, handle / 3)} />}
      {(type === "realm" || type === "region") && (editable || id === selectedId) && (
        <g transform={`translate(${x * kx} ${y * ky}) scale(1.3)`}>
          <use className="crown place-icon" data-selected={id === selectedId || undefined} href={`#g-${type}`} />
        </g>
      )}
      {selectedIds?.has(id) && <circle className="multi-selected" cx={x * kx} cy={y * ky} r={handleOf(type, handle, symbolScale) * 1.45} />}
      {visible.has(id) && <circle className={`handle${auto ? " auto" : ""}`} cx={x * kx} cy={y * ky} r={handleOf(type, handle, symbolScale)} onPointerDown={(event) => on.pick(event, id, fixed)}
        onPointerMove={on.carry} onPointerUp={on.drop} onDoubleClick={() => on.open(id)} onLostPointerCapture={on.lost}>
        <title>{name}</title>
      </circle>}
    </g>
  ));
});

type Layout = { dots: Dot<Member & Standing>[]; clusters: Cluster<Member & Standing>[]; zoomed: boolean };

const CharacterMarkers = memo(function CharacterMarkers({ layout, selectedCharacter, onSelect, onToggle }: { layout: Layout; selectedCharacter?: string; onSelect: (id: string) => void; onToggle: (id: string, byKeyboard: boolean) => void }) {
  return <>
    {layout.dots.map(({ item: { character, x, y, placeName }, cluster, offsetX, offsetY, z, shown, folded }) => (
      <button type="button" className="map-marker" key={`${character.id}:${character.status}`}
        data-status={character.status} data-portrait={character.look.portrait ? "" : undefined} data-cluster={cluster} data-hidden={!shown || undefined}
        style={{ left: `${x}%`, top: `${y}%`, transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`, "--z": z, background: character.look.color, color: character.look.ink } as CSSProperties}
        tabIndex={shown && !folded ? undefined : -1} aria-hidden={shown && !folded ? undefined : true}
        aria-pressed={selectedCharacter === character.id} aria-controls="map-character-card"
        aria-label={`${character.name} · ${placeName} · ${statusLabel(character)}`}
        title={`${character.name} · ${statusLabel(character)}`}
        onClick={() => onSelect(character.id)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file served by the app */}
        {character.look.portrait ? <img src={character.look.portrait} alt="" draggable={false} /> : <span>{character.short}</span>}
      </button>
    ))}
    {layout.clusters.filter(({ items, open }) => items.length > 1 && (open ? !layout.zoomed : true)).map(({ id, x, y, items, open, width, badge }) => (
      <button type="button" className="map-cluster" key={id} data-cluster={id} data-open={open || undefined}
        style={{ left: `${x}%`, top: `${y}%`, width: open ? undefined : width, transform: `translate(-50%, -50%) translateY(${open ? 0 : -LIFT}px)` }}
        aria-expanded={open}
        aria-label={`${open ? "Close" : "Open"} ${items.length} characters at ${items[0].spotName || "this place"}`}
        onClick={(event) => onToggle(id, event.detail === 0)}>
        {badge > 0 && !open && <span className="map-cluster-badge" aria-hidden="true">+{badge}</span>}
      </button>
    ))}
  </>;
});

export function MapCanvas({ world, city, widthKm, spots, standing, selectedCharacter, openCluster, selected, selectedRoad, reachDraft, blobs = noBlobs, zone, onCarry, editable, roadMode, roadFrom, focus, selectedIds, selectionMode, openCityHref, onSelectionMode, onToggleSelection, onSelectionBox, onSelectCharacter, onOpenCluster, onSelectPlace, onSelectRoad, onRoadMode, onPickRoadEnd, onMoveBlob, onOpenPlace, onLeaveCity, onReset, onDropPlace, onDropFeature }: {
  world: World;
  /** When given, this city is drawn instead of the world. */
  city?: CityMap;
  widthKm: number;
  spots: Spot[];
  standing: Standing[];
  selectedCharacter?: string;
  /** The cluster of characters (see `clusterKey`) the reader opened. */
  openCluster?: string;
  selected?: Spot & { reach?: number };
  /** The road (by the ID the author's file gives it) that is selected. */
  selectedRoad?: string;
  /** While a place is dragged: the ground that meets its conditions, as a path in sheet px. */
  zone?: string;
  /** The place being dragged with the pointer, or none once it is let go. */
  onCarry?: (id?: string) => void;
  /** The terrain reach being tried with the slider, in percent. */
  reachDraft?: number;
  /** The extra blobs of the selected place: spot in percent of the sheet shown, reach in sheet px. Drag handles show only when editable. */
  blobs?: { x: number; y: number; r: number }[];
  editable: boolean;
  /** In road mode a click picks an end of a road, and nothing is dragged. */
  roadMode?: boolean;
  roadFrom?: string;
  /** Centres the view on this point (percent of the sheet shown) whenever `at` changes. */
  focus?: Point & { at: number };
  selectedIds?: Set<string>;
  selectionMode?: boolean;
  openCityHref?: string;
  onSelectionMode?: (on: boolean) => void;
  onToggleSelection?: (id: string) => void;
  onSelectionBox?: (ids: string[]) => void;
  onSelectCharacter: (id: string) => void;
  onOpenCluster?: (id?: string) => void;
  onSelectPlace: (id: string) => void;
  onSelectRoad?: (id: string) => void;
  onRoadMode?: (on: boolean) => void;
  onPickRoadEnd?: (id: string) => void;
  /** A blob was dropped at a point (percent of the sheet shown). */
  onMoveBlob?: (index: number, point: Point) => void;
  onOpenPlace?: (id: string) => void;
  /** Back from a city to the world map. */
  onLeaveCity?: () => void;
  onReset?: () => void;
  onDropPlace: (id: string, point: Point) => void;
  onDropFeature?: (type: FeatureType, point: Point) => void;
}) {
  const [camera, setCamera] = useState(homeCamera);
  /** Where the view is heading. While it is wheeled, pinched or dragged only a CSS transform follows it; the size and position are committed to `camera` once it settles. */
  const target = useRef(homeCamera);
  const gesture = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [borders, setBorders] = useState(true);
  // Whether characters stand on the map is remembered on this computer.
  const [people, setPeople] = useState(true);
  useEffect(() => { if (localStorage.getItem("atlas-map-characters") === "off") setPeople(false); }, []);
  const showPeople = (on: boolean) => { setPeople(on); if (!on) onOpenCluster?.(undefined); localStorage.setItem("atlas-map-characters", on ? "on" : "off"); };
  const [iconSize, setIconSize] = useState(100);
  useEffect(() => { setIconSize(loadIconSize(localStorage)); }, []);
  function sizeIcons(value: number) {
    setIconSize(value);
    localStorage.setItem("atlas-map-icon-size", String(value));
  }
  const [ghost, setGhost] = useState<Point & { id: string }>();
  const viewport = useRef<HTMLDivElement>(null);
  const terrain = useRef<HTMLDivElement>(null);
  const pan = useRef<{ id: number; x: number; y: number } | null>(null);
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; x: number; y: number } | null>(null);
  const [blobGhost, setBlobGhost] = useState<Point & { index: number }>();
  const blobGrab = useRef<{ index: number; pointer: number; x: number; y: number; moved: boolean } | null>(null);
  const grab = useRef<{ id: string; pointer: number; x: number; y: number; moved: boolean; fixed?: boolean } | null>(null);
  const [selectionBox, setSelectionBox] = useState<{ x: number; y: number; width: number; height: number }>();
  const boxGrab = useRef<{ pointer: number; start: Point } | null>(null);

  const sheet = city ?? world, ratio = sheet.width / sheet.height;
  const baseWidth = Math.max(0, Math.min(size.width - 56, (size.height - 64) * ratio));
  const width = baseWidth * camera.zoom;
  const height = width / ratio;
  // The zoom and wheel handlers read the latest layout from here, as they live outside the render.
  const live = useRef({ baseWidth, size, ratio, camera });
  live.current = { baseWidth, size, ratio, camera };

  /** Shows `target` as a transform of the terrain as last laid out. */
  const paint = () => {
    const element = terrain.current, { baseWidth: base, size: box, ratio: shape, camera: laid } = live.current, to = target.current;
    if (!element) return;
    if (!base || (to.zoom === laid.zoom && to.x === laid.x && to.y === laid.y)) {
      element.style.transform = element.style.willChange = "";
      return;
    }
    const w0 = base * laid.zoom, w1 = base * to.zoom, k = w1 / w0;
    const dx = (box.width - w1) / 2 + to.x - ((box.width - w0) / 2 + laid.x), dy = (box.height - w1 / shape) / 2 + to.y - ((box.height - w0 / shape) / 2 + laid.y);
    element.style.transform = `translate(${dx}px, ${dy}px) scale(${k})`;
    element.style.willChange = "transform";
  };
  /** Moves the view. `now` commits it at once; otherwise it waits for the gesture to settle. */
  const aim = (next: Camera | ((previous: Camera) => Camera), now = false) => {
    target.current = typeof next === "function" ? next(target.current) : next;
    clearTimeout(gesture.current);
    if (now) { gesture.current = undefined; setCamera(target.current); }
    else gesture.current = setTimeout(() => { gesture.current = undefined; setCamera(target.current); }, 120);
    paint();
  };
  // A new layout replaces the transform that stood in for it.
  useLayoutEffect(paint, [camera, size, baseWidth]); // eslint-disable-line react-hooks/exhaustive-deps -- paint reads refs
  useEffect(() => () => clearTimeout(gesture.current), []);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Keeps some of the sheet in view. */
  const limit = ({ zoom, x, y }: Camera): Camera => {
    const { baseWidth: base, ratio: shape } = live.current, limitX = Math.max(32, base * zoom / 2), limitY = Math.max(32, base * zoom / shape / 2);
    return { zoom, x: clamp(x, -limitX, limitX), y: clamp(y, -limitY, limitY) };
  };
  /** Scales the view by `factor`, keeping the sheet point under (px, py), in the window's pixels, where it is. */
  const zoomed = (previous: Camera, factor: number, px: number, py: number): Camera => {
    const { baseWidth: base, size: box, ratio: shape } = live.current, zoom = clamp(previous.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (zoom === previous.zoom) return previous;
    const w0 = base * previous.zoom, h0 = w0 / shape, w1 = base * zoom, h1 = w1 / shape;
    const u = (px - ((box.width - w0) / 2 + previous.x)) / w0, v = (py - ((box.height - h0) / 2 + previous.y)) / h0;
    return limit({ zoom, x: px - u * w1 - (box.width - w1) / 2, y: py - v * h1 - (box.height - h1) / 2 });
  };

  function move(dx: number, dy: number) {
    aim((previous) => limit({ ...previous, x: previous.x + dx, y: previous.y + dy }));
  }
  function zoomBy(factor: number) {
    aim((previous) => zoomed(previous, factor, live.current.size.width / 2, live.current.size.height / 2), true);
  }

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect(), lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
      // A trackpad pinch arrives as a wheel with ctrl held and small steps.
      const factor = Math.exp(-clamp(event.deltaY * lines, -120, 120) * (event.ctrlKey ? 0.01 : 0.0018));
      aim((previous) => zoomed(previous, factor, event.clientX - box.left, event.clientY - box.top));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
    // zoomed only reads refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const carrying = ghost?.id;
  useEffect(() => { onCarry?.(carrying); }, [carrying]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focus) return;
    aim((previous) => {
      const { baseWidth: base, ratio: shape } = live.current, zoom = Math.max(previous.zoom, 2), w = base * zoom, h = w / shape;
      return limit({ zoom, x: w * (0.5 - focus.x / 100), y: h * (0.5 - focus.y / 100) });
    }, true);
    // only a new request moves the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.at]);

  /** Percent of the sheet under the pointer; `clamp` keeps a point that is just outside on the edge. */
  function pointAt(clientX: number, clientY: number, keep = false): Point | undefined {
    const box = terrain.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    let x = (clientX - box.left) / box.width, y = (clientY - box.top) / box.height;
    if (!keep && (x < 0 || x > 1 || y < 0 || y > 1)) return;
    x = clamp(x, 0, 1);
    y = clamp(y, 0, 1);
    return { x: +(x * 100).toFixed(8), y: +(y * 100).toFixed(8) };
  }

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    if (openCluster) onOpenCluster?.(undefined);
    if (editable && (selectionMode || event.shiftKey)) {
      const point = pointAt(event.clientX, event.clientY);
      if (!point) return;
      boxGrab.current = { pointer: event.pointerId, start: point };
      setSelectionBox({ x: point.x, y: point.y, width: 0, height: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    const [a, b] = [...touches.current.values()];
    if (b) {
      pan.current = null;
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    } else pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function dragPan(event: PointerEvent<HTMLDivElement>) {
    if (boxGrab.current?.pointer === event.pointerId) {
      const point = pointAt(event.clientX, event.clientY);
      if (!point) return;
      const start = boxGrab.current.start;
      setSelectionBox({ x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) });
      return;
    }
    if (!touches.current.has(event.pointerId)) return;
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const start = pinch.current, [a, b] = [...touches.current.values()];
    if (start && b) {
      const box = event.currentTarget.getBoundingClientRect(), distance = Math.hypot(a.x - b.x, a.y - b.y) || 1, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      const factor = distance / start.distance, dx = x - start.x, dy = y - start.y;
      pinch.current = { distance, x, y };
      aim((previous) => { const next = zoomed(previous, factor, x - box.left, y - box.top); return limit({ ...next, x: next.x + dx, y: next.y + dy }); });
      return;
    }
    const previous = pan.current;
    if (!previous || previous.id !== event.pointerId) return;
    const dx = event.clientX - previous.x, dy = event.clientY - previous.y;
    if (!dx && !dy) return;
    move(dx, dy);
    pan.current = { id: previous.id, x: event.clientX, y: event.clientY };
  }

  function letGo(event: PointerEvent<HTMLDivElement>) {
    if (boxGrab.current?.pointer === event.pointerId) {
      const box = selectionBox;
      boxGrab.current = null;
      setSelectionBox(undefined);
      if (box) {
        const ids = spots.filter((spot) => spot.x >= box.x && spot.x <= box.x + box.width && spot.y >= box.y && spot.y <= box.y + box.height).map((spot) => spot.id);
        onSelectionBox?.(ids);
      }
      return;
    }
    touches.current.delete(event.pointerId);
    pinch.current = null;
    // A finger left on the map carries on as a pan from where it is.
    const [rest] = [...touches.current];
    pan.current = rest ? { id: rest[0], ...rest[1] } : null;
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
    if (!held || held.pointer !== event.pointerId || !editable || held.fixed || roadMode) return;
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
    if (!held.moved) {
      if (roadMode) return onPickRoadEnd?.(held.id);
      if (event.shiftKey) return onToggleSelection?.(held.id);
      return onSelectPlace(held.id);
    }
    const point = pointAt(event.clientX, event.clientY);
    if (point) onDropPlace(held.id, point);
  }

  // An extra blob is dragged like a marker and saved on release.
  function pickBlob(event: PointerEvent<SVGElement>, index: number) {
    if (event.button !== 0 || !editable) return;
    event.stopPropagation();
    blobGrab.current = { index, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function carryBlob(event: PointerEvent<SVGElement>) {
    const held = blobGrab.current;
    if (!held || held.pointer !== event.pointerId) return;
    if (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < 3) return;
    held.moved = true;
    const point = pointAt(event.clientX, event.clientY, true);
    if (point) setBlobGhost({ index: held.index, ...point });
  }
  function dropBlob(event: PointerEvent<SVGElement>) {
    const held = blobGrab.current;
    blobGrab.current = null;
    setBlobGhost(undefined);
    if (!held || held.pointer !== event.pointerId || !held.moved) return;
    const point = pointAt(event.clientX, event.clientY, true);
    if (point) onMoveBlob?.(held.index, point);
  }

  const reachDefault = selected && defaultReach[selected.type as keyof typeof defaultReach];
  const reachPx = reachDefault === undefined ? 0 : (reachDraft ?? selected?.reach ?? reachDefault) * 10;
  // Screen pixels per sheet pixel. Handles shrink as the map grows.
  const scale = width / sheet.width, handle = clamp(10 / (scale || 1), 5, 12);
  const symbolScale = iconScale(camera.zoom, iconSize);
  const iconHandle = (type: PlaceType) => handleOf(type, handle, symbolScale);
  // Detail by rank: what each rank shows at this zoom goes to the stylesheet as variables, so the drawn sheet is not redrawn.
  const view = city ? "city" : "world";
  const mins = useMemo(() => thresholds(view, Object.values(sheet.ranks)), [view, sheet]);
  const rankOpacity = (rank: number) => opacityAt(mins[Math.min(rank, mins.length - 1)], scale);
  const picked = selectedRoad && !city ? world.roads.find(({ roadId }) => roadId === selectedRoad) : undefined;
  const always = useMemo(() => {
    const ids = new Set<string>();
    for (const id of [selected?.id, roadFrom, ghost?.id]) if (id) ids.add(id);
    if (picked) { ids.add(picked.fromId); ids.add(picked.toId); }
    return ids;
  }, [selected?.id, roadFrom, ghost?.id, picked]);
  const alwaysKey = [...always].sort().join("\n");
  const detailStyle = { "--lz": labelScale(camera.zoom), "--map-icon-scale": symbolScale, ...Object.fromEntries(mins.map((_, rank) => [`--o${rank}`, rankOpacity(rank)])) } as CSSProperties;
  /** Handles of places whose rank has not shown yet are left out. */
  const visible = useMemo(() => {
    const ids = new Set<string>();
    for (const { id, type, unnamed } of spots) if (always.has(id) || opacityAt(mins[Math.min(sheet.ranks[id] ?? rankOf(type, 0, unnamed, view), mins.length - 1)], scale) > 0) ids.add(id);
    return ids;
  }, [spots, always, mins, scale, sheet, view]);
  // Labels that overlap hide the lower rank. This reads the drawn labels, so it waits for the view to settle; what always shows is marked at once.
  const latest = useRef({ scale, mins, always, sheet, borders, size, camera, symbolScale });
  latest.current = { scale, mins, always, sheet, borders, size, camera, symbolScale };
  const settled = useRef<{ sheet: unknown; key: string }>(undefined);
  const settle = () => {
    // Mid-gesture the terrain is only transformed, so what is measured would not match the scale.
    if (gesture.current !== undefined) return;
    const root = terrain.current, frame = viewport.current?.getBoundingClientRect();
    if (!root || !frame) return;
    const { scale: now, mins: floors, always: keep, sheet: drawn, borders: tinted, size: box, camera: seen, symbolScale: icons } = latest.current;
    // Nothing that changes the labels or where they are on screen: the last culling still holds.
    const key = [now, seen.x, seen.y, box.width, box.height, tinted, icons, [...keep].sort().join("\n")].join("|");
    if (settled.current?.sheet === drawn && settled.current.key === key) return;
    settled.current = { sheet: drawn, key };
    const elements = [...root.querySelectorAll<SVGElement>("[data-id]")];
    for (const element of elements) {
      const force = keep.has(element.dataset.id!);
      if (element.hasAttribute("data-force") !== force) element.toggleAttribute("data-force", force);
    }
    // All the reads come together, before the writes below, so the layout is worked out once. The marks only change opacity, so they do not move a box.
    const items: Candidate[] = [], labels: [SVGElement, string][] = [];
    for (const element of elements) {
      if (!element.classList.contains("lbl")) continue;
      const id = element.dataset.id!, rank = Number(element.dataset.rank), label = `${id}#${labels.length}`;
      labels.push([element, label]);
      if (!keep.has(id) && floors[Math.min(rank, floors.length - 1)] > now) continue;
      const { left, right, top, bottom } = element.getBoundingClientRect();
      if (right < frame.left || left > frame.right || bottom < frame.top || top > frame.bottom) continue;
      items.push({ id: label, rank, box: { x0: left, y0: top, x1: right, y1: bottom }, force: keep.has(id) });
    }
    const hidden = cull(items);
    for (const [element, label] of labels) if (element.hasAttribute("data-cull") !== hidden.has(label)) element.toggleAttribute("data-cull", hidden.has(label));
  };
  useEffect(settle, [sheet, borders, alwaysKey]); // eslint-disable-line react-hooks/exhaustive-deps -- reads the latest from refs
  useEffect(() => {
    const timer = setTimeout(settle, 200);
    return () => clearTimeout(timer);
  }, [camera, size]); // eslint-disable-line react-hooks/exhaustive-deps
  // The memoised layers get handlers that never change and call the latest ones from here.
  const handlers = useRef({ pick, carry, drop, onOpenPlace, onSelectRoad, onSelectCharacter, onOpenCluster, openCluster });
  handlers.current = { pick, carry, drop, onOpenPlace, onSelectRoad, onSelectCharacter, onOpenCluster, openCluster };
  const on = useMemo<SpotHandlers>(() => ({
    pick: (event, id, fixed) => handlers.current.pick(event, id, fixed),
    carry: (event) => handlers.current.carry(event),
    drop: (event) => handlers.current.drop(event),
    open: (id) => handlers.current.onOpenPlace?.(id),
    lost: () => { grab.current = null; setGhost(undefined); },
  }), []);
  const selectRoad = useCallback((id: string) => handlers.current.onSelectRoad?.(id), []);
  const selectCharacter = useCallback((id: string) => handlers.current.onSelectCharacter(id), []);
  const roadPaths = useMemo(() => world.roads.flatMap(({ points, roadId, junctionIndex }) => roadId ? [{ roadId, d: curve.road(points, junctionIndex) }] : []), [world]);
  // Every cluster is open once the view is close enough; the camera only commits when a gesture settles, so this changes then.
  const zoomedIn = camera.zoom >= OPEN_ZOOM;
  const layout = useMemo(() => layoutClusters(standing.map((item) => ({ ...item, id: item.character.id, name: item.character.name, status: item.character.status })), { openId: openCluster, zoomed: zoomedIn }), [standing, openCluster, zoomedIn]);
  /** A keyboard open moves focus to the first dot of the cluster. */
  const focusDots = useRef(false);
  const toggleCluster = useCallback((id: string, byKeyboard: boolean) => {
    const open = handlers.current.openCluster === id;
    focusDots.current = !open && byKeyboard;
    handlers.current.onOpenCluster?.(open ? undefined : id);
  }, []);
  const markers = (cluster: string) => [...terrain.current?.querySelectorAll<HTMLElement>("[data-cluster]") ?? []].filter((element) => element.dataset.cluster === cluster);
  useEffect(() => {
    if (!openCluster) return;
    if (focusDots.current) markers(openCluster).find((element) => element.classList.contains("map-marker") && element.tabIndex === 0)?.focus();
    focusDots.current = false;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const inside = markers(openCluster).includes(document.activeElement as HTMLElement);
      onOpenCluster?.(undefined);
      if (inside) markers(openCluster).find((element) => element.classList.contains("map-cluster"))?.focus();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [openCluster]); // eslint-disable-line react-hooks/exhaustive-deps
  const kx = sheet.width / 100, ky = sheet.height / 100;
  const bar = width > 0 ? scaleBar(widthKm / (city?.zoom ?? 1) / sheet.width / scale) : undefined;
  const startOf = roadFrom ? spots.find(({ id }) => id === roadFrom) : undefined;
  const canDropFeatures = editable && !city && Boolean(onDropFeature);

  return (
    <div className="map-board">
      <div className="map-board-tools" aria-label="Map controls" role="group">
        {city && onLeaveCity && <button type="button" className="map-control" data-primary onClick={onLeaveCity}>← World map</button>}
        {openCityHref && <Link className="map-control" data-primary href={openCityHref}>Open city map</Link>}
        {!city && world.territories.length > 0 && <button type="button" className="map-control" aria-pressed={borders} onClick={() => setBorders(!borders)}>Borders</button>}
        {standing.length > 0 && <button type="button" className="map-control" aria-pressed={people} onClick={() => showPeople(!people)}>Characters</button>}
        {editable && !city && onRoadMode && <button type="button" className="map-control" aria-pressed={roadMode} onClick={() => onRoadMode(!roadMode)}>Road</button>}
        {editable && onSelectionMode && <button type="button" className="map-control" aria-pressed={selectionMode} onClick={() => onSelectionMode(!selectionMode)}>Select</button>}
        <label className="map-icon-size">Icon size
          <input type="range" aria-label="Icon size" min="25" max="200" step="5" value={iconSize}
            aria-valuetext={`${iconSize}% of default size`} onChange={(event) => sizeIcons(Number(event.currentTarget.value))} />
          <output aria-hidden="true">{iconSize}%</output>
        </label>
        <button type="button" className="map-control" aria-label="Zoom out" disabled={camera.zoom <= MIN_ZOOM} onClick={() => zoomBy(1 / 1.5)}>−</button>
        <button type="button" className="map-control" aria-label="Zoom in" disabled={camera.zoom >= MAX_ZOOM} onClick={() => zoomBy(1.5)}>+</button>
        <button type="button" className="map-control" onClick={() => { aim(homeCamera, true); onReset?.(); }}>Reset map</button>
      </div>
      <div className="map-window" ref={viewport} role="region" aria-label="Map. Use the arrow keys to pan, plus and minus to zoom." tabIndex={0}
        data-zoomed={camera.zoom !== 1 || undefined} data-road={roadMode || undefined}
        onDragOver={(event) => {
          const types = event.dataTransfer.types;
          if (!editable || !(types.includes(placeDragType) || (canDropFeatures && types.includes(featureDragType)))) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = types.includes(featureDragType) ? "copy" : "move";
        }}
        onDrop={(event) => {
          if (!editable) return;
          const feature = event.dataTransfer.getData(featureDragType) as FeatureType, id = event.dataTransfer.getData(placeDragType);
          if (!feature && !id) return;
          event.preventDefault();
          const point = pointAt(event.clientX, event.clientY);
          if (!point) return;
          if (feature) { if (canDropFeatures) onDropFeature?.(feature, point); } else onDropPlace(id, point);
        }}
        onPointerDown={startPan} onPointerMove={dragPan} onPointerUp={letGo} onPointerCancel={letGo}
        onLostPointerCapture={letGo}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const movement = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key];
          if (movement) {
            event.preventDefault();
            move(movement[0], movement[1]);
          } else if (event.key === "+" || event.key === "=") zoomBy(1.5);
          else if (event.key === "-") zoomBy(1 / 1.5);
        }}>
        <div className="map-terrain" ref={terrain} data-editing={editable} 
          style={{ ...detailStyle, width, height, left: (size.width - width) / 2 + camera.x, top: (size.height - height) / 2 + camera.y }}>
          {width > 0 && (() => {
            const overlay = <>
              <RoadHits roads={city ? none : roadPaths} selectedRoad={selectedRoad} onSelect={selectRoad} />
              {zone && !city && <path className="zone" d={zone} />}
              {selected && <circle className="sel" cx={selected.x * kx} cy={selected.y * ky} r={iconHandle(selected.type) * 1.25} />}
              {selectionBox && <rect className="selection-box" x={selectionBox.x * kx} y={selectionBox.y * ky} width={selectionBox.width * kx} height={selectionBox.height * ky} />}
              {startOf && <circle className="sel" cx={startOf.x * kx} cy={startOf.y * ky} r={iconHandle(startOf.type) * 1.6} />}
              {reachPx > 0 && selected && <circle className="rad" cx={selected.x * kx} cy={selected.y * ky} r={reachPx} />}
              {blobs.map(({ x, y, r }, index) => {
                const at = blobGhost?.index === index ? blobGhost : { x, y };
                return (
                  <g key={index}>
                    <circle className="rad" cx={at.x * kx} cy={at.y * ky} r={r} />
                    {editable && <circle className="blob-handle" cx={at.x * kx} cy={at.y * ky} r={handle * 0.9} onPointerDown={(event) => pickBlob(event, index)}
                      onPointerMove={carryBlob} onPointerUp={dropBlob} onLostPointerCapture={() => { blobGrab.current = null; setBlobGhost(undefined); }}>
                      <title>Blob {index + 2}: drag to move</title>
                    </circle>}
                  </g>
                );
              })}
              <SpotHandles spots={spots} visible={visible} city={Boolean(city)} editable={editable} selectedId={selected?.id} selectedIds={selectedIds}
                handle={handle} symbolScale={symbolScale} kx={kx} ky={ky} on={on} />
              {ghost && <circle className="ghost" cx={ghost.x * kx} cy={ghost.y * ky} r={handle * 0.85} />}
            </>;
            return city
              ? <GeneratedCity city={city} role="img" aria-label="Generated city map">{overlay}</GeneratedCity>
              : <GeneratedMap world={world} borders={borders} role="img" aria-label="Generated map">{overlay}</GeneratedMap>;
          })()}
          {width > 0 && people && <CharacterMarkers layout={layout} selectedCharacter={selectedCharacter} onSelect={selectCharacter} onToggle={toggleCluster} />}
        </div>
        {/* Fixed to the corners of the view; the scale bar follows the zoom. */}
        <Compass />
        {bar && (
          <div className="map-scale" aria-label={`Scale: ${bar.label}`} style={{ width: bar.px }}>
            <span>{bar.label}</span>
          </div>
        )}
      </div>
      <div className="map-key">
        <span><i aria-hidden="true" /> Known in chapter</span>
        <span><i aria-hidden="true" /> Last known</span>
      </div>
    </div>
  );
}
