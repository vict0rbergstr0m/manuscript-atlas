"use client";

import { useEffect, useRef, useState } from "react";
import { palette } from "../../lib/map-style";
import { newHoles, type Hole, type Reveal } from "../../lib/map-gen/reader";

/**
 * The reading map's fog (see lib/map-gen/reader.ts for the holes): paper with pencil hatching, drawn once as a picture of the sheet and laid over it, so
 * panning and zooming cost nothing more than the picture does. The picture is the hatched paper (made once per size) with the open ground rubbed out of it:
 * the holes are drawn small, soft-edged, on a canvas a quarter the sheet's size and stretched over the fog, which gives the edge its bleed. A hole that
 * opens with the chapter grows in over `GROW_MS` in `STEPS` redraws. The small canvas is also read back as the `Reveal` the life uses to stay inside the open ground.
 */

/** Fog pixels per sheet px; the hole canvas's per sheet px. */
export const FOG_SCALE = 2, HOLE_SCALE = 0.5;
export const GROW_MS = 1200, STEPS = 10;
/** How opaque the paper is over what is not reached yet: the ink under it still shows through, as a faint pencil sketch. */
const PAPER_ALPHA = 0.8;

const TILE = 88, SPACING = 11;
let hatching: CanvasPattern | null | undefined;
/** The pencil hatching: slanting lines of uneven weight and a scatter of graphite grain, a tile that repeats without a seam. Seeded. */
function hatch(context: CanvasRenderingContext2D) {
  if (hatching !== undefined) return hatching;
  const tile = document.createElement("canvas");
  tile.width = tile.height = TILE;
  const t = tile.getContext("2d");
  if (!t) return (hatching = null);
  let seed = 11;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  t.strokeStyle = palette.ink.umber;
  t.lineCap = "round";
  for (let c = -TILE; c < TILE; c += SPACING) {
    const weight = 0.7 + next() * 0.9, alpha = 0.1 + next() * 0.14;
    t.lineWidth = weight; t.globalAlpha = alpha;
    // The same line, a tile to either side, so what leaves one edge enters the other.
    for (const shift of [-TILE, 0, TILE]) { t.beginPath(); t.moveTo(c + shift - 2, -2); t.lineTo(c + shift + TILE + 2, TILE + 2); t.stroke(); }
  }
  t.fillStyle = palette.ink.umber;
  for (let i = 0; i < 90; i++) { t.globalAlpha = 0.05 + next() * 0.1; t.fillRect(Math.floor(next() * TILE), Math.floor(next() * TILE), 1, 1); }
  return (hatching = context.createPattern(tile, "repeat"));
}

const bases = new Map<string, HTMLCanvasElement>();
/** The hatched paper at the fog's size, made once and kept. */
function baseOf(width: number, height: number) {
  const key = `${width}x${height}`;
  let base = bases.get(key);
  if (!base) {
    base = document.createElement("canvas");
    base.width = Math.ceil(width * FOG_SCALE); base.height = Math.ceil(height * FOG_SCALE);
    const context = base.getContext("2d")!;
    context.globalAlpha = PAPER_ALPHA;
    // A grey cast on the paper, which is what takes the colour out of the ground under it.
    context.fillStyle = "#e4dccb";
    context.fillRect(0, 0, base.width, base.height);
    context.globalAlpha = 1;
    const pattern = hatch(context);
    if (pattern) { context.fillStyle = pattern; context.fillRect(0, 0, base.width, base.height); }
    bases.set(key, base);
    if (bases.size > 4) bases.delete(bases.keys().next().value!);
  }
  return base;
}

const ease = (u: number) => 1 - (1 - u) ** 3;

