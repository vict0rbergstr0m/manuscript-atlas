import { memo, useEffect, useLayoutEffect, useRef } from "react";
import type { Glyph } from "../../lib/map-gen";

/**
 * The trees, peaks and houses of a sheet, drawn on a <canvas>. As SVG each is a <use>, a shadow tree of its own that Firefox walks on every
 * repaint and hit test; thousands of them cost more than all the rest of the map. Here the shapes of each glyph in `MapDefs` are compiled once
 * to canvas paths and drawn at the sheet's resolution, on tiles, whenever the view settles.
 */

/** [a, b, c, d, e, f] as in SVG's matrix(): x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The product A × B: B applies first. */
export const multiply = (A: Matrix, B: Matrix): Matrix => [
  A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
  A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
];

const numbers = (text: string) => (text.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/** The matrix of an SVG `transform` attribute (translate, scale, rotate, matrix, skewX, skewY, in order). */
export function parseTransform(text: string | null | undefined): Matrix {
  let result = IDENTITY;
  if (!text) return result;
  for (const [, name, args] of text.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const n = numbers(args);
    let m: Matrix;
    switch (name) {
      case "translate": m = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]; break;
      case "scale": m = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]; break;
      case "rotate": {
        const r = (n[0] ?? 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), turn: Matrix = [c, s, -s, c, 0, 0];
        m = n.length >= 3 ? multiply(multiply([1, 0, 0, 1, n[1], n[2]], turn), [1, 0, 0, 1, -n[1], -n[2]]) : turn;
        break;
      }
      case "matrix": m = n.length >= 6 ? [n[0], n[1], n[2], n[3], n[4], n[5]] : IDENTITY; break;
      case "skewX": m = [1, 0, Math.tan((n[0] ?? 0) * Math.PI / 180), 1, 0, 0]; break;
      case "skewY": m = [1, Math.tan((n[0] ?? 0) * Math.PI / 180), 0, 1, 0, 0]; break;
      default: m = IDENTITY;
    }
    result = multiply(result, m);
  }
  return result;
}

/** What the compiler needs of an element, so a test can use a plain object where the page has the DOM. */
export type ElementLike = { tagName: string; getAttribute(name: string): string | null; children: ArrayLike<ElementLike> };

/** One shape of a glyph, in the glyph's own units, with the style it is drawn in. */
export type DrawOp<P> = {
  path: P; transform: Matrix;
  fill?: string; stroke?: string;
  lineWidth: number; lineJoin: CanvasLineJoin; lineCap: CanvasLineCap;
  fillAlpha: number; strokeAlpha: number;
};

type Style = { fill: string; stroke: string; width: number; join: CanvasLineJoin; cap: CanvasLineCap; fillOpacity: number; strokeOpacity: number; opacity: number };
const DEFAULT_STYLE: Style = { fill: "#000000", stroke: "none", width: 1, join: "miter", cap: "butt", fillOpacity: 1, strokeOpacity: 1, opacity: 1 };

