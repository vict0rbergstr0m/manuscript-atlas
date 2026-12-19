"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import { roadKey } from "../../lib/map-gen/road-key";
import { cartouchePlace, defaultReach, iconScale, labelScale, opacityAt, rankOf, scaleBar, thresholds, titleLines, type CityMap, type World } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";
import type { CharacterPosition } from "../map-data";
import { tiltedBox } from "../../lib/map-gen/label-axis";
import { boxOf, CITY_SLOTS, loadLabelSize, placeLabels, SHRINK, type LabelSpec, type Rect } from "./label-layout";
import { CLICK_REACH, labelClick, placeOfLabel, type Click } from "./label-click";
import { LIFT, layoutClusters, OPEN_ZOOM, type Cluster, type Dot, type Member } from "./character-clusters";
import { useTracked, type Entry } from "./marker-motion";
import { GeneratedCity } from "./generated-city";
import { cityCartouche } from "./city-title";
import { GeneratedMap } from "./generated-map";
import { visibleView } from "./glyph-canvas";
import { useGrain } from "./grain";
import { Compass, curve } from "./sheet";
import { ViewControls } from "./view-controls";
import type { ReaderView } from "./fog";
import { JourneyLines, journeyLife, type Journey } from "./journey";
import { savePostcard } from "./postcard";

export type Point = { x: number; y: number };
/** Which label wins a tie of rank: realms first, then cities, down to buildings. */
/** Names of areas, which wait for every icon's name to have its place. */
const areaKinds = new Set(["district", "terrain", "sea", "region"]);
const weights: Record<string, number> = { realm: 0, region: 1, sea: 1, city: 2, terrain: 3, settlement: 4, district: 5, inner: 6, gate: 7 };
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

/** What the page can ask of the map's view and the ghost of what is carried to it from the panel. */
export type CanvasApi = {
  zoomBy: (factor: number) => void;
  pan: (dx: number, dy: number) => void;
  reset: () => void;
  /** Shows the ghost of `id` under the pointer while that is over the map; hides it otherwise. */
  carryTo: (id: string, clientX: number, clientY: number) => void;
  endCarry: () => void;
  /** The point of the sheet under the pointer, when the pointer is over the map and not over something laid on it. */
  pointAt: (clientX: number, clientY: number) => Point | undefined;
};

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

const RoadHits = memo(function RoadHits({ roads, selectedRoad, onSelect }: { roads: { key: string; d: string }[]; selectedRoad?: string; onSelect: (id: string) => void }) {
  return roads.map(({ key, d }) => (
    <g key={key}>
      {selectedRoad === key && <path className="road-sel" d={d} />}
      <path className="road-hit" d={d} onPointerDown={stop} onClick={() => onSelect(key)} />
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
      {visible.has(id) && <circle className={`handle${auto ? " auto" : ""}`} data-id={id} cx={x * kx} cy={y * ky} r={handleOf(type, handle, symbolScale)} onPointerDown={(event) => on.pick(event, id, fixed)}
        onPointerMove={on.carry} onPointerUp={on.drop} onDoubleClick={() => on.open(id)} onLostPointerCapture={on.lost}>
        <title>{name}</title>
      </circle>}
    </g>
  ));
});

type Layout = { dots: Dot<Member & Standing>[]; clusters: Cluster<Member & Standing>[]; zoomed: boolean };

type DotEntry = Entry<Dot<Member & Standing>>;
type ClusterEntry = Entry<Cluster<Member & Standing>>;

