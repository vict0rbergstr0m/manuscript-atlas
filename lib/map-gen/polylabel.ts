import { Heap } from "./heap";
import type { Pt } from "./geometry";

export type Pole = { x: number; y: number; /** Distance from the point to the nearest edge. */ room: number };

/** Signed distance from (x, y) to the outline made of all `rings` (even-odd, so holes and separate pieces work): positive inside. */
export function poleDistance(rings: Pt[][], x: number, y: number): number {
  let inside = false, best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
      const d = (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2;
      if (d < best) best = d;
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(best);
}

type Cell = { x: number; y: number; h: number; d: number; max: number };

/** The pole of inaccessibility (Mapbox's polylabel): the point inside the outline farthest from every edge, found by splitting the bounding box into cells and dropping those that cannot beat the best so far. `rings` are all loops of the shape, outer rings and holes alike. */
export function polylabel(rings: Pt[][], precision = 1): Pole {
  const all = rings.flat();
  if (!all.length) return { x: 0, y: 0, room: 0 };
  const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
  const size = Math.min(x1 - x0, y1 - y0), half = size / 2;
  if (!size) return { x: x0, y: y0, room: 0 };
  const cells: Cell[] = [], heap = new Heap();
  const make = (x: number, y: number, h: number): Cell => { const d = poleDistance(rings, x, y); return { x, y, h, d, max: d + h * Math.SQRT2 }; };
  const add = (cell: Cell) => { heap.push(-cell.max, cells.length); cells.push(cell); };
  for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) add(make(x + half, y + half, half));
  // The centre of mass is a good first guess for a shape that is not hollow.
  let best = make((x0 + x1) / 2, (y0 + y1) / 2, 0);
  while (heap.size) {
    const cell = cells[heap.pop()];
    if (cell.d > best.d) best = cell;
    if (cell.max - best.d <= precision) continue;
    const h = cell.h / 2;
    add(make(cell.x - h, cell.y - h, h)); add(make(cell.x + h, cell.y - h, h));
    add(make(cell.x - h, cell.y + h, h)); add(make(cell.x + h, cell.y + h, h));
  }
  return { x: best.x, y: best.y, room: Math.max(0, best.d) };
}

/** The pole first, then up to `count - 1` more places for a name, each with at least `ratio` of the pole's room and `apart` times its room from every earlier one. Sampled on a grid, so they are close to the best, not the best. */
export function poles(rings: Pt[][], count: number, ratio = 0.5, apart = 1.2, precision = 1): Pole[] {
  const first = polylabel(rings, precision), out = [first];
  if (count < 2 || first.room <= 0) return out;
  const all = rings.flat(), x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
  const step = Math.max(first.room / 2, Math.max(x1 - x0, y1 - y0) / 24), found: Pole[] = [];
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
    const room = poleDistance(rings, x, y);
    if (room >= first.room * ratio) found.push({ x, y, room });
  }
  found.sort((a, b) => b.room - a.room);
  for (const p of found) {
    if (out.length >= count) break;
    if (out.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= apart * Math.min(p.room, q.room))) out.push(p);
  }
  return out;
}
