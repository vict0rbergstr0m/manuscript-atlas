import type { Pt } from "./geometry";
import { finder, type Mesh } from "./mesh";
import { lakeMask, shoreField } from "./shore";

/**
 * The ground sampled onto a regular grid, for painting: the mesh's cells are ~16 px wide and drawing from them shows the cells. `e` is the
 * height (negative where there is water), `forest` and `marsh` the weights of the two. Sample (col, row) lies at (col * step, row * step) of the
 * sheet. `shore` is the distance to the coast in px, positive on water and negative on land (see shore.ts), and `lake` is 1 where the water is a lake's.
 * Plain typed arrays, so it survives a worker's structured clone. `key` names the ground it came from, so a painted image of it can be reused.
 */
export type ReliefGrid = { key: string; seed: number; step: number; cols: number; rows: number; e: Float32Array; forest: Float32Array; marsh: Float32Array; shore: Float32Array; lake: Uint8Array };

/** How far a cell's value reaches past its own spot, in sheet px: the weighting is 1 / (distance squared + this squared), which keeps the grid smooth. */
const SOFT = 9;

/** The grid of a ground: each sample is the inverse-distance mean of the nearest cell and its neighbours. Reaches the sheet's far edge (`step` past it at most). */
export function sampleRelief(mesh: Mesh, fields: { e: ArrayLike<number>; fw: ArrayLike<number>; mw: ArrayLike<number>; /** 1 at the cells that are water. */ water: ArrayLike<number>; /** The coast's segments, from `coastSegs`. */ coast: readonly (readonly [Pt, Pt])[] }, width: number, height: number, key: string, seed: number, step = 4): ReliefGrid {
  const cols = Math.ceil(width / step) + 1, rows = Math.ceil(height / step) + 1, count = cols * rows;
  const e = new Float32Array(count), forest = new Float32Array(count), marsh = new Float32Array(count), wet = new Uint8Array(count);
  const { pts, nb } = mesh, nearest = finder(mesh), soft2 = SOFT * SOFT;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * step, y = row * step, i = nearest(x, y);
      let te = 0, tf = 0, tm = 0, total = 0;
      const take = (j: number) => {
        const w = 1 / ((pts[j][0] - x) ** 2 + (pts[j][1] - y) ** 2 + soft2);
        te += fields.e[j] * w; tf += fields.fw[j] * w; tm += fields.mw[j] * w; total += w;
      };
      take(i);
      for (const j of nb[i]) take(j);
      const k = row * cols + col;
      e[k] = te / total; forest[k] = tf / total; marsh[k] = tm / total; wet[k] = fields.water[i] ? 1 : 0;
    }
  }
  const shore = shoreField(fields.coast, wet, cols, rows, step);
  return { key, seed, step, cols, rows, e, forest, marsh, shore, lake: lakeMask(shore, cols, rows) };
}

const grids = new Map<string, ReliefGrid>();
/** The grid for a ground that is the same as before comes back as it was; it is never written to afterwards. */
export function reliefOf(ground: string, make: () => ReliefGrid): ReliefGrid {
  const hit = grids.get(ground);
  if (hit) return hit;
  const grid = make();
  grids.set(ground, grid);
  if (grids.size > 4) grids.delete(grids.keys().next().value!);
  return grid;
}

/** A short name for a ground (FNV-1a over its text), to tell one painted image from another. */
export function groundKey(ground: string, width: number, height: number): string {
  let h = 2166136261;
  for (let i = 0; i < ground.length; i++) h = Math.imul(h ^ ground.charCodeAt(i), 16777619);
  return `${(h >>> 0).toString(36)}:${width}x${height}`;
}
