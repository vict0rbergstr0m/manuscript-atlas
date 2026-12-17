import { polygonArea } from "d3-polygon";
import { chain, type Pt } from "./geometry";

export type Circle = { x: number; y: number; r: number };

/** The union of circles as a list of circles that stay in one piece: loose ones are joined to the nearest group by a string of small circles. */
export function connect(circles: Circle[], floor = 6): Circle[] {
  if (circles.length < 2) return circles;
  const out = [...circles], group = circles.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  const touch = (a: Circle, b: Circle) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r;
  for (let i = 0; i < circles.length; i++) for (let j = i + 1; j < circles.length; j++) if (touch(circles[i], circles[j])) group[find(i)] = find(j);
  for (;;) {
    let best: [number, number, number] | null = null;
    for (let i = 0; i < circles.length; i++) for (let j = i + 1; j < circles.length; j++) {
      if (find(i) === find(j)) continue;
      const d = Math.hypot(circles[i].x - circles[j].x, circles[i].y - circles[j].y) - circles[i].r - circles[j].r;
      if (!best || d < best[2]) best = [i, j, d];
    }
    if (!best) return out;
    const a = circles[best[0]], b = circles[best[1]], w = Math.max(floor, Math.min(a.r, b.r) * 0.5), L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    for (let k = 1, steps = Math.ceil(L / w); k < steps; k++) out.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps, r: w });
    group[find(best[0])] = find(best[1]);
  }
}

/** The outline of the union of circles (marching squares on the distance field), as the longest loop. Null if there is none. */
export function unionOutline(circles: Circle[], step = 3): Pt[] | null {
  if (!circles.length) return null;
  const x0 = Math.min(...circles.map((c) => c.x - c.r)) - 2 * step, y0 = Math.min(...circles.map((c) => c.y - c.r)) - 2 * step;
  const cols = Math.ceil((Math.max(...circles.map((c) => c.x + c.r)) + 2 * step - x0) / step) + 1, rows = Math.ceil((Math.max(...circles.map((c) => c.y + c.r)) + 2 * step - y0) / step) + 1;
  const f = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let v = -Infinity;
    for (const c of circles) v = Math.max(v, c.r - Math.hypot(x0 + i * step - c.x, y0 + j * step - c.y));
    f[j * cols + i] = v;
  }
  return fieldOutline(f, cols, rows, x0, y0, step);
}

/** The largest closed zero contour of a regular signed field; positive values are inside. */
export function fieldOutline(f: Float32Array, cols: number, rows: number, x0: number, y0: number, step: number): Pt[] | null {
  let best: Pt[] | null = null, size = 0;
  for (const pts of fieldContours(f, cols, rows, x0, y0, step)) {
    const a = Math.abs(polygonArea(pts));
    if (a > size) { size = a; best = pts; }
  }
  return best;
}

/** Every closed zero contour of a regular signed field; positive values are inside. */
export function fieldContours(f: Float32Array, cols: number, rows: number, x0: number, y0: number, step: number): Pt[][] {
  return fieldLines(f, cols, rows, x0, y0, step).filter((line) => line.closed).map((line) => line.pts.slice(0, -1));
}

/** Every zero contour of a regular signed field, closed or running off its edge (a closed one repeats its first point at the end). */
export function fieldLines(f: Float32Array, cols: number, rows: number, x0: number, y0: number, step: number): { pts: Pt[]; closed: boolean }[] {
  const at = (i: number, j: number): Pt => [x0 + i * step, y0 + j * step];
  // The crossing on the edge between two corners, the same point whichever cell asks.
  const cross = (i0: number, j0: number, i1: number, j1: number): Pt => {
    if (j1 * cols + i1 < j0 * cols + i0) return cross(i1, j1, i0, j0);
    const a = f[j0 * cols + i0], b = f[j1 * cols + i1], t = a / (a - b), p = at(i0, j0), q = at(i1, j1);
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  const segs: [Pt, Pt][] = [];
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const k = j * cols + i, a = f[k] > 0, b = f[k + 1] > 0, c = f[k + cols + 1] > 0, d = f[k + cols] > 0;
    // Most cells lie wholly in or out of the field.
    if (a === b && b === c && c === d) continue;
    const edges: Pt[] = [];
    if (a !== b) edges.push(cross(i, j, i + 1, j));
    if (b !== c) edges.push(cross(i + 1, j, i + 1, j + 1));
    if (c !== d) edges.push(cross(i + 1, j + 1, i, j + 1));
    if (d !== a) edges.push(cross(i, j + 1, i, j));
    if (edges.length === 2) segs.push([edges[0], edges[1]]);
    else if (edges.length === 4) { segs.push([edges[0], edges[1]], [edges[2], edges[3]]); }
  }
  return chain(segs);
}