/** Draws the holes into `context` (in sheet units) as alpha; a hole's `grow` is how much of it is open, 0 to 1. The edge is hard: alpha falls from 1 to 0 over the last `EDGE` of a lobe. */
const EDGE = 0.12;
export function drawHoles(context: CanvasRenderingContext2D, holes: readonly Hole[], grow: (hole: Hole) => number) {
  for (const hole of holes) {
    const g = grow(hole);
    if (g <= 0) continue;
    if (hole.kind === "disc") {
      for (const [x, y, r] of hole.lobes) {
        const reach = r * g;
        if (reach < 0.5) continue;
        const gradient = context.createRadialGradient(x, y, 0, x, y, reach);
        gradient.addColorStop(0, "rgba(0,0,0,1)"); gradient.addColorStop(1 - EDGE, "rgba(0,0,0,1)"); gradient.addColorStop(1, "rgba(0,0,0,0)");
        context.fillStyle = gradient;
        context.beginPath(); context.arc(x, y, reach, 0, Math.PI * 2); context.fill();
      }
    } else if (hole.kind === "road") {
      context.lineCap = context.lineJoin = "round";
      context.beginPath();
      hole.points.forEach(([x, y], i) => i ? context.lineTo(x, y) : context.moveTo(x, y));
      for (const [wide, alpha] of [[1.5, 0.3], [1.15, 0.5], [1, 0.95]]) { context.lineWidth = hole.width * wide * g; context.strokeStyle = `rgba(0,0,0,${alpha})`; context.stroke(); }
    } else {
      const path = new Path2D(hole.d);
      context.globalAlpha = g;
      context.fillStyle = "rgba(0,0,0,1)"; context.fill(path);
      context.globalAlpha = 1;
    }
  }
}

/** The holes as solid shapes, each grown by `by` sheet px all round (shrunk when negative): what the tide line is cut from. */
export function drawSolid(context: CanvasRenderingContext2D, holes: readonly Hole[], grow: (hole: Hole) => number, by: number) {
  context.lineCap = context.lineJoin = "round";
  for (const hole of holes) {
    const g = grow(hole);
    if (g <= 0) continue;
    if (hole.kind === "disc") {
      context.beginPath();
      for (const [x, y, r] of hole.lobes) { const reach = r * g + by; if (reach > 0) { context.moveTo(x + reach, y); context.arc(x, y, reach, 0, Math.PI * 2); } }
      context.fill();
    } else if (hole.kind === "road") {
      context.beginPath();
      hole.points.forEach(([x, y], i) => i ? context.lineTo(x, y) : context.moveTo(x, y));
      context.lineWidth = Math.max(0, hole.width * g + 2 * by); context.stroke();
    } else {
      const path = new Path2D(hole.d);
      context.fill(path); context.lineWidth = Math.max(0, 2 * by); if (by > 0) context.stroke(path);
    }
  }
}

/** The tide line where the wash meets the fog: umber, about 1.2 px wide, at this opacity. */
const TIDE_ALPHA = 0.18, TIDE_WIDTH = 1.2;

/**
 * The fog over a sheet `width` × `height`: the canvas to draw, and what it left open once painted. `holes` undefined is no fog; an empty list is all fog.
 * `from` is the chapter the reader came from and `chapter` the one they are at: the holes that open between them grow in (once per move, not on every
 * change to the world), unless motion is reduced, when they are simply there.
 */
