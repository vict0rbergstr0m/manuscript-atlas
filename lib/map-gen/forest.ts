import { W, f1, type Pt } from "./geometry";
import { grow, groups, nearLines, RIVER_CLEAR, scatter, type Ground } from "./relief";
import { finder } from "./mesh";
import { fbm, hash2, rng } from "./noise";
import { fieldContours } from "./union";
import { resample } from "../map-style/hand";
import { crownIcon, firIcon, shrubIcon, snagIcon, variantsOfTone } from "../map-style/trees";

/** Forest weight at the edge of a wood, and the elevation above which the tree line gives way to peaks. */
const EDGE = 0.28, TREE_LINE = 0.68;
/** The stands' ground: a weight this high is the heart of a wood. */
const CORE = 0.6;
/** Distance between trees at the edge of a wood and at its heart, in px: a crown is about 12 across, so these overlap them by a third or so. */
const SPARSE = 9.6, DENSE = 7.4;
/** The edge row of crowns along the outline of a wood stands this far apart, and this far inside it. */
const EDGE_APART = 7, EDGE_IN = 1.5;
/** How far a crown reaches above the foot of its tree: the ground it covers must be clear as well as the foot. */
const CROWN_RISE = 6;
const STEP = 4;

export type Forest = {
  /** Trees, each standing on its point (the foot of the trunk). */
  glyphs: [number, number, string, number][];
  /** Closed outlines of the woods, and of their hearts, as SVG paths. */
  canopy: string; heart: string;
};

