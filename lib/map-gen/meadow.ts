import { W, f1 } from "./geometry";
import { nearLines, RIVER_CLEAR, type Ground } from "./relief";
import { finder } from "./mesh";
import { hash2 } from "./noise";
import { crownIcon, firIcon, shrubIcon, variantsOfTone } from "../map-style/trees";

/** Open land's own marks are sparse: one cell of this many px holds at most a lone tree or a copse. */
const CELL = 34, TUFT = 17;
/** Bare ground above this elevation, and wet or wooded ground, get nothing. */
const LOW = 0.46, FOREST_FREE = 0.12;
/** Clearance from trees of the woods, from relief marks and from one another's marks, in px. */
const FROM_TREES = 13, FROM_RELIEF = 16;
export const grassIcon = (n: number) => `g-grass-v${n}`;
export const GRASS_VARIANTS = 4;

/**
 * Quiet marks for open land: now and then a lone tree or a small copse, and light tufts of grass on low ground. They keep off water, roads, the ground
 * of settlements, rivers, marsh, woods and the hills and peaks already on the sheet. Each is seeded by where it is, so moving a place elsewhere does
 * not reshuffle them.
 */
export function buildMeadow(g: Ground, taken: readonly (readonly [number, number, string, number])[]): [number, number, string, number][] {
  const { mesh, e, fw, mw, water, blocked, onRoad, seed } = g, near = finder(mesh), nearRiver = nearLines(g.rivers, RIVER_CLEAR + 2), { height } = mesh;
  const out: [number, number, string, number][] = [];
  // What is already on the sheet, in a coarse grid of its own.
  const size = 16, cols = Math.ceil(W / size) + 1, buckets = new Map<number, [number, number, number][]>();
  const put = (x: number, y: number, r: number) => { const k = Math.floor(y / size) * cols + Math.floor(x / size); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push([x, y, r]); };
  for (const [x, y, icon] of taken) put(x, y, /^g-(peak|hill)/.test(icon) ? FROM_RELIEF : FROM_TREES);
  const clear = (x: number, y: number, r: number) => {
    const span = Math.ceil(Math.max(r, FROM_RELIEF) / size);
    for (let gy = Math.floor(y / size) - span; gy <= Math.floor(y / size) + span; gy++) for (let gx = Math.floor(x / size) - span; gx <= Math.floor(x / size) + span; gx++)
      for (const [px, py, pr] of buckets.get(gy * cols + gx) ?? []) if (Math.hypot(x - px, y - py) < Math.max(r, pr)) return false;
    return true;
  };
  /** Whether a mark may stand at a point, with its crown above it (`rise`). */
  const open = (x: number, y: number, rise: number) => {
    if (x < 10 || y < 14 || x > W - 10 || y > height - 8) return false;
    for (const yy of rise ? [y, y - rise] : [y]) {
      const c = near(x, yy);
      if (c < 0 || water[c] || blocked[c] || onRoad[c] || fw[c] > FOREST_FREE || e[c] > LOW || (mw && mw[c] > 0.2)) return false;
    }
    return !nearRiver(x, y) && !(rise && nearRiver(x, y - rise));
  };
  const key = (a: number, b: number, k: number) => hash2(a, b, seed + k);
  const tree = (x: number, y: number, k: number, small: boolean) => {
    const a = key(Math.round(x * 10), Math.round(y * 10), k), b = key(Math.round(y * 10), Math.round(x * 10), k + 1), high = (e[near(x, y)] ?? 0) > 0.34;
    const icon = small && b < 0.4 ? shrubIcon(Math.floor(a * 6)) : high && b < 0.6 ? firIcon(variantsOfTone("fir", b < 0.3 ? 0 : 1)[Math.floor(a * 3)]) : crownIcon(variantsOfTone("crown", a < 0.5 ? 0 : 1)[Math.floor(a * 7) % 5]);
    out.push([x, y, icon, small ? 0.75 + 0.15 * a : 0.9 + 0.15 * b]); put(x, y, 12);
  };
  for (let gy = 0; gy * CELL < height; gy++) for (let gx = 0; gx * CELL < W; gx++) {
    const roll = key(gx, gy, 71), x = (gx + 0.15 + 0.7 * key(gx, gy, 72)) * CELL, y = (gy + 0.25 + 0.7 * key(gx, gy, 73)) * CELL;
    if (roll > 0.2 || !open(x, y, 6) || !clear(x, y, 14)) continue;
    if (roll < 0.075) {
      // A copse: two to five trees close together, those at the edge smaller.
      const count = 2 + Math.floor(key(gx, gy, 74) * 4);
      tree(x, y, 80, false);
      const mates: [number, number][] = [[x, y]];
      for (let i = 1; i < count; i++) {
        const a = key(gx, gy, 90 + i) * Math.PI * 2, d = 5 + key(gx, gy, 100 + i) * 4, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.7;
        if (open(px, py, 6) && mates.every(([mx, my]) => Math.hypot(px - mx, py - my) > 5.5)) { mates.push([px, py]); tree(px, py, 110 + i, i > 2); }
      }
    } else tree(x, y, 80, false);
  }
  // Tufts of grass on the lowest ground, thinning with height.
  for (let gy = 0; gy * TUFT < height; gy++) for (let gx = 0; gx * TUFT < W; gx++) {
    const x = (gx + 0.1 + 0.8 * key(gx, gy, 61)) * TUFT, y = (gy + 0.1 + 0.8 * key(gx, gy, 62)) * TUFT;
    if (!open(x, y, 0)) continue;
    const c = near(x, y);
    if (key(gx, gy, 63) > 0.2 * (1 - e[c] / LOW) || !clear(x, y, 9)) continue;
    out.push([x, y, grassIcon(Math.floor(key(gx, gy, 64) * GRASS_VARIANTS)), 0.85 + 0.3 * key(gx, gy, 65)]); put(x, y, 9);
  }
  return out.map(([x, y, icon, s]): [number, number, string, number] => [f1(x), f1(y), icon, Math.round(s * 100) / 100]);
}