const num = (value: string | null, fallback: number) => {
  const parsed = value === null ? NaN : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
/** The style an element sets on top of what it inherits. Colours that are not plain paint (url(), currentColor) are left as inherited. */
function styled(element: ElementLike, parent: Style): Style {
  const own = (name: string) => element.getAttribute(name)?.trim() || null;
  const paint = (name: string, inherited: string) => {
    const value = own(name);
    return value === null || value === "inherit" ? inherited : value.startsWith("url(") || value === "currentColor" ? inherited : value;
  };
  const join = own("stroke-linejoin"), cap = own("stroke-linecap");
  return {
    fill: paint("fill", parent.fill), stroke: paint("stroke", parent.stroke),
    width: num(own("stroke-width"), parent.width),
    join: join === "round" || join === "bevel" || join === "miter" ? join : parent.join,
    cap: cap === "round" || cap === "square" || cap === "butt" ? cap : parent.cap,
    fillOpacity: num(own("fill-opacity"), parent.fillOpacity), strokeOpacity: num(own("stroke-opacity"), parent.strokeOpacity),
    // `opacity` does not inherit but it multiplies what is inside; folding it into both alphas is exact unless fill and stroke overlap.
    opacity: parent.opacity * num(own("opacity"), 1),
  };
}

const r = (value: number) => Math.round(value * 1e4) / 1e4;
/** Path data for the basic shapes, so every shape is made the same way from a string. */
function shapePath(element: ElementLike): string | undefined {
  const at = (name: string, fallback = 0) => num(element.getAttribute(name), fallback);
  switch (element.tagName.toLowerCase()) {
    case "path": return element.getAttribute("d") ?? undefined;
    case "rect": {
      const x = at("x"), y = at("y"), w = at("width"), h = at("height");
      return w > 0 && h > 0 ? `M${r(x)} ${r(y)}h${r(w)}v${r(h)}h${r(-w)}Z` : undefined;
    }
    case "circle": case "ellipse": {
      const circle = element.tagName.toLowerCase() === "circle", rx = circle ? at("r") : at("rx"), ry = circle ? rx : at("ry");
      if (!(rx > 0 && ry > 0)) return undefined;
      const cx = at("cx"), cy = at("cy");
      return `M${r(cx - rx)} ${r(cy)}a${r(rx)} ${r(ry)} 0 1 0 ${r(2 * rx)} 0a${r(rx)} ${r(ry)} 0 1 0 ${r(-2 * rx)} 0Z`;
    }
  }
}

const MAX_DEPTH = 8;
/**
 * The shapes of a glyph, in order. `find` gives the element a `<use>` refers to by its id; `makePath` makes a path from SVG path data (`Path2D` in the page).
 * Presentation attributes inherit from `g` and `use` elements above them within the glyph; a shape with no fill is black, as in SVG.
 */
export function compileGlyph<P>(root: ElementLike, find: (id: string) => ElementLike | null | undefined, makePath: (d: string) => P): DrawOp<P>[] {
  const ops: DrawOp<P>[] = [];
  const walk = (element: ElementLike, parent: Style, matrix: Matrix, depth: number) => {
    if (depth > MAX_DEPTH) return;
    const tag = element.tagName.toLowerCase(), style = styled(element, parent);
    let here = multiply(matrix, parseTransform(element.getAttribute("transform")));
    if (tag === "g" || tag === "svg" || tag === "symbol") {
      for (let i = 0; i < element.children.length; i++) walk(element.children[i], style, here, depth + 1);
    } else if (tag === "use") {
      const href = element.getAttribute("href") ?? element.getAttribute("xlink:href"), id = href?.startsWith("#") ? href.slice(1) : undefined;
      const target = id ? find(id) : undefined;
      if (!target) return;
      here = multiply(here, [1, 0, 0, 1, num(element.getAttribute("x"), 0), num(element.getAttribute("y"), 0)]);
      walk(target, style, here, depth + 1);
    } else {
      const d = shapePath(element);
      if (!d) return;
      const fill = style.fill !== "none" ? style.fill : undefined, stroke = style.stroke !== "none" && style.width > 0 ? style.stroke : undefined;
      if (!fill && !stroke) return;
      ops.push({
        path: makePath(d), transform: here, fill, stroke, lineWidth: style.width, lineJoin: style.join, lineCap: style.cap,
        fillAlpha: style.fillOpacity * style.opacity, strokeAlpha: style.strokeOpacity * style.opacity,
      });
    }
  };
  // The root's own transform (none for the glyph groups) belongs to it, as does the style it sets.
  walk(root, DEFAULT_STYLE, IDENTITY, 0);
  return ops;
}

/** The area of a sheet to draw, in its units. */
export type View = { x0: number; y0: number; x1: number; y1: number };

/** How far a glyph reaches from its place, at scale 1, plus a margin for its outline. */
export const reachOf = (scale: number) => 20 * scale + 2;
/** Whether any of a glyph can fall in the view. A glyph drawn by code reaches as far as it says (`registerSprite`), which may be well past a def's 20. */
export const inView = ({ x, y, scale, icon }: Pick<Glyph, "x" | "y" | "scale"> & { icon?: string }, view: View) => {
  const own = icon === undefined ? undefined : registeredSprite(icon), reach = own === undefined ? reachOf(scale) : own * scale + 1;
  return x + reach >= view.x0 && x - reach <= view.x1 && y + reach >= view.y0 && y - reach <= view.y1;
};

/** The edges of a view are rounded outward to this many units, so a small move of the camera leaves the canvas as it is. */
export const VIEW_STEP = 50;
/**
 * The part of a sheet to draw glyphs over: what a viewport shows of it, with half a viewport more on each side, clipped to the sheet and rounded outward.
 * `x` and `y` move the sheet from the middle of the viewport; `width` and `height` are its size on screen.
 */
export function visibleView({ x, y, width, height, viewport, sheet, margin = 0.5 }: {
  x: number; y: number; width: number; height: number; viewport: { width: number; height: number }; sheet: { width: number; height: number };
  /** How much more than the viewport to take on each side, in viewports. */ margin?: number;
}): View {
  const scale = width / sheet.width;
  if (!(scale > 0) || !(viewport.width > 0) || !(viewport.height > 0)) return { x0: 0, y0: 0, x1: sheet.width, y1: sheet.height };
  const left = (viewport.width - width) / 2 + x, top = (viewport.height - height) / 2 + y;
  const marginX = viewport.width * margin / scale, marginY = viewport.height * margin / scale;
  const down = (v: number) => Math.floor(v / VIEW_STEP) * VIEW_STEP, up = (v: number) => Math.ceil(v / VIEW_STEP) * VIEW_STEP;
  const x0 = Math.max(0, down(-left / scale - marginX)), x1 = Math.min(sheet.width, up((viewport.width - left) / scale + marginX));
  const y0 = Math.max(0, down(-top / scale - marginY)), y1 = Math.min(sheet.height, up((viewport.height - top) / scale + marginY));
  // Entirely off the sheet: keep a sliver, so the canvas still has a size.
  return { x0: Math.min(x0, sheet.width), y0: Math.min(y0, sheet.height), x1: Math.max(x1, Math.min(x0, sheet.width)), y1: Math.max(y1, Math.min(y0, sheet.height)) };
}

/** Whether `outer` holds all of `inner`. */
export const covers = (outer: View, inner: View) => outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1;

/** Whether two views share any area. */
export const overlaps = (a: View, b: View) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** The side of a tile in CSS px, whatever the zoom. A pan then uploads a few small canvases, not one the size of the view. */
export const TILE = 512;
/** Tiles within this many of the view are drawn; tiles past `KEEP` are dropped. The gap stops a pan back and forth over an edge drawing it again. */
export const RING = 1;
export const KEEP = 2;

/** The side of a tile in sheet units at `scale` CSS px per unit. */
export const tileSpan = (scale: number) => TILE / scale;
/** The part of a sheet tile (i, j) holds, clipped to the sheet. */
export const tileView = (i: number, j: number, span: number, sheet: { width: number; height: number }): View => ({
  x0: i * span, y0: j * span, x1: Math.min(sheet.width, (i + 1) * span), y1: Math.min(sheet.height, (j + 1) * span),
});
/** The tiles that touch `view` and the `ring` tiles around it, as [i, j] from the sheet's top left. */
export function tilesAround(view: View, span: number, sheet: { width: number; height: number }, ring: number): [number, number][] {
  if (!(span > 0)) return [];
  const last = (size: number) => Math.max(0, Math.ceil(size / span - 1e-9) - 1);
  const i0 = Math.max(0, Math.floor(view.x0 / span + 1e-9) - ring), i1 = Math.min(last(sheet.width), Math.max(0, Math.ceil(view.x1 / span - 1e-9) - 1) + ring);
  const j0 = Math.max(0, Math.floor(view.y0 / span + 1e-9) - ring), j1 = Math.min(last(sheet.height), Math.max(0, Math.ceil(view.y1 / span - 1e-9) - 1) + ring);
  const tiles: [number, number][] = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) tiles.push([i, j]);
  return tiles;
}
/** The tiles nearest the middle of `view` first, so what is on screen is drawn before what is only near it. */
export function nearestFirst(tiles: [number, number][], view: View, span: number) {
  const cx = (view.x0 + view.x1) / 2 / span - 0.5, cy = (view.y0 + view.y1) / 2 / span - 0.5;
  const away = ([i, j]: [number, number]) => (i - cx) ** 2 + (j - cy) ** 2;
  return [...tiles].sort((a, b) => away(a) - away(b));
}
/** The backing size of a tile of `units` of sheet at `resolution` device px per unit; a hair under a whole pixel does not add one. */
export const tilePixels = (units: number, resolution: number) => Math.max(1, Math.ceil(units * resolution - 1e-6));

