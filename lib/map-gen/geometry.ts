import { polygonContains } from "d3-polygon";

export type Pt = [number, number];

/** The sheet every map is drawn on; places are stored as percentages of it. */
export const W = 1000;
export const H = 700;
/** The sheet is always 1000 wide; its height follows the map's shape. `h` is that height. */
export const toSheet = (x: number, y: number, h = H): Pt => [x * 10, (y * h) / 100];
export const toPercent = (x: number, y: number, h = H): Pt => [x / 10, (y * 100) / h];
/** A y in sheet px as a percent of the sheet's height, to one decimal. */
export const percentY = (y: number, h = H) => Math.round(((y * 100) / h) * 10) / 10;

/** Sheet height in px for a map's size in km; 700 (a ratio of 0.7) when the height is not set. Kept within a sane aspect. */
export const sheetHeight = (widthKm: number, heightKm?: number) =>
  heightKm && widthKm > 0 ? Math.round(Math.max(300, Math.min(2000, (W * heightKm) / widthKm))) : H;

export const f1 = (v: number) => Math.round(v * 10) / 10;
export const round1 = (p: Pt): Pt => [f1(p[0]), f1(p[1])];
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export function segX(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (!den) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r[0], a[1] + t * r[1]] : null;
}

/** A polygon with a bounding box, so most membership tests fail fast. */
export type Region = { points: Pt[]; has: (x: number, y: number) => boolean };

export function region(points: Pt[]): Region {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { points, has: (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && polygonContains(points, [x, y]) };
}

/** Distance from a point to a polygon's outline, and the nearest outline point. */
export function nearestOnOutline(points: Pt[], x: number, y: number) {
  let best = Infinity, at: Pt = points[0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L));
    const q: Pt = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(x - q[0], y - q[1]);
    if (d < best) { best = d; at = q; }
  }
  return { d: best, at };
}

export const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / (xs.length || 1);

/** A cell polygon pulled toward its centre, plus that centre. */
export function shrink(poly: Pt[], inset: number) {
  const cx = mean(poly.map((p) => p[0])), cy = mean(poly.map((p) => p[1]));
  const rad = mean(poly.map((p) => Math.hypot(p[0] - cx, p[1] - cy))) || 1, k = Math.max(0.2, 1 - inset / rad);
  return { c: [cx, cy] as Pt, pts: poly.map((p): Pt => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]) };
}

/** Joins loose segments into polylines; a line that comes back to its start is closed (last point repeats the first). */
export function chain(segs: [Pt, Pt][]) {
  const key = (p: Pt) => Math.round(p[0] * 20) + "," + Math.round(p[1] * 20);
  const at = new Map<string, number[]>(), used = new Uint8Array(segs.length), out: { pts: Pt[]; closed: boolean }[] = [];
  segs.forEach((s, i) => { for (const p of s) { const k = key(p); const l = at.get(k); if (l) l.push(i); else at.set(k, [i]); } });
  const nextFrom = (p: Pt) => {
    for (const i of at.get(key(p)) || []) if (!used[i]) { used[i] = 1; const s = segs[i]; return key(s[0]) === key(p) ? s[1] : s[0]; }
    return null;
  };
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const line: Pt[] = [segs[i][0], segs[i][1]];
    let p: Pt | null;
    while ((p = nextFrom(line[line.length - 1]))) line.push(p);
    while ((p = nextFrom(line[0]))) line.unshift(p);
    out.push({ pts: line, closed: key(line[0]) === key(line[line.length - 1]) && line.length > 3 });
  }
  return out;
}

/** Coast polyline as returned to the UI: closed loops drop the repeated last point. */
export function coastLines(lines: ReturnType<typeof chain>) {
  return lines.map((l) => ({ points: (l.closed ? l.pts.slice(0, -1) : l.pts).map(round1), closed: l.closed }));
}

/** Whether two simple polygons share ground: a corner of one lies in the other, or their edges cross. */
export function overlaps(a: Pt[], b: Pt[]) {
  const box = (list: Pt[]) => [Math.min(...list.map((p) => p[0])), Math.min(...list.map((p) => p[1])), Math.max(...list.map((p) => p[0])), Math.max(...list.map((p) => p[1]))];
  const [ax0, ay0, ax1, ay1] = box(a), [bx0, by0, bx1, by1] = box(b);
  if (ax1 < bx0 || bx1 < ax0 || ay1 < by0 || by1 < ay0) return false;
  if (a.some((p) => polygonContains(b, p)) || b.some((p) => polygonContains(a, p))) return true;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segX(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  return false;
}

/** A polygon scaled about its mean point. */
export const grow = (poly: Pt[], k: number): Pt[] => {
  const cx = mean(poly.map((p) => p[0])), cy = mean(poly.map((p) => p[1]));
  return poly.map((p): Pt => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]);
};
