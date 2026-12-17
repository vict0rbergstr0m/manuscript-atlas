import { vnoise } from "../map-gen/noise";
import type { ReliefGrid } from "../map-gen/relief-grid";
import { palette } from "./palette";
import { SHORE_RANGE } from "../map-gen/shore";
import { hillShade, smooth } from "./shade";

/**
 * The painted base of a world, as pixels: hill shading, a faint tint by height, then the watercolour washes of forest and marsh and a granulation
 * over them. The water is painted too, by its distance from the shore: teal in the shallows with a faint stipple, slate far out, and a lake darker at
 * its shore and lighter in the middle. Ink and wash: every colour is a thin glaze over the paper, so the pixels are mostly transparent and the paper shows through. Pure
 * and seeded by the ground's own seed, so it is the same on every load.
 */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };

/** Pixels per sheet unit. One is enough for a wash, whose edges are soft, and keeps the build to a few milliseconds. */
export const BASE_RESOLUTION = 1;

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

const TILE = 128;
const tiles = new Map<number, Float32Array>();
/** Seeded white noise in -1..1, wrapped, for the grain of a wash. */
function grainTile(seed: number) {
  let tile = tiles.get(seed);
  if (!tile) {
    tile = new Float32Array(TILE * TILE);
    let s = (seed * 2654435761) >>> 0 || 1;
    for (let i = 0; i < tile.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; tile[i] = (s / 4294967296) * 2 - 1; }
    tiles.set(seed, tile);
    if (tiles.size > 4) tiles.delete(tiles.keys().next().value!);
  }
  return tile;
}

/** A coarse field of smooth noise (0..1) over the sheet, for the wavering of an edge and the blotches of a wash; made once per seed and size. */
const NOISE_STEP = 3;
const fields = new Map<string, { a: Float32Array; b: Float32Array; cols: number; rows: number }>();
function noiseFields(width: number, height: number, seed: number) {
  const key = `${seed}:${width}x${height}`;
  let hit = fields.get(key);
  if (!hit) {
    const cols = Math.ceil(width / NOISE_STEP) + 2, rows = Math.ceil(height / NOISE_STEP) + 2, a = new Float32Array(cols * rows), b = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * NOISE_STEP, y = r * NOISE_STEP, i = r * cols + c;
      // a: the wander of an edge (about 20 px a wave, with a finer ripple); b: blotches of pigment (about 60 px).
      a[i] = vnoise(x / 18, y / 18, seed + 31) * 0.65 + vnoise(x / 7, y / 7, seed + 32) * 0.35;
      b[i] = vnoise(x / 55, y / 55, seed + 33) * 0.7 + vnoise(x / 22, y / 22, seed + 34) * 0.3;
    }
    hit = { a, b, cols, rows };
    fields.set(key, hit);
    if (fields.size > 3) fields.delete(fields.keys().next().value!);
  }
  return hit;
}