/** A canvas context of the page or of an offscreen canvas: the same drawing calls either way. */
export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws a glyph in its own units, centred on 0,0, with `context` already placed; `base` is that placement, for drawing that sets its own transform. */
type Paint = (context: Context, base: Matrix) => void;
type Source = { paint: Paint; reach: number };

/** Paints the shapes of a compiled glyph, each under `base`. */
function replay(context: Context, ops: readonly DrawOp<Path2D>[], base: Matrix) {
  for (const op of ops) {
    const [a, b, c, d, e, f] = multiply(base, op.transform);
    context.setTransform(a, b, c, d, e, f);
    if (op.fill) {
      context.globalAlpha = op.fillAlpha;
      context.fillStyle = op.fill;
      context.fill(op.path);
    }
    if (op.stroke) {
      context.globalAlpha = op.strokeAlpha;
      context.strokeStyle = op.stroke;
      context.lineWidth = op.lineWidth;
      context.lineJoin = op.lineJoin;
      context.lineCap = op.lineCap;
      context.stroke(op.path);
    }
  }
  context.globalAlpha = 1;
}

/** Glyphs drawn by code instead of an SVG def; they take the place of a def of the same name. */
const registry = new Map<string, Source>();
/** What the sprites of registered glyphs were drawn from, so drawing one again forgets them. */
const registered = new Map<string, Sprite | null>();
/**
 * Adds a glyph that is drawn by code, for a name in `Glyph.icon`. `draw` paints it in its own units centred on 0,0, the way a def would be, in
 * the colours of the `palette`, and `reach` is how far it can extend from the centre (outline included), which sizes its sprite.
 */