/** One character's dot. Its element lives as long as the character is on the map, so every change of spot is a transition from where the dot is now. */
function Marker({ entry, selected, onSelect }: { entry: DotEntry; selected: boolean; onSelect: (id: string) => void }) {
  const { value: { item: { character, x, y, placeName }, cluster, offsetX, offsetY, z, shown, folded }, exiting, fresh, from } = entry;
  const ref = useRef<HTMLButtonElement>(null);
  const [entered, setEntered] = useState(!fresh);
  // A newcomer is laid out once at its start (small and clear, at its last spot if it had one), then let go to its place.
  useLayoutEffect(() => {
    if (entered) return;
    ref.current?.getBoundingClientRect();
    setEntered(true);
  }, [entered]);
  const at = entered ? { x, y, offsetX, offsetY } : from ?? { x, y, offsetX, offsetY };
  const live = shown && !folded && !exiting;
  return (
    <button type="button" className="map-marker" ref={ref}
      data-status={character.status} data-portrait={character.look.portrait ? "" : undefined} data-cluster={cluster}
      data-hidden={(!shown && !exiting) || undefined} data-exiting={exiting || undefined} data-entering={!entered || undefined}
      style={{ left: `${at.x}%`, top: `${at.y}%`, transform: `translate(calc(-50% + ${at.offsetX}px), calc(-50% + ${at.offsetY}px))`, "--z": z, background: character.look.color, color: character.look.ink } as CSSProperties}
      tabIndex={live ? undefined : -1} aria-hidden={live ? undefined : true}
      aria-pressed={selected} aria-controls="map-character-card"
      aria-label={`${character.name} · ${placeName} · ${statusLabel(character)}`}
      title={`${character.name} · ${statusLabel(character)}`}
      onClick={() => { if (!exiting) onSelect(character.id); }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local file served by the app */}
      {character.look.portrait ? <img src={character.look.portrait} alt="" draggable={false} /> : <span>{character.short}</span>}
    </button>
  );
}

/** The badge button of a cluster; it grows in and shrinks away like the dots. */
function ClusterButton({ entry, onToggle }: { entry: ClusterEntry; onToggle: (id: string, byKeyboard: boolean) => void }) {
  const { value: { id, x, y, items, open, width, badge }, exiting, fresh } = entry;
  const ref = useRef<HTMLButtonElement>(null);
  const [entered, setEntered] = useState(!fresh);
  useLayoutEffect(() => {
    if (entered) return;
    ref.current?.getBoundingClientRect();
    setEntered(true);
  }, [entered]);
  return (
    <button type="button" className="map-cluster" ref={ref} data-cluster={id} data-open={open || undefined} data-exiting={exiting || undefined} data-entering={!entered || undefined}
      style={{ left: `${x}%`, top: `${y}%`, width: open ? undefined : width, transform: `translate(-50%, -50%) translateY(${open ? 0 : -LIFT}px)` }}
      aria-expanded={open} tabIndex={exiting ? -1 : undefined} aria-hidden={exiting || undefined}
      aria-label={`${open ? "Close" : "Open"} ${items.length} characters at ${items[0].spotName || "this place"}`}
      onClick={(event) => { if (!exiting) onToggle(id, event.detail === 0); }}>
      {badge > 0 && !open && <span className="map-cluster-badge" aria-hidden="true">+{badge}</span>}
    </button>
  );
}

const CharacterMarkers = memo(function CharacterMarkers({ layout, selectedCharacter, onSelect, onToggle }: { layout: Layout; selectedCharacter?: string; onSelect: (id: string) => void; onToggle: (id: string, byKeyboard: boolean) => void }) {
  const dots = useTracked(useMemo(() => layout.dots.map((dot) => ({ key: dot.item.character.id, value: dot, spot: { x: dot.item.x, y: dot.item.y, offsetX: dot.offsetX, offsetY: dot.offsetY } })), [layout]));
  const buttons = useTracked(useMemo(() => layout.clusters.filter(({ items, open }) => items.length > 1 && (open ? !layout.zoomed : true)).map((cluster) => ({ key: cluster.id, value: cluster })), [layout]));
  return <>
    {dots.map((entry) => <Marker key={entry.key} entry={entry} selected={selectedCharacter === entry.key} onSelect={onSelect} />)}
    {buttons.map((entry) => <ClusterButton key={entry.key} entry={entry} onToggle={onToggle} />)}
  </>;
});

