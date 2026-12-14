import { polygonArea, polygonContains } from "d3-polygon";
import { region, type Pt } from "./geometry";
import { fbm, idNum } from "./noise";
import type { SettlementFootprint } from "./settlement";
import { connect, fieldContours, type Circle } from "./union";

/** What a town with extra blobs is shaped by: its blobs (the first is its own spot), the places it must reach, and how clean its edge is (0 rugged, 1 smooth). */
export type Shape = { blobs: Circle[]; reach?: Pt[]; edge?: number };

const GRID = 147, LN2 = Math.LN2;

/** The scale of the radii at which the circles first form one piece: the longest link of the shortest tree through them. */
function touching(c: Circle[]) {
  const done = [0], link = c.map((b) => Math.hypot(b.x - c[0].x, b.y - c[0].y) / (b.r + c[0].r));
  let worst = 0;
  while (done.length < c.length) {
    let next = -1;
    for (let i = 0; i < c.length; i++) if (!done.includes(i) && (next < 0 || link[i] < link[next])) next = i;
    worst = Math.max(worst, link[next]); done.push(next);
    for (let i = 0; i < c.length; i++) link[i] = Math.min(link[i], Math.hypot(c[i].x - c[next].x, c[i].y - c[next].y) / (c[i].r + c[next].r));
  }
  return worst;
}

/**
 * A town that takes the shape of its blobs at the area it needs. Each blob is a soft ball; the balls add up to a field (metaballs), so blobs that touch merge with smooth necks.
 * One common factor `k` scales every radius until the blobs' union, on dry ground, has the target area, so the thin parts stay thin; then the cutoff of the field is bisected to hit the area exactly.
 * A place outside the shape gets a small ball of its own, joined by a neck. Only ground connected to the town's own spot counts.
 */