export function registerSprite(name: string, draw: (context: Context) => void, reach: number) {
  registry.set(name, { paint: (context, base) => { context.setTransform(...base); draw(context); context.globalAlpha = 1; }, reach });
  for (const key of [...registered.keys()]) if (key.startsWith(`${name}@`)) registered.delete(key);
}
/**
 * The picture of a registered glyph for drawing at `resolution` device px per unit (`side` units across, its centre at `reach` from the corner), the same
 * cached picture the glyph canvas draws from; null if `name` is not registered. For a moving thing to draw by `drawImage` without painting shapes each frame.
 */
export function spriteImage(name: string, resolution: number): { image: CanvasImageSource; side: number; reach: number } | null {
  const source = registry.get(name);
  if (!source) return null;
  const sprite = spriteOf(registered, name, source, bucketIndex(resolution));
  return sprite ? { image: sprite.image, side: sprite.pixels / sprite.resolution, reach: source.reach } : null;
}
/** The reach of a registered glyph, if `name` is one. */
export const registeredSprite = (name: string) => registry.get(name)?.reach;

/** What a glyph is drawn from, compiled once for the MapDefs element on the page (a render of MapDefs that replaced it compiles afresh). */
type Compiled = { elements: Map<string, Element>; glyphs: Map<string, Source | null>; sprites: Map<string, Sprite | null> };
const compiled = new WeakMap<Element, Compiled>();
function knownOf(defs: Element) {
  let known = compiled.get(defs);
  if (!known) {
    known = { elements: new Map(Array.from(defs.querySelectorAll("[id]"), (element) => [element.id, element])), glyphs: new Map(), sprites: new Map() };
    compiled.set(defs, known);
  }
  return known;
}
function opsOf(defs: Element, icon: string) {
  const known = knownOf(defs), { elements } = known, root = elements.get(icon);
  return root ? compileGlyph(root as ElementLike, (id) => elements.get(id) as ElementLike | undefined, (d) => new Path2D(d)) : [];
}
/** How to draw `icon`: from the registry if it is there, else from the shapes of its def; null if it has neither. */
function sourceOf(defs: Element, icon: string): Source | null {
  const own = registry.get(icon);
  if (own) return own;
  const known = knownOf(defs);
  let source = known.glyphs.get(icon);
  if (source === undefined) {
    const ops = opsOf(defs, icon);
    source = ops.length ? { paint: (context, base) => replay(context, ops, base), reach: reachOf(1) } : null;
    known.glyphs.set(icon, source);
  }
  return source;
}

