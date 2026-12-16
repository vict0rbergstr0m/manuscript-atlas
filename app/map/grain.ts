import { useEffect, useState } from "react";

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
