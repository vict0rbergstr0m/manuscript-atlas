import { polygonArea, polygonContains } from "d3-polygon";
import { region, type Pt } from "./geometry";
import { Heap } from "./heap";
import { fbm, idNum } from "./noise";
import { shapedFootprint, type Shape } from "./shaped";
import { fieldContours, type Circle } from "./union";

export type SettlementFootprint = {
  outline: Pt[]; holes: Pt[][]; area: number; targetArea: number;
  has: (x: number, y: number) => boolean;
};

// Growing a footprint is the costliest step of a world, and most edits leave it unchanged, so the latest ones are kept by everything they read.
const kept = new Map<string, SettlementFootprint>(), KEPT = 512;

/** `settlementFootprint`, reused when its inputs are equal. `ground` names the terrain behind `elevation` (equal ground gives equal elevation); the footprint is shared, so treat it as immutable. */
export function cachedFootprint(
  ground: string, circles: Circle[], id: string, seed: number, elevation: (x: number, y: number) => number,
  targetArea: number, width: number, heightLimit: number, shape?: Shape,
): SettlementFootprint {
  const key = JSON.stringify([ground, circles, id, seed, targetArea, width, heightLimit, shape ?? null]), hit = kept.get(key);
  if (hit) {
    kept.delete(key); kept.set(key, hit);
    return hit;
  }
  const made = settlementFootprint(circles, id, seed, elevation, targetArea, width, heightLimit, shape);
  kept.set(key, made);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return made;
}

/** A connected, dry footprint measured in sheet area, never a minimum screen radius. */
export function settlementFootprint(
  circles: Circle[], id: string, seed: number, elevation: (x: number, y: number) => number,
  targetArea: number, width: number, heightLimit: number, shape?: Shape,
): SettlementFootprint {
  // With extra blobs the town takes their shape; without, it grows naturally over the ground.
  if (shape) return shapedFootprint(shape, id, seed, elevation, targetArea, width, heightLimit);
  const radius = Math.sqrt(targetArea / Math.PI), step = radius / 18, span = radius * 4;
  const x0 = circles[0].x - span, y0 = circles[0].y - span;
  const cols = 147, rows = 147, n = cols * rows, salt = idNum(id);
  const at = (i: number): Pt => [x0 + (i % cols) * step, y0 + Math.floor(i / cols) * step];
  const height = new Float32Array(n), cost = new Float32Array(n), distance = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n), queue = new Heap();
  let source = -1, nearest = radius * 2;
  const guides = circles.filter((c) => Math.hypot(c.x - circles[0].x, c.y - circles[0].y) < span);
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    height[i] = x <= 0 || y <= 0 || x >= width || y >= heightLimit ? -1 : elevation(x, y);
    const dx = (x - circles[0].x) / radius, dy = (y - circles[0].y) / radius;
    const guide = Math.min(...guides.map((c) => Math.hypot(x - c.x, y - c.y) / Math.max(step, c.r)));
    cost[i] = (0.7 + fbm(dx * 3 + salt, dy * 3, seed + 83) ** 4 * 12) * (1 + Math.min(3, guide) * 0.3);
    const d = Math.hypot(x - circles[0].x, y - circles[0].y);
    if (height[i] >= 0 && d < nearest) { nearest = d; source = i; }
  }
  if (source >= 0) { distance[source] = 0; queue.push(0, source); }
  const reached: number[] = [];
  while (queue.size) {
    const i = queue.pop();
    if (done[i]) continue;
    done[i] = 1;
    reached.push(distance[i]);
    if (reached.length * step * step > targetArea * 1.6) break;
    const col = i % cols, row = Math.floor(i / cols);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || col + dx <= 0 || col + dx >= cols - 1 || row + dy <= 0 || row + dy >= rows - 1) continue;
      const j = i + dy * cols + dx;
      if (height[j] < 0 || (dx && dy && (height[i + dx] < 0 || height[i + dy * cols] < 0))) continue;
      const slope = Math.abs(height[j] - height[i]) * radius / step;
      const next = distance[i] + Math.hypot(dx, dy) * step * ((cost[i] + cost[j]) / 2 + slope * 8);
      if (next < distance[j]) { distance[j] = next; queue.push(next, j); }
    }
  }
  const highBound = reached.at(-1) ?? 0;
  let minCol = cols - 2, maxCol = 1, minRow = rows - 2, maxRow = 1;
  for (let i = 0; i < n; i++) if (distance[i] <= highBound) {
    minCol = Math.min(minCol, i % cols); maxCol = Math.max(maxCol, i % cols);
    minRow = Math.min(minRow, Math.floor(i / cols)); maxRow = Math.max(maxRow, Math.floor(i / cols));
  }
  minCol = Math.max(0, minCol - 2); maxCol = Math.min(cols - 1, maxCol + 2);
  minRow = Math.max(0, minRow - 2); maxRow = Math.min(rows - 1, maxRow + 2);
  const cropCols = Math.max(2, maxCol - minCol + 1), cropRows = Math.max(2, maxRow - minRow + 1);
  const contour = (cutoff: number) => {
    // Trace in grid coordinates: the shared segment joiner's precision must not erase tiny villages.
    const f = Float32Array.from({ length: cropCols * cropRows }, (_, k) => {
      const i = (minRow + Math.floor(k / cropCols)) * cols + minCol + k % cropCols, d = distance[i];
      return height[i] < 0 || !Number.isFinite(d) ? -step : Math.max(-step, cutoff - d);
    });
    const loops = fieldContours(f, cropCols, cropRows, 0, 0, 1)
      .map((loop) => loop.map(([x, y]): Pt => [x0 + (x + minCol) * step, y0 + (y + minRow) * step]))
      .sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)));
    const outline = loops[0] ?? [], holes = loops.slice(1).filter((loop) => polygonContains(outline, loop[0]));
    const area = Math.max(0, Math.abs(polygonArea(outline)) - holes.reduce((sum, loop) => sum + Math.abs(polygonArea(loop)), 0));
    return { outline, holes, area };
  };
  let low = 0, high = highBound;
  let result = contour(high);
  if (result.area > targetArea) for (let i = 0; i < 13; i++) {
    const mid = (low + high) / 2, next = contour(mid);
    if (next.area < targetArea) low = mid;
    else high = mid;
    if (Math.abs(next.area - targetArea) < Math.abs(result.area - targetArea)) result = next;
  }
  const outer = region(result.outline), holes = result.holes.map(region);
  return { ...result, targetArea, has: (x, y) => outer.has(x, y) && !holes.some((hole) => hole.has(x, y)) && elevation(x, y) >= 0 };
}
