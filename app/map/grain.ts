import { useEffect, useState } from "react";
import { fbm, vnoise } from "../../lib/map-gen/noise";
import { palette, smooth } from "../../lib/map-style";

/**
 * The paper's grain: a small tile of seeded noise, made once and shown as a repeating background of the terrain. As an SVG filter over the
 * sheet it was rasterized again at every zoom; as an image it is uploaded once and the browser only repeats it.
 */
export const GRAIN_SIZE = 256;

/** Seeded, so the grain is the same on every load. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Brown dots (the old filter's rgb .23 .18 .13) of up to half alpha, shown at opacity .35: each pixel's alpha has both folded in. */
export function grainPixels(size = GRAIN_SIZE) {
  const next = random(3), data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    // Two octaves, centred on a half as fractal noise is.
    const noise = 0.5 + ((next() - 0.5) + (next() - 0.5) * 0.5) / 1.5;
    data.set([59, 46, 33, Math.round(255 * 0.5 * 0.35 * noise)], i * 4);
  }
  return data;
}

let url: Promise<string> | undefined;
/** The tile as an object URL, made on first use. */
function grainUrl() {
  url ??= new Promise<string>((done, fail) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = GRAIN_SIZE;
    const context = canvas.getContext("2d");
    if (!context) { fail(new Error("no canvas")); return; }
    context.putImageData(new ImageData(grainPixels(), GRAIN_SIZE, GRAIN_SIZE), 0, 0);
    canvas.toBlob((blob) => blob ? done(URL.createObjectURL(blob)) : fail(new Error("no image")));
  });
  return url;
}

/** The CSS `url()` of the grain tile once it is made, for the `--grain` variable of the terrain. */
export function useGrain() {
  const [grain, setGrain] = useState<string>();
  useEffect(() => {
    let live = true;
    grainUrl().then((src) => live && setGrain(`url(${src})`), () => {});
    return () => { live = false; };
  }, []);
  return grain;
}

/** Pixels per sheet unit of the paper's stains: they are broad and soft, so a coarse picture is enough, and stretched it stays smooth. */
export const PAPER_RESOLUTION = 0.5;

/**
 * The paper's marks, over the grain: broad faint stains (water and age), a few darker foxing spots, and a darker edge round the sheet that the stains
 * crowd into, as the edge of old paper does. Brown at varying alpha; seeded, so the same sheet is stained the same way each time.
 */
export function paperPixels(width: number, height: number, seed = 3, resolution = PAPER_RESOLUTION) {
  const w = Math.max(1, Math.ceil(width * resolution)), h = Math.max(1, Math.ceil(height * resolution)), data = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  const [sr, sg, sb] = [palette.stain.base, palette.stain.vignette].map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const reach = Math.min(width, height) * 0.16;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const x = (px + 0.5) / resolution, y = (py + 0.5) / resolution;
    // Stains: a broad cloud, thresholded so that it forms patches with soft edges rather than an even haze, and a ring-edged blotch or two.
    const cloud = fbm(x / 210, y / 210, seed + 50), patch = Math.max(0, cloud - 0.5) * 2;
    const blot = fbm(x / 70, y / 70, seed + 60), ring = Math.max(0, 1 - Math.abs(blot - 0.62) * 14);
    const fox = vnoise(x / 6, y / 6, seed + 70), spot = fox > 0.86 ? (fox - 0.86) * 7 * smooth(0.5, 0.8, fbm(x / 120, y / 120, seed + 80)) : 0;
    const stain = Math.min(0.2, patch * 0.22 + ring * 0.05 * patch + spot * 0.12);
    // The edge: distance to the nearest side, wavering, darkest at the very edge.
    const edge = Math.min(x, y, width - x, height - y) + (fbm(x / 40, y / 40, seed + 90) - 0.5) * reach * 0.5;
    const rim = (1 - smooth(0, reach, edge)) ** 1.4 * 0.26 + (1 - smooth(0, reach * 2.6, edge)) * 0.05;
    // The edge is composed over the stains.
    const a = rim + stain * (1 - rim);
    if (a <= 0.002) continue;
    const mix = rim / (a || 1), o = (py * w + px) * 4;
    data[o] = sr[0] + (sg[0] - sr[0]) * mix; data[o + 1] = sr[1] + (sg[1] - sr[1]) * mix; data[o + 2] = sr[2] + (sg[2] - sr[2]) * mix; data[o + 3] = a * 255;
  }
  return { width: w, height: h, data };
}

const papers = new Map<string, Promise<string>>();
/** The stains of a sheet of this size as an object URL, made on first use and kept (a sheet is drawn in several places, and zoomed without being made again). */
export function usePaperImage(width: number, height: number, enabled = true) {
  const [href, setHref] = useState<string>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const key = `${width}x${height}`;
    let made = papers.get(key);
    if (!made) {
      made = new Promise<string>((done, fail) => {
        const pixels = paperPixels(width, height), canvas = document.createElement("canvas");
        canvas.width = pixels.width;
        canvas.height = pixels.height;
        const context = canvas.getContext("2d");
        if (!context) { fail(new Error("no canvas")); return; }
        context.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
        canvas.toBlob((blob) => blob ? done(URL.createObjectURL(blob)) : fail(new Error("no image")));
      });
      papers.set(key, made);
      if (papers.size > 6) papers.delete(papers.keys().next().value!);
    }
    made.then((src) => live && setHref(src), () => {});
    return () => { live = false; };
  }, [width, height, enabled]);
  return enabled ? href : undefined;
}
