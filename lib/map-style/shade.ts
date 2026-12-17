import { LIGHT } from "./palette";

/** A tiny smoothstep, for the curves below. */
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A box blur of radius 1, once along each axis, with the edge samples repeated. */
export function blur3(grid: ArrayLike<number>, cols: number, rows: number): Float32Array {
  const tmp = new Float32Array(cols * rows), out = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    tmp[i] = (grid[i - (c > 0 ? 1 : 0)] + grid[i] + grid[i + (c < cols - 1 ? 1 : 0)]) / 3;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    out[i] = (tmp[i - (r > 0 ? cols : 0)] + tmp[i] + tmp[i + (r < rows - 1 ? cols : 0)]) / 3;
  }
  return out;
}

/**
 * Hill shading of a height grid, the way a cartographer's Imhof relief is lit: how much each sample's slope faces the light (`light` is the
 * direction light comes FROM, a unit vector in sheet space) against how much it turns away. Each value is in -1 (the deepest shadow) to 1
 * (lit full on), 0 on the flat. The slope is exaggerated more on high ground than on the plains, so ranges and hills read and plains stay calm;
 * water (height below 0) is 0 whatever its slope. `step` is the distance between samples, in the units the heights change over.
 */
export function hillShade(e: ArrayLike<number>, cols: number, rows: number, step: number, light: readonly [number, number] = LIGHT, exaggeration = 170): Float32Array {
  const h = blur3(e, cols, rows), out = new Float32Array(cols * rows);
  const at = (c: number, r: number) => h[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, here = e[i];
    const land = smooth(-0.01, 0.04, here);
    if (land <= 0) continue;
    const gx = (at(c + 1, r) - at(c - 1, r)) / (2 * step), gy = (at(c, r + 1) - at(c, r - 1)) / (2 * step);
    // A face that rises away from the light (towards the south-east) catches it.
    const facing = -(gx * light[0] + gy * light[1]);
    const gain = exaggeration * (0.25 + 0.75 * smooth(0.35, 0.75, here));
    out[i] = Math.tanh(facing * gain) * land;
  }
  return out;
}