export function shapedFootprint(
  shape: Shape, id: string, seed: number, elevation: (x: number, y: number) => number, targetArea: number, width: number, heightLimit: number,
): SettlementFootprint {
  const rho = Math.sqrt(targetArea / Math.PI), main = shape.blobs[0];
  const tiny = rho * 0.02, own = shape.blobs.map((b) => ({ ...b, r: Math.max(b.r, tiny) }));
  // Blobs that would no longer touch pull together about the town's own spot instead: a small population gives a smaller copy of the shape, not a string of beads, and a blob drawn far away comes in close.
  const link = touching(own), grown = (k: number) => {
    const pull = k >= link ? 1 : k / link;
    return own.map((c): Circle => ({ x: main.x + (c.x - main.x) * pull, y: main.y + (c.y - main.y) * pull, r: c.r * k }));
  };
  // k: the one factor on every radius at which the union of the blobs covers the target over the given sample points (each standing for `cell` of area)
  // `soft` counts where the balls' summed field reaches one half, as the town will be cut, rather than where one ball does
  const fit = (points: Pt[], cell: number, soft = false) => {
    let lowK = 0.02, highK = 12;
    for (let i = 0; i < (soft ? 14 : 22); i++) {
      const mid = (lowK + highK) / 2, balls = grown(mid);
      let count = 0;
      for (const [x, y] of points) {
        if (!soft) { if (balls.some((c) => (x - c.x) ** 2 + (y - c.y) ** 2 <= c.r * c.r)) count++; continue; }
        let v = 0;
        for (const c of balls) { const u = ((x - c.x) ** 2 + (y - c.y) ** 2) / (c.r * c.r); if (u < 9) v += Math.exp(-LN2 * u); }
        if (v >= 0.5) count++;
      }
      if (count * cell < targetArea) lowK = mid; else highK = mid;
    }
    return (lowK + highK) / 2;
  };
  // a coarse look, ignoring water, tells how big the shape is; the grid is then laid over that, so a small town far from its blobs is still finely sampled
  const reachTo = (circles: Circle[], pad: number) => ({
    x0: Math.min(...circles.map((c) => c.x - c.r)) - pad, y0: Math.min(...circles.map((c) => c.y - c.r)) - pad,
    x1: Math.max(...circles.map((c) => c.x + c.r)) + pad, y1: Math.max(...circles.map((c) => c.y + c.r)) + pad,
  });
  // a place outside the shape is reached by a neck, so it counts for the grid's reach
  const anchors = shape.reach ?? [], points = anchors.map(([x, y]): Circle => ({ x, y, r: 0 }));
  let window = reachTo(own, rho * 1.5), rough = own;
  for (let pass = 0; pass < 4; pass++) {
    const cs = Math.max(window.x1 - window.x0, window.y1 - window.y0) / 80, coarse: Pt[] = [];
    for (let y = window.y0; y < window.y1; y += cs) for (let x = window.x0; x < window.x1; x += cs) coarse.push([x, y]);
    rough = grown(fit(coarse, cs * cs));
    const next = reachTo(rough, rho * 1.5);
    if ((next.x1 - next.x0) * (next.y1 - next.y0) > (window.x1 - window.x0) * (window.y1 - window.y0) / 4) break;
    window = next;
  }
  const box = reachTo([...rough, ...points], rho * 1.8);
  const { x0, y0, x1, y1 } = box;
  const step = Math.max(x1 - x0, y1 - y0) / (GRID - 1), cols = Math.floor((x1 - x0) / step) + 1, rows = Math.floor((y1 - y0) / step) + 1, n = cols * rows;
  const salt = idNum(id), height = new Float32Array(n);
  const px = (i: number) => x0 + (i % cols) * step, py = (i: number) => y0 + Math.floor(i / cols) * step;
  let source = -1, nearest = Infinity;
  const dry: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const x = px(i), y = py(i);
    height[i] = x <= 0 || y <= 0 || x >= width || y >= heightLimit ? -1 : elevation(x, y);
    const d = Math.hypot(x - main.x, y - main.y);
    if (height[i] >= 0) { dry.push([x, y]); if (d < nearest) { nearest = d; source = i; } }
  }
  const scaled = grown(fit(dry.filter((_, i) => i % 3 === 0), step * step * 3, true));
  const amp = 0.4 * (1 - Math.max(0, Math.min(1, shape.edge ?? 0)));
  const field = new Float32Array(n);
  const lay = (extra: Pt[]) => {
    // a place the shape does not hold well is joined by a neck of small balls
    const balls = connect([...scaled, ...extra.map(([x, y]): Circle => ({ x, y, r: rho * 0.4 }))], rho * 0.2);
    for (let i = 0; i < n; i++) {
      const x = px(i), y = py(i);
      let v = 0;
      for (const c of balls) { const u = Math.hypot(x - c.x, y - c.y) / c.r; if (u < 3) v += Math.exp(-LN2 * u * u); }
      field[i] = amp ? v + (fbm(((x - main.x) / rho) * 3 + salt, ((y - main.y) / rho) * 3, seed + 83) - 0.5) * amp : v;
    }
  };
  const stack = new Int32Array(n), seen = new Uint8Array(n);
  const contour = (cutoff: number) => {
    // only dry ground joined to the town's own spot counts
    seen.fill(0);
    let top = 0;
    if (source >= 0 && field[source] >= cutoff) { stack[top++] = source; seen[source] = 1; }
    while (top) {
      const i = stack[--top], col = i % cols, row = (i - col) / cols;
      for (const j of [col > 0 ? i - 1 : -1, col < cols - 1 ? i + 1 : -1, row > 0 ? i - cols : -1, row < rows - 1 ? i + cols : -1]) {
        if (j < 0 || seen[j] || height[j] < 0 || field[j] < cutoff) continue;
        seen[j] = 1; stack[top++] = j;
      }
    }
    const f = Float32Array.from(field, (v, i) => (seen[i] ? v - cutoff + 1e-4 : height[i] >= 0 && v < cutoff ? Math.max(-0.1, v - cutoff) : -0.05));
    for (let i = 0; i < n; i++) if ((i % cols === 0 || i % cols === cols - 1 || i < cols || i >= n - cols) && f[i] > 0) f[i] = -1e-4;
    const loops = fieldContours(f, cols, rows, 0, 0, 1).map((loop) => loop.map(([x, y]): Pt => [x0 + x * step, y0 + y * step]))
      .sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)));
    const outline = loops[0] ?? [], holes = loops.slice(1).filter((loop) => polygonContains(outline, loop[0]));
    const area = Math.max(0, Math.abs(polygonArea(outline)) - holes.reduce((sum, loop) => sum + Math.abs(polygonArea(loop)), 0));
    return { outline, holes, area };
  };
  const solve = (extra: Pt[]) => {
    lay(extra);
    let low = 0.02, high = Math.max(...field), result = contour(low);
    if (result.area > targetArea) for (let i = 0; i < 18; i++) {
      const mid = (low + high) / 2, next = contour(mid);
      if (next.area > targetArea) low = mid; else high = mid;
      if (Math.abs(next.area - targetArea) < Math.abs(result.area - targetArea)) result = next;
      if (Math.abs(result.area - targetArea) < targetArea * 0.004) break;
    }
    return result;
  };
  // places well inside a blob need no neck; the rest, and any the cutoff still leaves out, get one
  let extra = anchors.filter(([x, y]) => scaled.every((c) => Math.hypot(x - c.x, y - c.y) > c.r * 0.5));
  let result = solve(extra);
  for (let pass = 0; pass < 2; pass++) {
    const zone = region(result.outline);
    const missing = anchors.filter(([x, y]) => !extra.some((e) => e[0] === x && e[1] === y) && !zone.has(x, y) && elevation(x, y) >= 0);
    if (!missing.length) break;
    extra = [...extra, ...missing];
    result = solve(extra);
  }
  const outer = region(result.outline), holes = result.holes.map(region);
  return { ...result, targetArea, has: (x, y) => outer.has(x, y) && !holes.some((hole) => hole.has(x, y)) && elevation(x, y) >= 0 };
}