export function MapCanvas({ world, city, cityName, widthKm, title, caption, chapterNumber, reader, readerOn, onReader, journey, spots, standing, selectedCharacter, openCluster, selected, selectedRoad, reachDraft, blobs = noBlobs, zone, onCarry, editable, roadMode, roadFrom, focus, selectedIds, selectionMode, onToggleSelection, onSelectionBox, onSelectCharacter, onOpenCluster, onSelectPlace, onSelectRoad, onPickRoadEnd, onMoveBlob, onOpenPlace, onReset, onDropPlace, api, placing, onPlaceAt }: {
  world: World;
  /** When given, this city is drawn instead of the world. */
  city?: CityMap;
  /** The city's name, for the cartouche on its sheet. */
  cityName?: string;
  widthKm: number;
  /** The title for the cartouche on the world map (the book's), and the line under it. */
  title?: string;
  caption?: string;
  /** The chapter shown, for the postcard's file name. */
  chapterNumber?: number;
  /** The reading map's fog and what it hides, when it is on (`readerOn`); `onReader` switches it, and no switch shows without it. */
  reader?: ReaderView;
  readerOn?: boolean;
  onReader?: (on: boolean) => void;
  /** The journey of the selected character, up to the chapter shown. */
  journey?: Journey;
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
  onToggleSelection?: (id: string) => void;
  onSelectionBox?: (ids: string[]) => void;
  onSelectCharacter: (id: string) => void;
  onOpenCluster?: (id?: string) => void;
  onSelectPlace: (id: string) => void;
  onSelectRoad?: (id: string) => void;
  onPickRoadEnd?: (id: string) => void;
  /** A blob was dropped at a point (percent of the sheet shown). */
  onMoveBlob?: (index: number, point: Point) => void;
  onOpenPlace?: (id: string) => void;
  onReset?: () => void;
  onDropPlace: (id: string, point: Point) => void;
  api?: RefObject<CanvasApi | null>;
  /** Something waits to be placed: a click on the map says where (percent of the sheet shown). */
  placing?: boolean;
  onPlaceAt?: (point: Point) => void;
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
  // Ships and sea creatures show while reading and stay out of the way while editing, until the choice is made; it is then remembered on this computer.
  const [seaChoice, setSeaChoice] = useState<boolean>();
  useEffect(() => { const stored = localStorage.getItem("atlas-map-sea-life"); if (stored) setSeaChoice(stored === "on"); }, []);
  const seaLife = seaChoice ?? !editable;
  const showSeaLife = (on: boolean) => { setSeaChoice(on); localStorage.setItem("atlas-map-sea-life", on ? "on" : "off"); };
  // So does the moving life (carts, boats, birds, animals): on while reading, off while editing until the choice is made.
  const [lifeChoice, setLifeChoice] = useState<boolean>();
  useEffect(() => { const stored = localStorage.getItem("atlas-map-life"); if (stored) setLifeChoice(stored === "on"); }, []);
  const alive = lifeChoice ?? !editable;
  const showLife = (on: boolean) => { setLifeChoice(on); localStorage.setItem("atlas-map-life", on ? "on" : "off"); };
  const traveller = useMemo(() => journeyLife(journey), [journey]);
  const [postcarding, setPostcarding] = useState(false);
  const [iconSize, setIconSize] = useState(100);
  useEffect(() => { setIconSize(loadIconSize(localStorage)); }, []);
  function sizeIcons(value: number) {
    setIconSize(value);
    localStorage.setItem("atlas-map-icon-size", String(value));
  }
  const [labelSize, setLabelSize] = useState(100);
  useEffect(() => { setLabelSize(loadLabelSize(localStorage)); }, []);
  function sizeLabels(value: number) {
    setLabelSize(value);
    localStorage.setItem("atlas-map-label-size", String(value));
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
  // The title panel stands in the corner with least under it; names keep out of it (see `settle`).
  const lineCount = (city ? cityName : title) ? titleLines((city ? cityName : title)!).length : 0;
  const place = useMemo(() => city ? cityName ? cityCartouche(city, lineCount) : undefined : title ? cartouchePlace(world, lineCount).box : undefined, [world, city, title, cityName, lineCount]);
  // The same box while an edit rebuilds the world but leaves it where it was, so what hangs on it is not worked out again.
  const cartouche = useMemo(() => place, [place?.x0, place?.y0, place?.x1, place?.y1]); // eslint-disable-line react-hooks/exhaustive-deps -- by its values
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
    // Until it settles nothing in the terrain answers the pointer (see globals.css), so the browser does not hit-test every shape per event.
    if (now) { gesture.current = undefined; terrain.current?.removeAttribute("data-moving"); setCamera(target.current); }
    else {
      terrain.current?.setAttribute("data-moving", "");
      gesture.current = setTimeout(() => { gesture.current = undefined; terrain.current?.removeAttribute("data-moving"); setCamera(target.current); }, 120);
    }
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
      // The controls on the map scroll or are slid, and the map stays.
      if ((event.target as Element).closest(".map-overlay")) return;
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
  // `?bench` measures the map in the browser; the script loads only then.
  useEffect(() => { if (location.search.includes("bench")) void import("./bench").then(({ runBench }) => runBench()); }, []);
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

  /** The sheet's point under the pointer, unless a control laid on the map is there. */
  function pointOnMap(clientX: number, clientY: number) {
    const over = document.elementFromPoint(clientX, clientY);
    if (!over || !viewport.current?.contains(over) || over.closest(".map-overlay")) return;
    return pointAt(clientX, clientY);
  }
  async function postcard() {
    const element = terrain.current, window_ = viewport.current;
    if (!element || !window_ || postcarding) return;
    setPostcarding(true);
    try { await savePostcard(element, window_, { width: sheet.width, height: sheet.height }, title ?? "map", chapterNumber); }
    catch (error) { console.error(error); window.alert(`The postcard could not be made: ${error instanceof Error ? error.message : error}`); }
    finally { setPostcarding(false); }
  }
  const resetView = () => { aim(homeCamera, true); onReset?.(); };
  // The page drives the view and the ghost from the keyboard and from the panel.
  useEffect(() => {
    if (!api) return;
    api.current = {
      zoomBy, pan: move, reset: resetView, pointAt: pointOnMap, endCarry: () => setGhost(undefined),
      carryTo: (id, clientX, clientY) => { const point = pointOnMap(clientX, clientY); setGhost(point && { id, ...point }); },
    };
    return () => { api.current = null; };
  });

  /** Where a press began while something waits to be placed, so a click can be told from a pan. */
  const aimed = useRef<{ pointer: number; x: number; y: number } | null>(null);
  /** A press that began on a name that shows: let go in place, it clicks that place like its icon. The map pans under it meanwhile. */
  const pressed = useRef<{ id: string; pointer: number; x: number; y: number } | null>(null);
  const lastClick = useRef<Click>(undefined);
  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const name = (event.target as Element).closest?.(".lbl[data-pick]:not([data-cull])"), id = placeOfLabel(name?.getAttribute("data-id") ?? undefined);
    pressed.current = id ? { id, pointer: event.pointerId, x: event.clientX, y: event.clientY } : null;
    aimed.current = editable && placing && !selectionMode && !event.shiftKey && !id ? { pointer: event.pointerId, x: event.clientX, y: event.clientY } : null;
    if (openCluster) onOpenCluster?.(undefined);
    // Like an icon, a name does not start a selection box.
    if (id && editable && (selectionMode || event.shiftKey)) return;
    if (editable && (selectionMode || event.shiftKey)) {
      const point = pointAt(event.clientX, event.clientY);
      if (!point) return;
      boxGrab.current = { pointer: event.pointerId, start: point };
      setSelectionBox({ x: point.x, y: point.y, width: 0, height: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // A scripted pointer (the bench's) is not active, so the browser refuses to capture it.
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the pan still follows the pointer over the map */ }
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

  function placeHere(event: PointerEvent<HTMLDivElement>) {
    const start = aimed.current;
    aimed.current = null;
    if (!start || start.pointer !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5) return;
    const point = pointOnMap(event.clientX, event.clientY);
    if (point) onPlaceAt?.(point);
  }

  function clickName(event: PointerEvent<HTMLDivElement>) {
    const press = pressed.current;
    pressed.current = null;
    if (!press || press.pointer !== event.pointerId || Math.hypot(event.clientX - press.x, event.clientY - press.y) >= CLICK_REACH) return;
    if (roadMode) return onPickRoadEnd?.(press.id);
    if (event.shiftKey) return onToggleSelection?.(press.id);
    onSelectPlace(press.id);
    const { open } = labelClick(lastClick.current, press.id, event.timeStamp);
    lastClick.current = open ? undefined : { id: press.id, time: event.timeStamp };
    if (open) onOpenPlace?.(press.id);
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
  // A district in its city's view has a size of its own, none until it is set; the circle is in the city's px.
  const reachPx = city && selected?.type === "district" ? (reachDraft ?? selected.reach ?? 0) * 10 * city.zoom : reachDefault === undefined ? 0 : (reachDraft ?? selected?.reach ?? reachDefault) * 10;
  // Screen pixels per sheet pixel. Handles shrink as the map grows.
  const scale = width / sheet.width, handle = clamp(10 / (scale || 1), 5, 12);
  const symbolScale = iconScale(camera.zoom, iconSize);
  const grain = useGrain();
  // The glyphs are tiles of canvas, drawn for what the view shows (the canvas adds a ring of tiles) when the camera commits, not on each frame of a gesture.
  const glyphView = useMemo(() => visibleView({ x: camera.x, y: camera.y, width, height, viewport: size, sheet, margin: 0 }), [camera, size, width, height, sheet]);
  const iconHandle = (type: PlaceType) => handleOf(type, handle, symbolScale);
  // Detail by rank: what each rank shows at this zoom goes to the stylesheet as variables, so the drawn sheet is not redrawn.
  const view = city ? "city" : "world";
  const mins = useMemo(() => thresholds(view, Object.values(sheet.ranks)), [view, sheet]);
  const rankOpacity = (rank: number) => opacityAt(mins[Math.min(rank, mins.length - 1)], scale);
  const picked = selectedRoad && !city ? world.roads.find((entry) => roadKey(entry) === selectedRoad) : undefined;
  const always = useMemo(() => {
    const ids = new Set<string>();
    for (const id of [selected?.id, roadFrom, ghost?.id]) if (id) ids.add(id);
    if (picked) { ids.add(picked.fromId); ids.add(picked.toId); }
    return ids;
  }, [selected?.id, roadFrom, ghost?.id, picked]);
  const alwaysKey = [...always].sort().join("\n");
  const detailStyle = { "--grain": grain, "--lz": labelScale(camera.zoom), "--lf": labelSize / 100, "--map-icon-scale": symbolScale, ...Object.fromEntries(mins.map((_, rank) => [`--o${rank}`, rankOpacity(rank)])) } as CSSProperties;
  /** Handles of places whose rank has not shown yet are left out. */
  const visible = useMemo(() => {
    const ids = new Set<string>();
    for (const { id, type, unnamed } of spots) if (always.has(id) || opacityAt(mins[Math.min(sheet.ranks[id] ?? rankOf(type, 0, unnamed, view), mins.length - 1)], scale) > 0) ids.add(id);
    return ids;
  }, [spots, always, mins, scale, sheet, view]);
  // Labels sit beside their icon, in the first free spot (label-layout.ts). This reads the drawn labels and icons, so it waits for the view to settle; what always shows is marked at once.
  const crowd = people ? [openCluster, standing.length, camera.zoom >= OPEN_ZOOM].join() : "";
  // What the reading map hides takes names out of the layout, so a different set is a new layout.
  const hiding = reader ? `${reader.chapter}:${reader.hidden.size}:${reader.hideAll ?? false}` : "";
  const latest = useRef({ scale, mins, always, sheet, borders, camera, symbolScale, crowd, labelSize, cartouche, hiding });
  latest.current = { scale, mins, always, sheet, borders, camera, symbolScale, crowd, labelSize, cartouche, hiding };
  const settled = useRef<{ sheet: unknown; key: string }>(undefined);
  /** The place under the pointer, by its handle, icon or label: they light up together (data-hot). */
  const hot = useRef<string>(undefined);
  const heat = (id?: string) => {
    if (hot.current === id) return;
    hot.current = id;
    for (const element of terrain.current?.querySelectorAll("[data-id]") ?? []) {
      const on = id !== undefined && (element as HTMLElement).dataset.id === id && element.tagName !== "circle";
      if (element.hasAttribute("data-hot") !== on) element.toggleAttribute("data-hot", on);
    }
  };
  /** Text sizes in units of the label's font size on screen (they do not change while it is only moved), by element. */
  const measured = useRef(new WeakMap<Element, { text: string; w: number; h: number; ascent: number; font: number }>());
  const settle = () => {
    // Mid-gesture the terrain is only transformed, so what is measured would not match the scale.
    if (gesture.current !== undefined) return;
    const root = terrain.current;
    if (!root) return;
    const { scale: now, mins: floors, always: keep, sheet: drawn, borders: tinted, camera: seen, symbolScale: icons, crowd: dots, labelSize: factor, cartouche: panel, hiding: hid } = latest.current;
    // Nothing that changes the labels or where they are on the sheet: the last placing still holds. Panning does not.
    const key = [now, tinted, icons, dots, factor, hid, panel?.x0, panel?.y0, [...keep].sort().join("\n")].join("|");
    if (settled.current?.sheet === drawn && settled.current.key === key) return;
    settled.current = { sheet: drawn, key };
    const elements = [...root.querySelectorAll<SVGElement>("[data-id]")];
    for (const element of elements) {
      const force = keep.has(element.dataset.id!);
      if (element.hasAttribute("data-force") !== force) element.toggleAttribute("data-force", force);
    }
    // A label shrunk to fit is measured at its full size.
    for (const element of elements) if (element.classList.contains("lbl") && (element as SVGElement).style.getPropertyValue("--ks")) (element as SVGElement).style.removeProperty("--ks");
    // All the reads come together, before the writes below, so the layout is worked out once. Boxes are screen px from the sheet's corner, so panning does not move them.
    const frame = root.getBoundingClientRect(), lz = labelScale(seen.zoom) * factor / 100, fontsReady = document.fonts?.status !== "loading";
    const rel = ({ left, top, right, bottom }: DOMRect): Rect => ({ x0: left - frame.left, y0: top - frame.top, x1: right - frame.left, y1: bottom - frame.top });
    const showing = (id: string, rank: number) => keep.has(id) || opacityAt(floors[Math.min(rank, floors.length - 1)], now) > 0;
    // An icon's box is its drawn glyph alone, not the marker's invisible footprint or any hit area; a place without a glyph is no obstacle, only its name is placed.
    const obstacles: Rect[] = [], iconBoxes = new Map<string, Rect>();
    for (const element of elements) {
      const glyph = element.tagName === "g" ? element.querySelector(".place-icon") : null;
      if (!glyph || !showing(element.dataset.id!, Number(element.dataset.rank))) continue;
      const box = rel(glyph.getBoundingClientRect());
      iconBoxes.set(element.dataset.id!, box);
      obstacles.push(box);
    }
    for (const dot of root.querySelectorAll<HTMLElement>(".map-marker:not([data-hidden], [data-exiting]), .map-cluster")) obstacles.push(rel(dot.getBoundingClientRect()));
    // The title panel is an obstacle too: no name is set over it.
    if (panel) obstacles.push({ x0: panel.x0 * now, y0: panel.y0 * now, x1: panel.x1 * now, y1: panel.y1 * now });
    const specs: LabelSpec[] = [], entries: { element: SVGElement; id: string; ok: boolean }[] = [];
    for (const element of elements) {
      if (!element.classList.contains("lbl")) continue;
      const { id: name, rank: rankText, kind, at, around, alt, x: x0, y: y0, room, mid } = element.dataset, rank = Number(rankText), id = `${name}#${entries.length}`;
      const entry = { element, id, ok: false };
      entries.push(entry);
      if (!showing(name!, rank)) continue;
      let size = measured.current.get(element);
      if (size?.text !== element.textContent) {
        const box = element.getBoundingClientRect(), unit = lz * now, font = parseFloat(getComputedStyle(element).fontSize) * now / unit;
        size = { text: element.textContent ?? "", w: box.width / unit, h: box.height / unit, ascent: (frame.top + Number(element.getAttribute("y")) * now - box.top) / unit, font };
        // A name set along an axis is turned about the middle of its text: measure the text itself, then take the box that bounds it turned. The baseline then sits `ascent` below the top of that box, as it does in the middle of the text.
        const tilt = Number(element.dataset.tilt);
        if (tilt && element instanceof SVGGraphicsElement) {
          const text = element.getBBox(), turned = tiltedBox(text.width / lz, text.height / lz, tilt);
          size = { ...size, w: turned.w, h: turned.h, ascent: turned.h / 2 + (Number(element.getAttribute("y")) - text.y) / lz - text.height / lz / 2 };
        }
        if (fontsReady) measured.current.set(element, size);
      }
      const spec: LabelSpec = { id, ...boxOf(size, lz * now), rank, weight: weights[kind!], force: keep.has(name!) };
      const around_ = around?.split(",").map(Number), anchor = around_ ? { x0: around_[0] * now, y0: around_[1] * now, x1: around_[2] * now, y1: around_[3] * now } : iconBoxes.get(name!);
      if (at && anchor) {
        spec.anchor = anchor;
        spec.font = size.font * lz * now;
        if (kind === "city") spec.order = CITY_SLOTS;
      } else {
        // An area, or a place without an icon (a building or area drawn on the sheet): the name is centred on it, at smaller sizes before it hides.
        const at_ = [[Number(x0), Number(y0)], ...(alt ? alt.split(" ").map((pair) => pair.split(",").map(Number)) : [])];
        spec.centres = at_.map(([x, y]) => ({ x: x * now, y: mid === undefined ? y * now - spec.ascent + spec.h / 2 : y * now }));
        const flat = areaKinds.has(kind!) || room !== undefined || Boolean(at);
        spec.keep = rank === 0 && !flat;
        if (flat) Object.assign(spec, { late: true, scales: SHRINK, font: size.font * lz * now, area: Number(room) ** 2 || undefined });
      }
      entry.ok = true;
      specs.push(spec);
    }
    const placed = new Map(placeLabels(specs, obstacles, { x0: 0, y0: 0, x1: drawn.width * now, y1: drawn.height * now }).map((place) => [place.id, place]));
    const set = (element: Element, name: string, value: string) => { if (element.getAttribute(name) !== value) element.setAttribute(name, value); };
    for (const { element, id, ok } of entries) {
      const place = ok ? placed.get(id) : undefined;
      if (place) {
        set(element, "x", String(Math.round(place.x / now * 10) / 10));
        set(element, "y", String(Math.round(place.y / now * 10) / 10));
        const align = place.align === "middle" ? "" : place.align;
        if ((element as SVGElement).style.textAnchor !== align) (element as SVGElement).style.textAnchor = align;
        if (place.shown && place.scale !== 1) (element as SVGElement).style.setProperty("--ks", String(place.scale));
      }
      const show = Boolean(place?.shown);
      if (element.hasAttribute("data-cull") === show) element.toggleAttribute("data-cull", !show);
    }
  };
  useEffect(settle, [sheet, borders, alwaysKey, crowd, labelSize, cartouche, hiding]); // eslint-disable-line react-hooks/exhaustive-deps -- reads the latest from refs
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
  const roadPaths = useMemo(() => world.roads.map((entry) => ({ key: roadKey(entry), d: curve.road(entry.points, entry.junctionIndex) })), [world]);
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

  return (
    <div className="map-board">
      <div className="map-window" ref={viewport} role="region" aria-label="Map. Use the arrow keys to pan, plus and minus to zoom." tabIndex={0}
        data-zoomed={camera.zoom !== 1 || undefined} data-road={roadMode || undefined} data-placing={(editable && placing) || undefined}
        onPointerDown={startPan} onPointerMove={dragPan} onPointerUp={(event) => { placeHere(event); clickName(event); letGo(event); }} onPointerCancel={letGo}
        onLostPointerCapture={letGo}>
        <div className="map-terrain" ref={terrain} data-editing={editable} onPointerOver={(event) => gesture.current === undefined && heat((event.target as Element).closest?.("[data-id]")?.getAttribute("data-id") ?? undefined)} onPointerLeave={() => heat()}
          style={{ ...detailStyle, width, height, left: (size.width - width) / 2 + camera.x, top: (size.height - height) / 2 + camera.y }}>
          {width > 0 && (() => {
            const overlay = <>
              {journey && <JourneyLines journey={journey} scale={scale} />}
              <g data-overlay>
              <RoadHits roads={city ? none : roadPaths} selectedRoad={selectedRoad} onSelect={selectRoad} />
              {zone && <path className="zone" d={zone} fillRule="evenodd" />}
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
              </g>
            </>;
            return city
              ? <GeneratedCity city={city} title={cityName} cartouche={cartouche} borders={borders} view={glyphView} pixelScale={scale} alive={alive} zoom={camera.zoom} reader={reader} traveller={traveller} role="img" aria-label="Generated city map">{overlay}</GeneratedCity>
              : <GeneratedMap world={world} borders={borders} view={glyphView} pixelScale={scale} cartouche={cartouche} title={title} caption={caption} kmPerPx={widthKm / world.width} life={seaLife} alive={alive} zoom={camera.zoom} reader={reader} traveller={traveller} role="img" aria-label="Generated map">{overlay}</GeneratedMap>;
          })()}
          {width > 0 && people && <CharacterMarkers key={city ? "city" : "world"} layout={layout} selectedCharacter={selectedCharacter} onSelect={selectCharacter} onToggle={toggleCluster} />}
        </div>
        {/* Fixed to the corners of the view; the scale bar follows the zoom. */}
        <Compass />
        <ViewControls canZoomOut={camera.zoom > MIN_ZOOM} canZoomIn={camera.zoom < MAX_ZOOM} onZoomOut={() => zoomBy(1 / 1.5)} onZoomIn={() => zoomBy(1.5)}
          onReset={resetView} onPostcard={postcard} postcardBusy={postcarding} reader={onReader ? readerOn : undefined} onReader={(on) => onReader?.(on)}
          borders={(city ? city.districts.length : world.territories.length) > 0 ? borders : undefined} onBorders={setBorders}
          people={standing.length > 0 ? people : undefined} onPeople={showPeople} seaLife={city ? undefined : seaLife} onSeaLife={showSeaLife} alive={alive} onAlive={showLife} iconSize={iconSize} onIconSize={sizeIcons} labelSize={labelSize} onLabelSize={sizeLabels} />
        {bar && (
          <div className="map-scale" aria-label={`Scale: ${bar.label}`} style={{ width: bar.px }}>
            <i className="map-scale-bar" />
            <span className="map-scale-zero">0</span>
            <span className="map-scale-end">{bar.label}</span>
          </div>
        )}
      </div>
    </div>
  );
}
