import { Delaunay } from "d3-delaunay";
import { H, W, type Pt } from "./geometry";
import { Heap } from "./heap";
import { rng } from "./noise";

export type Mesh = {
  height: number; seed: number; cols: number; rows: number; n: number;
  pts: Pt[]; del: Delaunay<Pt>; nb: number[][]; poly: Pt[][]; border: Uint8Array; cc: Float64Array;
};

// A mesh only depends on its seed and size, so a few recent ones are kept.
const cache = new Map<string, Mesh>();

/** Rows that keep cells roughly square on a sheet of this height (44 for the standard 700). */
export const meshRows = (h: number) => Math.max(8, Math.round(h / 15.9));

/** A jittered grid of points and their Voronoi cells, on a sheet 1000 wide and `h` high. */
export function makeMesh(seed: number, cols = 64, rows = 44, h = H): Mesh {
  const ck = `${seed}:${cols}:${rows}:${h}`, hit = cache.get(ck);
  if (hit) return hit;
  const R = rng(seed * 7919 + 13), sx = W / cols, sy = h / rows, pts: Pt[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) pts.push([(c + 0.5 + (R() - 0.5) * 0.85) * sx, (r + 0.5 + (R() - 0.5) * 0.85) * sy]);
  const del = Delaunay.from(pts), vor = del.voronoi([0, 0, W, h]), n = pts.length;
  const nb: number[][] = [], poly: Pt[][] = [], border = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    nb[i] = [...del.neighbors(i)];
    poly[i] = Array.from(vor.cellPolygon(i), (p): Pt => [p[0], p[1]]);
    const r = Math.floor(i / cols), c = i % cols;
    if (!r || !c || r === rows - 1 || c === cols - 1) border[i] = 1;
  }
  // Circumcentres of hull triangles run off to infinity; pull them just outside the sheet.
  const cc = Float64Array.from(vor.circumcenters, (v, i) => Math.max(-30, Math.min(i % 2 ? h + 30 : W + 30, v)));
  const mesh = { height: h, seed, cols, rows, n, pts, del, nb, poly, border, cc };
  if (cache.size >= 6) cache.delete(cache.keys().next().value!);
  cache.set(ck, mesh);
  return mesh;
}

/** The nearest cell to a point, like `del.find`, but each walk starts where the last ended: a run of nearby queries costs a step or two. Make one per loop. */
export function finder(mesh: Mesh) {
  let last = 0;
  return (x: number, y: number) => {
    const c = mesh.del.find(x, y, last);
    if (c >= 0) last = c;
    return c;
  };
}

/** SVG path of the given cells, for big area fills. */
export function cellsPath(mesh: Mesh, list: ArrayLike<number>) {
  let d = "";
  for (let k = 0; k < list.length; k++) {
    const poly = mesh.poly[list[k]];
    d += "M";
    for (let j = 0; j < poly.length; j++) d += (j ? "L" : "") + Math.round(poly[j][0] * 10) / 10 + "," + Math.round(poly[j][1] * 10) / 10;
    d += "Z";
  }
  return d;
}

export function cellsWhere(n: number, f: (i: number) => boolean) {
  const a: number[] = [];
  for (let i = 0; i < n; i++) if (f(i)) a.push(i);
  return a;
}

/** Voronoi edges between neighbouring cells p and q for which `differs` holds, with the two cells. */
export function edgeSegs(mesh: Mesh, differs: (p: number, q: number) => boolean) {
  const { triangles: tr, halfedges: he } = mesh.del, cc = mesh.cc, segs: { seg: [Pt, Pt]; p: number; q: number }[] = [];
  for (let k = 0; k < he.length; k++) {
    const j = he[k];
    if (j < k) continue;
    const p = tr[k], q = tr[k % 3 === 2 ? k - 2 : k + 1];
    if (!differs(p, q)) continue;
    const t1 = Math.floor(k / 3), t2 = Math.floor(j / 3);
    segs.push({ seg: [[cc[2 * t1], cc[2 * t1 + 1]], [cc[2 * t2], cc[2 * t2 + 1]]], p, q });
  }
  return segs;
}

/** The cells joined to `from` through cells where `ok` holds (`from` itself always counts). */
export function component(mesh: Mesh, from: number, ok: (i: number) => boolean) {
  const run = new Set([from]), todo = [from];
  for (let u = todo.pop(); u !== undefined; u = todo.pop()) for (const v of mesh.nb[u]) if (!run.has(v) && ok(v)) { run.add(v); todo.push(v); }
  return run;
}

/** Voronoi edges that separate water cells from land cells. */
export const coastSegs = (mesh: Mesh, water: Uint8Array) => edgeSegs(mesh, (p, q) => water[p] !== water[q]).map(({ seg }) => seg);

/** The cheapest way from cell `from` to every cell it can reach over `ok` cells, as a distance (Infinity where it cannot) and the cell before each on its way back. `cost` scales a step into a cell. */
export function cheapest(mesh: Mesh, from: number, ok: (i: number) => boolean, cost: (i: number) => number = () => 1) {
  const D = new Float64Array(mesh.n).fill(Infinity), pv = new Int32Array(mesh.n).fill(-1), q = new Heap();
  D[from] = 0; q.push(0, from);
  while (q.size) {
    const u = q.pop();
    for (const v of mesh.nb[u]) {
      if (!ok(v)) continue;
      const nd = D[u] + Math.hypot(mesh.pts[v][0] - mesh.pts[u][0], mesh.pts[v][1] - mesh.pts[u][1]) * cost(v);
      if (nd < D[v]) { D[v] = nd; pv[v] = u; q.push(nd, v); }
    }
  }
  return { D, pv };
}