/** The steps sprites are made at: a glyph is rasterized at the next step up from what it needs, so it is only ever drawn smaller and never blurs. */
export const SPRITE_STEP = 2 ** 0.25;
/** The side of the biggest sprite, in device px; a glyph that would need more is drawn from its shapes. */
export const MAX_SPRITE = 512;
/** The step (a whole number) at or above `resolution` px per unit. A hair over a step does not climb to the next. */
export const bucketIndex = (resolution: number) => Math.ceil(Math.log(Math.max(resolution, 1e-6)) / Math.log(SPRITE_STEP) - 1e-6);
/** The px per unit of a step. */
export const bucketResolution = (index: number) => SPRITE_STEP ** index;
/** The side of a sprite, in px, of a glyph reaching `reach` units from its centre in all directions. */
export const spritePixels = (reach: number, resolution: number) => Math.max(1, Math.ceil(2 * reach * resolution - 1e-6));

type Sprite = { image: CanvasImageSource; pixels: number; resolution: number };
/** The most sprites kept per page; past it they are made again as needed. */
const MAX_SPRITES = 600;
function makeCanvas(pixels: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(pixels, pixels);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  return canvas;
}
/** The glyph drawn once at a step's resolution, with room all round for its outline. */
function spriteOf(store: Map<string, Sprite | null>, icon: string, source: Source, index: number): Sprite | null {
  const key = `${icon}@${index}`, kept = store.get(key);
  if (kept !== undefined) return kept;
  const resolution = bucketResolution(index), pixels = spritePixels(source.reach, resolution);
  let sprite: Sprite | null = null;
  const context = pixels <= MAX_SPRITE ? (makeCanvas(pixels) as HTMLCanvasElement | OffscreenCanvas).getContext("2d") as Context | null : null;
  if (context) {
    const middle = source.reach * resolution;
    source.paint(context, [resolution, 0, 0, resolution, middle, middle]);
    sprite = { image: context.canvas as CanvasImageSource, pixels, resolution };
  }
  if (store.size >= MAX_SPRITES) store.clear();
  store.set(key, sprite);
  return sprite;
}

type Layer = readonly Glyph[];
export function drawGlyphs(canvas: HTMLCanvasElement, layers: readonly Layer[], defs: Element, view: View, resolution: number) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const known = knownOf(defs);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  for (const layer of layers) {
    for (const glyph of layer) {
      if (!inView(glyph, view)) continue;
      const source = sourceOf(defs, glyph.icon);
      if (!source) continue;
      const angle = (glyph.angle ?? 0) * Math.PI / 180, c = Math.cos(angle) * glyph.scale, s = Math.sin(angle) * glyph.scale;
      // base × translate(x y) × scale(s) × rotate(angle)
      const place: Matrix = [c * resolution, s * resolution, -s * resolution, c * resolution, (glyph.x - view.x0) * resolution, (glyph.y - view.y0) * resolution];
      // The sprite is made for the px per glyph unit this tile needs, and drawn at its own size under the placement, so rotation carries over.
      const sprite = spriteOf(registry.has(glyph.icon) ? registered : known.sprites, glyph.icon, source, bucketIndex(resolution * glyph.scale));
      if (sprite) {
        context.setTransform(...place);
        const side = sprite.pixels / sprite.resolution;
        context.drawImage(sprite.image, -source.reach, -source.reach, side, side);
      } else source.paint(context, place);
    }
  }
  context.globalAlpha = 1;
  context.setTransform(1, 0, 0, 1, 0, 0);
}

