import { W, f1 } from "./geometry";
import { grow, groups, nearLines, RIVER_CLEAR, scatter, type Ground } from "./relief";
import { finder } from "./mesh";
import { fbm, hash2, rng } from "./noise";
import { fieldContours } from "./union";

/** Forest weight at the edge of a wood, and the elevation above which the tree line gives way to peaks. */
const EDGE = 0.28, TREE_LINE = 0.68;
/** The stands' ground: a weight this high is the heart of a wood. */
const CORE = 0.6;
/** Distance between trees at the edge of a wood and at its heart, in px. */
const SPARSE = 11.5, DENSE = 8.5;
const STEP = 4;

export type Forest = {
  glyphs: [number, number, string, number][];
  /** Closed outlines of the woods, and of their hearts, as SVG paths. */
  canopy: string; heart: string;
};

/** The outlines of the woods for a ground, by its elevation array: equal terrain shares that array. */
const shapes = new WeakMap<Float32Array, { canopy: string; heart: string }>();

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Woods as trees scattered by Poisson sampling, in stands of one kind, on a smooth outline. All of it comes from one seed. */
export function buildForest(g: Ground): Forest {
  const { mesh, e, fw, water, blocked, onRoad, seed } = g, { nb, pts, height } = mesh;
  const nearRiver = nearLines(g.rivers, RIVER_CLEAR), R = rng(seed * 130363 + 29), nearSoft = finder(mesh), nearRoom = finder(mesh);
  /** A field of the cells' values, blurred over the cell and its land neighbours so that outlines do not follow the mesh. */
  const soft = (f: Float32Array, x: number, y: number) => {
    const c = nearSoft(x, y);
    let sum = 0, wt = 0;
    for (const m of [c, ...nb[c]]) {
      if (water[m]) continue;
      const w = Math.exp(-((x - pts[m][0]) ** 2 + (y - pts[m][1]) ** 2) / 160);
      sum += w * f[m]; wt += w;
    }
    return wt > 1e-6 ? sum / wt : null;
  };
  /** How deep in a wood a point lies, from 0 at its edge to 1; null where no tree may stand. */
  const depth = (x: number, y: number) => {
    const w = soft(fw, x, y), h = soft(e, x, y);
    return w === null || h === null || h > TREE_LINE ? null : w - EDGE;
  };

  // The ground: contours of the smoothed weight, on a regular grid whose rim is outside every wood. They read only the ground, so they are kept with it.
  const outlines = shapes.get(e) ?? shapeOf();
  function shapeOf() {
    const cols = Math.ceil(W / STEP) + 3, rows = Math.ceil(height / STEP) + 3, level = new Float32Array(cols * rows).fill(-1), inner = new Float32Array(cols * rows).fill(-1);
    for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) {
      const x = Math.min(W - 0.01, (i - 1) * STEP), y = Math.min(height - 0.01, (j - 1) * STEP), w = soft(fw, x, y), h = soft(e, x, y);
      if (w === null || h === null) continue;
      const v = Math.min(w - EDGE, (TREE_LINE - h) * 1.5);
      level[j * cols + i] = v; inner[j * cols + i] = Math.min(w - CORE, (TREE_LINE - h) * 1.5);
    }
    const path = (f: Float32Array) => fieldContours(f, cols, rows, -STEP, -STEP, STEP).map((loop) => `M${loop.map(([x, y]) => `${f1(x)},${f1(y)}`).join("L")}Z`).join("");
    const made = { canopy: path(level), heart: path(inner) };
    shapes.set(e, made);
    return made;
  }

  // Trees: seeded Poisson sampling over the woods, closer in the heart.
  const room = (x: number, y: number) => {
    const c = nearRoom(x, y);
    return !water[c] && !blocked[c] && !onRoad[c] && !nearRiver(x, y);
  };
  const radius = (x: number, y: number) => {
    if (!room(x, y)) return null;
    const d = depth(x, y);
    return d === null || d < 0.02 ? null : SPARSE - (SPARSE - DENSE) * clamp(d / 0.4, 0, 1);
  };
  const trees = scatter(W, height, SPARSE), glyphs: Forest["glyphs"] = [];
  const stand = (x: number, y: number, k: number, size: number) => fbm(x / size, y / size, seed + k);
  const made = (x: number, y: number) => {
    const d = depth(x, y)!, h = soft(e, x, y)!, u = hash2(Math.round(x * 10), Math.round(y * 10), seed + 5), v = hash2(Math.round(y * 10), Math.round(x * 10), seed + 6);
    const edge = 1 - clamp(d / 0.25, 0, 1);
    // Stands of conifers hold the higher ground, broadleaf the lower; shrubs line the edge.
    const conifer = stand(x, y, 31, 45) + (h - 0.5) * 1.3 + (u - 0.5) * 0.2 > 0.5;
    const dominant = Math.floor(clamp((stand(x, y, 32, 28) - 0.3) * 7.5, 0, 2.99)), pick = (n: number) => (v < 0.65 ? Math.min(n - 1, Math.max(0, dominant)) : Math.floor(u * n));
    const icon = v < 0.5 * edge * edge ? "g-tree-s" : conifer ? `g-tree-c${1 + pick(2)}` : `g-tree-b${1 + pick(3)}`;
    glyphs.push([x, y, icon, clamp(0.6 + 0.25 * clamp(d / 0.4, 0, 1) + 0.15 * u, 0.6, 1)]);
  };
  const active: number[] = [], start = (x: number, y: number) => {
    const r = radius(x, y);
    if (r === null || !trees.free(x, y, r)) return;
    active.push(trees.add(x, y, r)); made(x, y);
    grow(trees, active, R, 1, (px, py) => radius(px, py), made);
  };
  const dense = groups(mesh, (c) => !water[c] && fw[c] > EDGE && e[c] <= TREE_LINE);
  // Each wood starts from its heart; whatever the sampling left unfilled is picked up cell by cell.
  for (const cells of dense) { const top = cells.reduce((a, b) => (fw[b] > fw[a] ? b : a)); start(pts[top][0], pts[top][1]); }
  for (const cells of dense) for (const c of cells) start(pts[c][0], pts[c][1]);

  return { glyphs: glyphs.map(([x, y, icon, s]): Forest["glyphs"][number] => [f1(x), f1(y), icon, Math.round(s * 100) / 100]), ...outlines };
}
