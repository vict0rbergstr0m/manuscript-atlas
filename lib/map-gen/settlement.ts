import type { Pt } from "./geometry";
import { Heap } from "./heap";
import { fbm, idNum } from "./noise";
import { connect, fieldOutline, type Circle } from "./union";

/** Grow a connected settlement over easy ground, retaining concave waterfronts and hillsides. */
export function settlementOutline(circles: Circle[], id: string, seed: number, elevation: (x: number, y: number) => number): Pt[] | null {
  const links = connect(circles.map((c) => ({ ...c, r: 4 }))).slice(circles.length);
  const sources = [...circles, ...links.map((c) => ({ ...c, r: 8 }))];
  const extent = Math.max(
    Math.max(...sources.map((c) => c.x + c.r * 3)) - Math.min(...sources.map((c) => c.x - c.r * 3)),
    Math.max(...sources.map((c) => c.y + c.r * 3)) - Math.min(...sources.map((c) => c.y - c.r * 3)),
  );
  const step = Math.max(2, extent / 180), pad = step * 3;
  const x0 = Math.min(...sources.map((c) => c.x - c.r * 3)) - pad, y0 = Math.min(...sources.map((c) => c.y - c.r * 3)) - pad;
  const cols = Math.ceil((Math.max(...sources.map((c) => c.x + c.r * 3)) + pad - x0) / step) + 1;
  const rows = Math.ceil((Math.max(...sources.map((c) => c.y + c.r * 3)) + pad - y0) / step) + 1;
  const n = cols * rows, height = new Float32Array(n), cost = new Float32Array(n);
  const distance = new Float64Array(n).fill(Infinity), done = new Uint8Array(n), queue = new Heap(), salt = idNum(id);
  const at = (i: number): Pt => [x0 + (i % cols) * step, y0 + Math.floor(i / cols) * step];
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    height[i] = elevation(x, y);
    cost[i] = 0.7 + fbm(x / 11 + salt, y / 11, seed + 83) ** 4 * 12;
  }
  for (const source of sources) {
    let col = Math.round((source.x - x0) / step), row = Math.round((source.y - y0) / step);
    if (height[row * cols + col] < 0) {
      let nearest = -1, best = source.r * 2;
      const reach = Math.ceil(best / step);
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        if (col + dx < 0 || col + dx >= cols || row + dy < 0 || row + dy >= rows) continue;
        const i = (row + dy) * cols + col + dx;
        if (height[i] < 0) continue;
        const [x, y] = at(i), d = Math.hypot(x - source.x, y - source.y);
        if (d < best) { best = d; nearest = i; }
      }
      if (nearest < 0) continue;
      col = nearest % cols; row = Math.floor(nearest / cols);
    }
    const [sx, sy] = at(row * cols + col);
    const budget = source.r * 1.6, core = Math.max(step * 1.5, Math.min(5, source.r / 2));
    const cells = Math.ceil(core / step);
    for (let dy = -cells; dy <= cells; dy++) for (let dx = -cells; dx <= cells; dx++) {
      if (col + dx < 0 || col + dx >= cols || row + dy < 0 || row + dy >= rows) continue;
      const i = (row + dy) * cols + col + dx, [x, y] = at(i), d = Math.hypot(x - sx, y - sy);
      if (d > core || height[i] < 0) continue;
      const value = Math.min(-step / 4, -budget + d);
      if (value < distance[i]) { distance[i] = value; queue.push(value, i); }
    }
  }
  while (queue.size) {
    const i = queue.pop();
    if (done[i]) continue;
    done[i] = 1;
    const col = i % cols, row = Math.floor(i / cols);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || col + dx < 0 || col + dx >= cols || row + dy < 0 || row + dy >= rows) continue;
      const j = i + dy * cols + dx;
      if (height[j] < 0 || (dx && dy && (height[i + dx] < 0 || height[i + dy * cols] < 0))) continue;
      const slope = Math.abs(height[j] - height[i]) / step;
      const next = distance[i] + Math.hypot(dx, dy) * step * ((cost[i] + cost[j]) / 2 + slope * 45);
      if (next < distance[j]) { distance[j] = next; queue.push(next, j); }
    }
  }
  return fieldOutline(Float32Array.from(distance, (d) => Number.isFinite(d) ? -d : -step), cols, rows, x0, y0, step);
}