/** The outlines of the woods for a ground, by its elevation array: equal terrain shares that array. `loops` are the outline's points, which the edge row of crowns is laid along. */
const shapes = new WeakMap<Float32Array, { canopy: string; heart: string; loops: Pt[][] }>();

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Woods as trees scattered by Poisson sampling, in stands of one kind, on a smooth outline. All of it comes from one seed. */
export function buildForest(g: Ground): Forest {
  const { mesh, e, fw, mw, water, blocked, onRoad, seed } = g, { nb, pts, height } = mesh;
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
    const canopyLoops = fieldContours(level, cols, rows, -STEP, -STEP, STEP);
    const made = { canopy: path(level), heart: path(inner), loops: canopyLoops };
    shapes.set(e, made);
    return made;
  }

  // Trees: seeded Poisson sampling over the woods, closer in the heart, after a row of crowns along the edge.
  const room = (x: number, y: number) => {
    const c = nearRoom(x, y), up = nearRoom(x, y - CROWN_RISE);
    return !water[c] && !blocked[c] && !onRoad[c] && !water[up] && !blocked[up] && !onRoad[up] && !nearRiver(x, y) && !nearRiver(x, y - CROWN_RISE);
  };
  const radius = (x: number, y: number) => {
    if (!room(x, y)) return null;
    const d = depth(x, y);
    return d === null || d < 0.02 ? null : SPARSE - (SPARSE - DENSE) * clamp(d / 0.4, 0, 1);
  };
  const trees = scatter(W, height, SPARSE), glyphs: Forest["glyphs"] = [];
  const stand = (x: number, y: number, k: number, size: number) => fbm(x / size, y / size, seed + k);
  const made = (x: number, y: number, rim = false) => {
    const d = Math.max(0, depth(x, y) ?? 0), h = soft(e, x, y) ?? 0.4, wet = mw ? soft(mw, x, y) ?? 0 : 0;
    const u = hash2(Math.round(x * 10), Math.round(y * 10), seed + 5), v = hash2(Math.round(y * 10), Math.round(x * 10), seed + 6), t = hash2(Math.round(x * 7), Math.round(y * 13), seed + 7);
    const edge = 1 - clamp(d / 0.25, 0, 1), deep = clamp(d / 0.4, 0, 1);
    // Dead trees at the wet edge of a wood, shrubs along its rim and in thin stands, conifers on the higher ground, broadleaf on the lower.
    const conifer = stand(x, y, 31, 45) + (h - 0.5) * 1.3 + (u - 0.5) * 0.2 > 0.5;
    const kind = wet > 0.22 && t < 0.2 + wet * 0.3 ? "snag" : v < (rim ? 0.26 : 0.5 * edge * edge) ? "shrub" : conifer ? "fir" : "crown";
    // The shade deepens towards the heart, with a little noise so that it mottles rather than banding.
    const tone = kind === "crown" || kind === "fir" ? (clamp(deep * 1.15 + (t - 0.5) * 0.5, 0, 0.999) * 3) | 0 : 0;
    const count = kind === "snag" ? 4 : kind === "shrub" ? 6 : variantsOfTone(kind, tone).length;
    const dominant = Math.floor(clamp((stand(x, y, 32, 28) - 0.3) * 7.5, 0, 2.99)), pick = (n: number) => (v < 0.65 ? Math.min(n - 1, dominant) : Math.floor(u * n));
    const n = kind === "snag" || kind === "shrub" ? pick(count) : variantsOfTone(kind, tone)[pick(count)];
    const icon = kind === "snag" ? snagIcon(n) : kind === "shrub" ? shrubIcon(n) : kind === "fir" ? firIcon(n) : crownIcon(n);
    // The rim stands a little taller, so that it scallops; the heart is a little smaller, so that it packs.
    glyphs.push([x, y, icon, clamp((rim ? 1.0 : 0.95 - 0.12 * deep) + (u - 0.5) * 0.24, 0.7, 1.15)]);
  };
  const active: number[] = [];
  const start = (x: number, y: number) => {
    const r = radius(x, y);
    if (r === null || !trees.free(x, y, r)) return;
    active.push(trees.add(x, y, r)); made(x, y);
    grow(trees, active, R, 1, (px, py) => radius(px, py), (px, py) => made(px, py));
  };
  // The edge row: crowns along the outline of each wood, a hair inside it, so that the edge is a line of scallops.
  for (const loop of outlines.loops) {
    if (loop.length < 6) continue;
    for (const [px, py] of resample([...loop, loop[0]], EDGE_APART)) {
      // Inside is where the weight rises.
      const jitter = (hash2(Math.round(px * 10), Math.round(py * 10), seed + 8) - 0.5) * 2;
      let x = px, y = py;
      const a = depth(px + 3, py), b = depth(px - 3, py), c = depth(px, py + 3), d = depth(px, py - 3);
      const gx = (a ?? -1) - (b ?? -1), gy = (c ?? -1) - (d ?? -1), len = Math.hypot(gx, gy);
      if (len > 1e-6) { x += (gx / len) * (EDGE_IN + jitter * 0.8); y += (gy / len) * (EDGE_IN + jitter * 0.8); }
      if (!room(x, y) || x < 8 || x > W - 8 || y < 8 || y > height - 8) continue;
      const dd = depth(x, y);
      if (dd === null || dd < -0.03 || !trees.free(x, y, EDGE_APART * 0.85)) continue;
      active.push(trees.add(x, y, EDGE_APART)); made(x, y, true);
    }
  }
  grow(trees, active, R, 1, (px, py) => radius(px, py), (px, py) => made(px, py));
  const dense = groups(mesh, (c) => !water[c] && fw[c] > EDGE && e[c] <= TREE_LINE);
  // Each wood starts from its heart; whatever the sampling left unfilled is picked up cell by cell.
  for (const cells of dense) { const top = cells.reduce((a, b) => (fw[b] > fw[a] ? b : a)); start(pts[top][0], pts[top][1]); }
  for (const cells of dense) for (const c of cells) start(pts[c][0], pts[c][1]);

  return { glyphs: glyphs.map(([x, y, icon, s]): Forest["glyphs"][number] => [f1(x), f1(y), icon, Math.round(s * 100) / 100]), canopy: outlines.canopy, heart: outlines.heart };
}