export function useFog(width: number, height: number, holes: readonly Hole[] | undefined, from: number, chapter: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [reveal, setReveal] = useState<Reveal>();
  const animated = useRef<string>(undefined);
  const holesKey = holes ? "on" : "off";
  useEffect(() => {
    const element = canvas.current;
    if (!element || !holes) { setReveal(undefined); animated.current = undefined; return; }
    const w = Math.ceil(width * FOG_SCALE), h = Math.ceil(height * FOG_SCALE), cols = Math.ceil(width * HOLE_SCALE), rows = Math.ceil(height * HOLE_SCALE);
    if (element.width !== w || element.height !== h) { element.width = w; element.height = h; }
    const fog = element.getContext("2d");
    const small = document.createElement("canvas");
    small.width = cols; small.height = rows;
    const hole = small.getContext("2d", { willReadFrequently: true });
    if (!fog || !hole) return;
    const tide = document.createElement("canvas");
    tide.width = Math.ceil(width); tide.height = Math.ceil(height);
    const ring = tide.getContext("2d");
    if (!ring) return;
    const base = baseOf(width, height), mine: Reveal = { grid: new Uint8Array(cols * rows), cols, rows, scale: HOLE_SCALE };
    const key = `${from}>${chapter}`, coming = new Set(newHoles(holes, from));
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const grows = !reduced && coming.size > 0 && animated.current !== key && from < chapter;
    const profile = (window as unknown as { __fogProfile?: number[] }).__fogProfile;
    const paint = (g: number) => {
      const began = profile ? performance.now() : 0;
      hole.setTransform(1, 0, 0, 1, 0, 0);
      hole.clearRect(0, 0, cols, rows);
      hole.setTransform(HOLE_SCALE, 0, 0, HOLE_SCALE, 0, 0);
      drawHoles(hole, holes, (item) => coming.has(item) ? g : 1);
      fog.globalCompositeOperation = "copy";
      fog.drawImage(base, 0, 0);
      fog.globalCompositeOperation = "destination-out";
      fog.imageSmoothingEnabled = true; fog.imageSmoothingQuality = "high";
      fog.drawImage(small, 0, 0, w, h);
      // The tide line: the holes a hair larger with the holes a hair smaller cut out, drawn over the fog at a faint umber.
      ring.globalCompositeOperation = "source-over";
      ring.clearRect(0, 0, tide.width, tide.height);
      ring.fillStyle = ring.strokeStyle = palette.ink.umber;
      const grow = (item: Hole) => coming.has(item) ? g : 1;
      drawSolid(ring, holes, grow, TIDE_WIDTH / 2);
      ring.globalCompositeOperation = "destination-out";
      drawSolid(ring, holes, grow, -TIDE_WIDTH / 2);
      fog.globalCompositeOperation = "source-over";
      fog.globalAlpha = TIDE_ALPHA;
      fog.drawImage(tide, 0, 0, w, h);
      fog.globalAlpha = 1;
      const pixels = hole.getImageData(0, 0, cols, rows).data;
      for (let i = 0; i < cols * rows; i++) mine.grid[i] = pixels[4 * i + 3];
      if (profile) profile.push(performance.now() - began);
    };
    let timer: ReturnType<typeof setTimeout> | undefined, step = 0;
    if (grows) {
      // The key is kept once the growth is done, so a cancelled one (a strict-mode remount) is made again.
      const tick = () => { paint(ease(step / STEPS)); if (step++ < STEPS) timer = setTimeout(tick, GROW_MS / STEPS); else animated.current = key; };
      tick();
    } else { paint(1); animated.current = key; }
    setReveal(mine);
    return () => clearTimeout(timer);
  }, [holes, holesKey, width, height, from, chapter]);
  return { canvas, reveal };
}

/** What the reading map asks of a sheet: its fog (the holes, and the chapters it is moving between), and the places whose markers and names stay out. */
export type ReaderView = { holes: readonly Hole[]; hidden: ReadonlySet<string>; /** Every name and marker stays out (a city sheet nothing has reached). */ hideAll?: boolean; from: number; chapter: number };
/** What the life sees until the fog is first painted: nothing open. */
export const CLOSED: Reveal = { grid: new Uint8Array(1), cols: 1, rows: 1, scale: 1 };

/** The fog's layer: a canvas the size of the sheet, over the glyphs and the life and under the names. */
export function FogLayer({ canvas }: { canvas: React.RefObject<HTMLCanvasElement | null> }) {
  return (
    <div data-layer="fog" aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", userSelect: "none" }}>
      <canvas ref={canvas} style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", display: "block" }} />
    </div>
  );
}
