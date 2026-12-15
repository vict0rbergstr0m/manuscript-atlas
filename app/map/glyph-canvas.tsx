import { memo, useLayoutEffect, useRef } from "react";
import type { Glyph } from "../../lib/map-gen";

/**
 * The trees, peaks and houses of a sheet, drawn on a <canvas>. As SVG each is a <use>, a shadow tree of its own that Firefox walks on every
 * repaint and hit test; thousands of them cost more than all the rest of the map. Here the shapes of each glyph in `MapDefs` are compiled once
 * to canvas paths and drawn at the sheet's resolution whenever the view settles.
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
/** Whether any of a glyph can fall in the view. */
export const inView = ({ x, y, scale }: Pick<Glyph, "x" | "y" | "scale">, view: View) => {
  const reach = reachOf(scale);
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

export const MAX_SIDE = 8192;
export const MAX_PIXELS = 16_777_216;
/**
 * The backing size of a canvas for `units` of sheet at `scale` CSS px per unit on a screen of `ratio` device px per CSS px, and the
 * device px per unit it draws at. A canvas past the limits is drawn at a lower resolution, the same in both directions.
 */
export function canvasSize(unitsWide: number, unitsHigh: number, scale: number, ratio: number) {
  const wanted = Math.max(scale * ratio, 1e-6);
  let resolution = wanted;
  const w = unitsWide * wanted, h = unitsHigh * wanted;
  if (w > MAX_SIDE) resolution = Math.min(resolution, MAX_SIDE / unitsWide);
  if (h > MAX_SIDE) resolution = Math.min(resolution, MAX_SIDE / unitsHigh);
  if (w * h > MAX_PIXELS) resolution = Math.min(resolution, Math.sqrt(MAX_PIXELS / (unitsWide * unitsHigh)));
  // Rounding up could push a side or the total past a limit by a pixel; the floor keeps within.
  const width = Math.max(1, Math.min(MAX_SIDE, Math.floor(unitsWide * resolution + 1e-6))), height = Math.max(1, Math.min(MAX_SIDE, Math.floor(unitsHigh * resolution + 1e-6)));
  return { width, height, resolution: width / unitsWide > height / unitsHigh ? height / unitsHigh : width / unitsWide };
}

/** What a glyph is drawn from, compiled once for the MapDefs element on the page (a render of MapDefs that replaced it compiles afresh). */
type Compiled = { elements: Map<string, Element>; glyphs: Map<string, DrawOp<Path2D>[]> };
const compiled = new WeakMap<Element, Compiled>();
function opsOf(defs: Element, icon: string) {
  let known = compiled.get(defs);
  if (!known) {
    known = { elements: new Map(Array.from(defs.querySelectorAll("[id]"), (element) => [element.id, element])), glyphs: new Map() };
    compiled.set(defs, known);
  }
  let ops = known.glyphs.get(icon);
  if (!ops) {
    const { elements } = known, root = elements.get(icon);
    ops = root ? compileGlyph(root as ElementLike, (id) => elements.get(id) as ElementLike | undefined, (d) => new Path2D(d)) : [];
    known.glyphs.set(icon, ops);
  }
  return ops;
}

type Layer = readonly Glyph[];
function draw(canvas: HTMLCanvasElement, layers: readonly Layer[], defs: Element, view: View, resolution: number) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const layer of layers) {
    for (const glyph of layer) {
      if (!inView(glyph, view)) continue;
      const ops = opsOf(defs, glyph.icon);
      if (!ops.length) continue;
      const angle = (glyph.angle ?? 0) * Math.PI / 180, c = Math.cos(angle) * glyph.scale, s = Math.sin(angle) * glyph.scale;
      // base × translate(x y) × scale(s) × rotate(angle)
      const place: Matrix = [c * resolution, s * resolution, -s * resolution, c * resolution, (glyph.x - view.x0) * resolution, (glyph.y - view.y0) * resolution];
      for (const op of ops) {
        const [a, b, cc, d, e, f] = multiply(place, op.transform);
        context.setTransform(a, b, cc, d, e, f);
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
    }
  }
  context.globalAlpha = 1;
  context.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * The glyphs of `layers`, drawn in order, over `view` of a sheet `width` × `height` units (the whole sheet when it is left out). It fills that part of
 * the sheet it sits in, so it goes inside a positioned element the size of the sheet. `pixelScale` is the screen px per unit the sheet is laid out at;
 * without it the canvas measures its parent. It draws again only when one of its inputs changes.
 */
export const GlyphCanvas = memo(function GlyphCanvas({ layers, width, height, view, pixelScale }: {
  layers: readonly Layer[]; width: number; height: number; view?: View; pixelScale?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const x0 = view?.x0 ?? 0, y0 = view?.y0 ?? 0, x1 = view?.x1 ?? width, y1 = view?.y1 ?? height;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const area: View = { x0, y0, x1, y1 };
    const scale = pixelScale ?? (element.parentElement ? element.parentElement.clientWidth / width : 0);
    if (!(scale > 0) || x1 <= x0 || y1 <= y0) return;
    const { width: w, height: h, resolution } = canvasSize(x1 - x0, y1 - y0, scale, window.devicePixelRatio || 1);
    if (element.width !== w) element.width = w;
    if (element.height !== h) element.height = h;
    let frame = 0;
    const paint = () => {
      const defs = document.querySelector(".map-defs");
      if (!defs) { frame = requestAnimationFrame(paint); return; }
      draw(element, layers, defs, area, resolution);
    };
    paint();
    return () => cancelAnimationFrame(frame);
  }, [layers, width, x0, y0, x1, y1, pixelScale]);
  return <canvas ref={canvas} data-layer="glyphs" aria-hidden="true" style={{
    position: "absolute", display: "block", pointerEvents: "none", userSelect: "none",
    left: `${x0 / width * 100}%`, top: `${y0 / height * 100}%`, width: `${(x1 - x0) / width * 100}%`, height: `${(y1 - y0) / height * 100}%`,
  }} />;
});