/** Linear interpolation of a grid at fractional (gx, gy), clamped to its edges. */
function bilinear(grid: ArrayLike<number>, cols: number, rows: number, gx: number, gy: number) {
  const x = gx < 0 ? 0 : gx > cols - 1 ? cols - 1 : gx, y = gy < 0 ? 0 : gy > rows - 1 ? rows - 1 : gy;
  const x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < cols ? x0 + 1 : x0, y1 = y0 + 1 < rows ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
  const top = grid[y0 * cols + x0] * (1 - fx) + grid[y0 * cols + x1] * fx, bottom = grid[y1 * cols + x0] * (1 - fx) + grid[y1 * cols + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/** How strong each glaze is, at most (alpha of its colour over the paper). */
const GLAZE = { shadow: 0.6, light: 0.4, tintLow: 0.13, tintHigh: 0.17, tintPeak: 0.24, forest: 0.4, forestHeart: 0.3, forestPool: 0.26, marsh: 0.36, marshPool: 0.22 };

/** The glazes of water, by distance from the shore at a quarter px: premultiplied colour and alpha for the sea and for a lake, and how thickly the shallows are stippled. */
const RAMP = 4;
function waterRamps() {
  const size = SHORE_RANGE * RAMP + 1, sea = new Float32Array(size * 4), lake = new Float32Array(size * 4), stipple = new Float32Array(size);
  const k = { shallow: rgb(palette.sea.shallow), deep: rgb(palette.sea.deep), rim: rgb(palette.sea.lakeRim), heart: rgb(palette.sea.lakeHeart) };
  for (let i = 0; i < size; i++) {
    const d = i / RAMP, fade = smooth(0, 1.2, d);
    for (const [out, glazes] of [[sea, [[k.shallow, 0.5 * (1 - smooth(0, 30, d))], [k.deep, 0.5 * smooth(16, SHORE_RANGE, d)]]], [lake, [[k.rim, 0.4 * (1 - smooth(0, 16, d))], [k.heart, 0.26 * smooth(8, 26, d)]]]] as const) {
      let R = 0, G = 0, B = 0, A = 0;
      for (const [c, a] of glazes) { const alpha = a * fade; R = c[0] * alpha + R * (1 - alpha); G = c[1] * alpha + G * (1 - alpha); B = c[2] * alpha + B * (1 - alpha); A = alpha + A * (1 - alpha); }
      out[i * 4] = R; out[i * 4 + 1] = G; out[i * 4 + 2] = B; out[i * 4 + 3] = A;
    }
    stipple[i] = 0.2 * smooth(1, 5, d) * (1 - smooth(11, 26, d));
  }
  return { sea, lake, stipple };
}
let ramps: ReturnType<typeof waterRamps> | undefined;

export function paintBase(relief: ReliefGrid, width: number, height: number, resolution = BASE_RESOLUTION): Pixels {
  const w = Math.max(1, Math.ceil(width * resolution)), h = Math.max(1, Math.ceil(height * resolution)), data = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  const { cols, rows, step, seed } = relief, count = cols * rows, shade = hillShade(relief.e, cols, rows, step);
  const noise = noiseFields(width, height, seed), grain = grainTile(seed + 7), water = (ramps ??= waterRamps()), dot = rgb(palette.sea.ripple);
  const C = {
    shadow: rgb(palette.relief.shadow), light: rgb(palette.relief.light), low: rgb(palette.tint.low), high: rgb(palette.tint.high), peak: rgb(palette.tint.peak),
    forest: rgb(palette.wash.forest), forestEdge: rgb(palette.wash.forestEdge), forestHeart: rgb(palette.wash.forestHeart), marsh: rgb(palette.wash.marsh), marshEdge: rgb(palette.wash.marshEdge),
  };

  // 1 and 2, the shading and the tint, change slowly: they are composed at the grid's own samples (premultiplied) and only interpolated per pixel.
  const gr = new Float32Array(count), gg = new Float32Array(count), gb = new Float32Array(count), ga = new Float32Array(count);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, e = relief.e[i], land = smooth(-0.01, 0.04, e);
    if (land <= 0) continue;
    let R = 0, G = 0, B = 0, A = 0;
    const over = (k: [number, number, number], a: number) => { if (a <= 0) return; R = k[0] * a + R * (1 - a); G = k[1] * a + G * (1 - a); B = k[2] * a + B * (1 - a); A = a + A * (1 - a); };
    const s = shade[i];
    if (s < 0) over(C.shadow, -s * GLAZE.shadow); else over(C.light, s * GLAZE.light);
    const m = (0.85 + (bilinear(noise.b, noise.cols, noise.rows, (c * step) / NOISE_STEP, (r * step) / NOISE_STEP) - 0.5) * 0.6) * land;
    over(C.low, GLAZE.tintLow * (1 - smooth(0.28, 0.55, e)) * m);
    over(C.high, GLAZE.tintHigh * smooth(0.42, 0.75, e) * (1 - smooth(0.9, 1.2, e)) * m);
    over(C.peak, GLAZE.tintPeak * smooth(0.95, 1.3, e) * land);
    gr[i] = R; gg[i] = G; gb[i] = B; ga[i] = A;
  }
  // Which grid squares have any forest or marsh at all: the washes are worked out only there.
  const wet = new Uint8Array(count);
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const i = r * cols + c;
    if (relief.forest[i] + relief.forest[i + 1] + relief.forest[i + cols] + relief.forest[i + cols + 1] > 0.02) wet[i] |= 1;
    if (relief.marsh[i] + relief.marsh[i + 1] + relief.marsh[i + cols] + relief.marsh[i + cols + 1] > 0.02) wet[i] |= 2;
    if (Math.max(relief.shore[i], relief.shore[i + 1], relief.shore[i + cols], relief.shore[i + cols + 1]) > 0) wet[i] |= 4;
  }

  for (let py = 0; py < h; py++) {
    const y = (py + 0.5) / resolution, gy = Math.min(rows - 1, y / step), r0 = gy | 0, r1 = r0 + 1 < rows ? r0 + 1 : r0, fy = gy - r0;
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) / resolution, gx = Math.min(cols - 1, x / step), c0 = gx | 0, c1 = c0 + 1 < cols ? c0 + 1 : c0, fx = gx - c0;
      const i00 = r0 * cols + c0, i10 = r0 * cols + c1, i01 = r1 * cols + c0, i11 = r1 * cols + c1;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      let R = gr[i00] * w00 + gr[i10] * w10 + gr[i01] * w01 + gr[i11] * w11, G = gg[i00] * w00 + gg[i10] * w10 + gg[i01] * w01 + gg[i11] * w11;
      let B = gb[i00] * w00 + gb[i10] * w10 + gb[i01] * w01 + gb[i11] * w11, A = ga[i00] * w00 + ga[i10] * w10 + ga[i01] * w01 + ga[i11] * w11;
      const flags = wet[i00];
      if (flags) {
        const nx = x / NOISE_STEP, ny = y / NOISE_STEP, wander = (bilinear(noise.a, noise.cols, noise.rows, nx, ny) - 0.5) * 0.34;
        // Pigment is never even: it gathers in blotches and in the tooth of the paper.
        const pigment = 1 + (bilinear(noise.b, noise.cols, noise.rows, nx, ny) - 0.5) * 0.5 + grain[((py & (TILE - 1)) << 7) | (px & (TILE - 1))] * 0.12;
        // 3. The washes. The weight is read with a wavering added, so the edge wanders; its darker rim and heart come from the same weight.
        if (flags & 1) {
          const f = relief.forest, v = f[i00] * w00 + f[i10] * w10 + f[i01] * w01 + f[i11] * w11 + wander;
          if (v > 0.18) {
            const body = smooth(0.18, 0.34, v), rim = body * (1 - smooth(0.34, 0.52, v));
            for (const [k, a] of [[C.forest, GLAZE.forest * body], [C.forestEdge, GLAZE.forestPool * rim], [C.forestHeart, GLAZE.forestHeart * smooth(0.55, 0.95, v)]] as const) {
              const alpha = Math.min(1, a * pigment);
              R = k[0] * alpha + R * (1 - alpha); G = k[1] * alpha + G * (1 - alpha); B = k[2] * alpha + B * (1 - alpha); A = alpha + A * (1 - alpha);
            }
          }
        }
        if (flags & 2) {
          const f = relief.marsh, v = f[i00] * w00 + f[i10] * w10 + f[i01] * w01 + f[i11] * w11 + wander;
          if (v > 0.18) {
            const body = smooth(0.18, 0.34, v), rim = body * (1 - smooth(0.34, 0.52, v));
            for (const [k, a] of [[C.marsh, GLAZE.marsh * body], [C.marshEdge, GLAZE.marshPool * rim]] as const) {
              const alpha = Math.min(1, a * pigment);
              R = k[0] * alpha + R * (1 - alpha); G = k[1] * alpha + G * (1 - alpha); B = k[2] * alpha + B * (1 - alpha); A = alpha + A * (1 - alpha);
            }
          }
        }
      }
      if (flags & 4) {
        // 4. The water under all that: by distance from the shore, from the grid's four corners. Land over it is laid on top, so the shore stays clean.
        const sh = relief.shore, d = sh[i00] * w00 + sh[i10] * w10 + sh[i01] * w01 + sh[i11] * w11;
        if (d > 0) {
          const lake = relief.lake[i00] === 1, ramp = lake ? water.lake : water.sea, at = Math.min(SHORE_RANGE * RAMP, (d * RAMP + 0.5) | 0), o4 = at * 4;
          let wr = ramp[o4], wg = ramp[o4 + 1], wb = ramp[o4 + 2], wa = ramp[o4 + 3];
          const chance = lake ? 0 : water.stipple[at];
          if (chance > 0 && (grain[((py & (TILE - 1)) << 7) | (px & (TILE - 1))] + 1) * 0.5 < chance) {
            // A speck of ink in the shallows.
            wr = dot[0] * 0.45 + wr * 0.55; wg = dot[1] * 0.45 + wg * 0.55; wb = dot[2] * 0.45 + wb * 0.55; wa = 0.45 + wa * 0.55;
          }
          R += wr * (1 - A); G += wg * (1 - A); B += wb * (1 - A); A += wa * (1 - A);
        }
      }
      if (A <= 0.002) continue;
      const o = (py * w + px) * 4;
      data[o] = R / A; data[o + 1] = G / A; data[o + 2] = B / A; data[o + 3] = A * 255;
    }
  }
  return { width: w, height: h, data };
}