/** Milliseconds of tile drawing a frame; one tile is always drawn, so a slow one still gets done. */
const BUDGET = 6;
type Tile = { canvas: HTMLCanvasElement; scale: string; view: View };
/**
 * The glyphs of `layers`, drawn in order on tiles of `TILE` CSS px, for the tiles near `view` of a sheet `width` × `height` units (the whole sheet when it is left out).
 * It fills the sheet it sits in, so it goes inside a positioned element the size of the sheet. `pixelScale` is the screen px per unit the sheet is laid out at;
 * without it the host measures its parent. Tiles are drawn a few a frame, nearest the middle first, and kept while the scale stays, so a pan draws only the new edge.
 * After a zoom the old tiles stay (scaled with the sheet) until the new ones are all drawn.
 */
export const GlyphCanvas = memo(function GlyphCanvas({ layers, width, height, view, pixelScale }: {
  layers: readonly Layer[]; width: number; height: number; view?: View; pixelScale?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef<{ layers?: readonly Layer[]; tiles: Map<string, Tile>; frame: number }>({ tiles: new Map(), frame: 0 });
  const x0 = view?.x0 ?? 0, y0 = view?.y0 ?? 0, x1 = view?.x1 ?? width, y1 = view?.y1 ?? height;
  useLayoutEffect(() => {
    const element = host.current, here = state.current;
    if (!element) return;
    const scale = pixelScale ?? element.clientWidth / width;
    if (!(scale > 0) || !(width > 0) || !(height > 0)) return;
    const ratio = window.devicePixelRatio || 1, resolution = scale * ratio, current = `${scale}@${ratio}`;
    const sheet = { width, height }, span = tileSpan(scale), area: View = { x0, y0, x1, y1 };
    const drop = (key: string) => { here.tiles.get(key)?.canvas.remove(); here.tiles.delete(key); };
    // New glyphs replace what was drawn; at a new scale the old tiles wait for the new ones.
    if (here.layers !== layers) for (const key of [...here.tiles.keys()]) drop(key);
    here.layers = layers;
    const key = (i: number, j: number) => `${current}/${i},${j}`;
    const keep = new Set(tilesAround(area, span, sheet, KEEP).map(([i, j]) => key(i, j)));
    for (const [name, tile] of [...here.tiles]) if (tile.scale === current && !keep.has(name)) drop(name);
    const queue = nearestFirst(tilesAround(area, span, sheet, RING), area, span).filter(([i, j]) => !here.tiles.has(key(i, j)));
    cancelAnimationFrame(here.frame);
    const next = () => {
      const defs = document.querySelector(".map-defs");
      if (!defs) { here.frame = requestAnimationFrame(next); return; }
      const start = performance.now();
      while (queue.length) {
        const [i, j] = queue.shift()!, tile = tileView(i, j, span, sheet), canvas = document.createElement("canvas");
        canvas.width = tilePixels(tile.x1 - tile.x0, resolution);
        canvas.height = tilePixels(tile.y1 - tile.y0, resolution);
        drawGlyphs(canvas, layers, defs, tile, resolution);
        Object.assign(canvas.style, {
          position: "absolute", display: "block", pointerEvents: "none", userSelect: "none",
          left: `${tile.x0 / width * 100}%`, top: `${tile.y0 / height * 100}%`, width: `${(tile.x1 - tile.x0) / width * 100}%`, height: `${(tile.y1 - tile.y0) / height * 100}%`,
        });
        element.append(canvas);
        here.tiles.set(key(i, j), { canvas, scale: current, view: tile });
        if (performance.now() - start > BUDGET) break;
      }
      // An old tile goes once nothing still to draw overlaps it, so glyphs are never shown twice at two scales for longer than that.
      const waiting = queue.map(([i, j]) => tileView(i, j, span, sheet));
      for (const [name, tile] of [...here.tiles]) if (tile.scale !== current && !waiting.some((view) => overlaps(view, tile.view))) drop(name);
      if (queue.length) here.frame = requestAnimationFrame(next);
    };
    next();
    return () => cancelAnimationFrame(here.frame);
  }, [layers, width, height, x0, y0, x1, y1, pixelScale]);
  useEffect(() => { const here = state.current; return () => { for (const { canvas } of here.tiles.values()) canvas.remove(); here.tiles.clear(); here.layers = undefined; }; }, []);
  return <div ref={host} data-layer="glyphs" aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", userSelect: "none" }} />;
});
