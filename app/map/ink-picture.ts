import { useEffect, useState, type RefObject } from "react";

/**
 * Anything with many paths, or wide or translucent strokes, is painted once into a canvas and shown as a picture: a live SVG path is redrawn at every
 * frame of a pan, a picture is uploaded once and only moved. `usePicture` paints what `paint` says into a canvas the size of `box` (in sheet units,
 * at a resolution that keeps the canvas under `maxPixels`), with the colours read from the stylesheet at `probe`, and gives the picture back when it is
 * ready: null until then, and where a canvas is missing, so the caller draws live paths meanwhile. `paint` must be stable between renders (memoize it).
 */

export type Box = { x: number; y: number; width: number; height: number };
export type Picture = Box & { href: string };

/** What a painter draws with: path data in sheet units, in colours (CSS custom properties through `css`) and alphas. */
export type Ink = {
  context: CanvasRenderingContext2D;
  /** Canvas pixels per sheet unit. */
  resolution: number;
  /** The value of a custom property of the sheet, black where it has none. */
  css: (name: string) => string;
  fill: (d: string, color: string | CanvasPattern, alpha?: number) => void;
  stroke: (d: string, color: string | CanvasPattern, alpha: number, width: number, cap?: CanvasLineCap) => void;
  /** A pattern that repeats every `width` by `height` units, drawn by `draw` in sheet units from the tile's corner. */
  tile: (width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) => CanvasPattern | null;
};

export function usePicture(paint: (ink: Ink) => void, box: Box | null, probe: RefObject<SVGGElement | null>, maxPixels = 9_000_000, maxResolution = 4): Picture | null {
  const [picture, setPicture] = useState<Picture | null>(null);
  useEffect(() => {
    const element = probe.current;
    if (!box || !element || typeof document === "undefined") return;
    let href: string | null = null, live = true;
    const style = getComputedStyle(element);
    const resolution = Math.min(maxResolution, Math.sqrt(maxPixels / (box.width * box.height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(box.width * resolution);
    canvas.height = Math.ceil(box.height * resolution);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(resolution, 0, 0, resolution, -box.x * resolution, -box.y * resolution);
    const ink: Ink = {
      context, resolution,
      css: (name) => style.getPropertyValue(name).trim() || "#000",
      fill: (d, color, alpha = 1) => { if (!d) return; context.globalAlpha = alpha; context.fillStyle = color; context.fill(new Path2D(d)); },
      stroke: (d, color, alpha, width, cap = "round") => {
        if (!d) return;
        context.globalAlpha = alpha; context.strokeStyle = color; context.lineWidth = width; context.lineCap = cap; context.lineJoin = "round";
        context.stroke(new Path2D(d));
      },
      tile: (width, height, draw) => {
        const pw = Math.max(1, Math.round(width * resolution)), ph = Math.max(1, Math.round(height * resolution)), piece = document.createElement("canvas");
        piece.width = pw; piece.height = ph;
        const inner = piece.getContext("2d");
        if (!inner) return null;
        inner.scale(pw / width, ph / height);
        draw(inner);
        const pattern = context.createPattern(piece, "repeat");
        // the tile is `pw` pixels across but `width` units: the pattern lives in the units of the canvas, so shrink it by what the picture's own scale adds
        pattern?.setTransform(new DOMMatrix().scale(width / pw, height / ph));
        return pattern;
      },
    };
    paint(ink);
    context.globalAlpha = 1;
    canvas.toBlob((blob) => {
      if (!live || !blob) return;
      href = URL.createObjectURL(blob);
      setPicture({ href, ...box });
    });
    return () => { live = false; if (href) URL.revokeObjectURL(href); setPicture(null); };
  }, [paint, box, probe, maxPixels, maxResolution]);
  return picture;
}
