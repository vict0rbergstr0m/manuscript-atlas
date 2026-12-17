import { useEffect, useState } from "react";
import type { World } from "../../lib/map-gen";
import { palette } from "../../lib/map-style";

/**
 * The soft layers of a world (hillshade, the heart of a forest), blurred once into pictures. A live blur over the sheet's units was rasterized
 * again on the CPU at every zoom; a picture is uploaded once and the browser only scales it.
 */
type Shape = { d: string; fill: string; alpha: number };
/** The blur of the `#map-soft` filter, in sheet units. */
export const BLUR = 4;
/** What the picture may cost: at most this many pixels, and at most this many per sheet unit. */
export const MAX_PIXELS = 4_000_000;
export const MAX_RESOLUTION = 2;
/** Room around the sheet, so the blur has what it takes from past the edge (three deviations). */
const PAD = BLUR * 3;

/** The picture's pixels per sheet unit. */
export const resolutionOf = (width: number, height: number) =>
  Math.min(MAX_RESOLUTION, Math.sqrt(MAX_PIXELS / ((width + 2 * PAD) * (height + 2 * PAD))));

/** The shapes of the two layers, filled as globals.css fills `.sd`, `.sl` and `.fh`. */
export function softShapes(world: Pick<World, "areas">): { shade: Shape[]; heart: Shape[] } {
  const { shade, forestHeart } = world.areas;
  return {
    shade: [...shade.dark.map((d) => ({ d, fill: palette.ink.umber, alpha: 0.08 })), ...shade.light.map((d) => ({ d, fill: palette.paper.light, alpha: 0.22 }))],
    heart: [{ d: forestHeart, fill: palette.forest.heart, alpha: 0.16 }],
  };
}

/** The shapes blurred, as a picture of the sheet and `PAD` around it; null when there is nothing to draw or no blur in this browser. */
function paint(shapes: Shape[], width: number, height: number) {
  return new Promise<string | null>((done) => {
    if (!shapes.some(({ d }) => d)) { done(null); return; }
    const resolution = resolutionOf(width, height), canvas = document.createElement("canvas");
    canvas.width = Math.ceil((width + 2 * PAD) * resolution);
    canvas.height = Math.ceil((height + 2 * PAD) * resolution);
    const context = canvas.getContext("2d");
    if (!context || typeof context.filter !== "string") { done(null); return; }
    context.setTransform(resolution, 0, 0, resolution, PAD * resolution, PAD * resolution);
    for (const { d, fill, alpha } of shapes) {
      if (!d) continue;
      context.globalAlpha = alpha;
      context.fillStyle = fill;
      context.fill(new Path2D(d));
    }
    // The blur is the whole picture's, so it is applied by drawing the shapes over once more through the filter.
    const blurred = document.createElement("canvas");
    blurred.width = canvas.width;
    blurred.height = canvas.height;
    const out = blurred.getContext("2d")!;
    out.filter = `blur(${BLUR * resolution}px)`;
    out.drawImage(canvas, 0, 0);
    blurred.toBlob((blob) => done(blob ? URL.createObjectURL(blob) : null));
  });
}

/** A soft layer's picture, placed with `PAD` around the sheet. */
export type SoftImage = { href: string; x: number; y: number; width: number; height: number };
/**
 * The pictures of a world's soft layers: undefined until they are made, null where this browser cannot blur a canvas (the layers then keep the
 * filter); `shade` and `heart` are null for a layer with nothing in it. Made once per world, and the old ones freed.
 */
export function useSoftLayers(world: World, enabled = true): { shade: SoftImage | null; heart: SoftImage | null } | null | undefined {
  const [made, setMade] = useState<{ world: World; layers: { shade: SoftImage | null; heart: SoftImage | null } | null }>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const urls: string[] = [];
    const { shade, heart } = softShapes(world), { width, height } = world;
    const place = (href: string | null): SoftImage | null => href ? { href, x: -PAD, y: -PAD, width: width + 2 * PAD, height: height + 2 * PAD } : null;
    const supported = typeof document.createElement("canvas").getContext("2d")?.filter === "string";
    (supported ? Promise.all([paint(shade, width, height), paint(heart, width, height)]) : Promise.resolve(undefined)).then((hrefs) => {
      for (const href of hrefs ?? []) if (href) urls.push(href);
      if (live) setMade({ world, layers: hrefs ? { shade: place(hrefs[0]), heart: place(hrefs[1]) } : null });
      else urls.forEach((href) => URL.revokeObjectURL(href));
    });
    return () => { live = false; urls.forEach((href) => URL.revokeObjectURL(href)); };
  }, [world, enabled]);
  return enabled && made?.world === world ? made.layers : undefined;
}
