import { polygonArea, polygonContains, polygonHull } from "d3-polygon";
import { region, segX, type Pt } from "./geometry";
import type { SettlementFootprint } from "./settlement";
import type { MapPlace } from "./types";

/** Rays cast round a centre: one every 3 degrees. */
export const STEPS = 120;
export type Circle = { x: number; y: number; r: number };
const TAU = Math.PI * 2;
const angleOf = (k: number, steps = STEPS) => (k / steps) * TAU;
const wrap = (a: number) => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;

/** One Chaikin round on a closed outline, or an open line that keeps its ends. */
export const chaikin = (p: Pt[], closed: boolean): Pt[] => {
  const out: Pt[] = closed ? [] : [p[0]], n = closed ? p.length : p.length - 1;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  if (!closed) out.push(p[p.length - 1]);
  return out;
};

/** The convex hull of circles, rounded: sampled round each circle, then smoothed. A lone circle stays a circle. */
export function roundedHull(circles: Circle[], pad = 0): Pt[] {
  const pts = circles.flatMap((c) => Array.from({ length: 28 }, (_, k): Pt => [c.x + Math.cos(angleOf(k, 28)) * (c.r + pad), c.y + Math.sin(angleOf(k, 28)) * (c.r + pad)]));
  let hull: Pt[] = polygonHull(pts) ?? pts;
  for (let r = 0; r < 2; r++) hull = chaikin(hull, true);
  return hull;
}

/** How far the polygon reaches from `centre` along each ray (its farthest crossing); 0 where a ray misses it. */
export function polarOf(poly: Pt[], centre: Pt, steps = STEPS): number[] {
  const far = Math.max(...poly.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]))) + 2;
  return Array.from({ length: steps }, (_, k) => {
    const a = angleOf(k, steps), to: Pt = [centre[0] + Math.cos(a) * far, centre[1] + Math.sin(a) * far];
    let best = 0;
    for (let j = 0; j < poly.length; j++) {
      const hit = segX(centre, to, poly[j], poly[(j + 1) % poly.length]);
      if (hit) best = Math.max(best, Math.hypot(hit[0] - centre[0], hit[1] - centre[1]));
    }
    return best;
  });
}

/** How far the ground reaches along each ray: the farthest sample, every `step` px up to `max`, that `inside` holds. */
export function polarWhere(centre: Pt, inside: (p: Pt) => boolean, max: number, step = 3, steps = STEPS): number[] {
  return Array.from({ length: steps }, (_, k) => {
    const a = angleOf(k, steps), cx = Math.cos(a), cy = Math.sin(a);
    let best = 0;
    for (let d = 0; d <= max; d += step) if (inside([centre[0] + cx * d, centre[1] + cy * d])) best = d;
    return best;
  });
}

export const fromPolar = (centre: Pt, radii: number[]): Pt[] => radii.map((r, k): Pt => [centre[0] + Math.cos(angleOf(k, radii.length)) * r, centre[1] + Math.sin(angleOf(k, radii.length)) * r]);

/** The radius at an angle, between two rays. */
export function radiusAt(radii: number[], angle: number) {
  const t = ((angle / TAU) % 1 + 1) % 1 * radii.length, k = Math.floor(t), f = t - k;
  return radii[k % radii.length] * (1 - f) + radii[(k + 1) % radii.length] * f;
}

/** Rays that missed take their neighbours' reach; with none that hit, the fallback. */
function fillGaps(radii: number[], fallback: number[]): number[] {
  if (!radii.some((r) => r > 0)) return fallback;
  return radii.map((r, k) => {
    if (r > 0) return r;
    let a = 1, b = 1;
    while (a < radii.length && !radii[(k - a + radii.length) % radii.length]) a++;
    while (b < radii.length && !radii[(k + b) % radii.length]) b++;
    const ra = radii[(k - a + radii.length) % radii.length], rb = radii[(k + b) % radii.length];
    return (ra * b + rb * a) / (a + b);
  });
}

const boxcar = (radii: number[], reach: number) => radii.map((_, k) => {
  let sum = 0;
  for (let o = -reach; o <= reach; o++) sum += radii[(k + o + radii.length) % radii.length];
  return sum / (reach * 2 + 1);
});

/**
 * The outline between the ground as it is and the smooth shape it should become: `s` is 0 to 100.
 * The ground's own rugged edge is blurred more the higher `s` goes, and the radii move straight toward the target's.
 */
export function blendRadii(cells: number[], target: number[], s: number): number[] {
  const t = Math.max(0, Math.min(1, s / 100)), have = fillGaps(cells, target);
  const soft = boxcar(have, Math.round(2 + t * 9));
  return soft.map((r, k) => r + (target[k] - r) * t);
}

/** A circle of equal area as radii. */
export const circleRadii = (area: number, steps = STEPS) => Array.from({ length: steps }, () => Math.sqrt(area / Math.PI));

/** How far the circles reach along each ray from `centre`: where a ray leaves the farthest one it crosses, 0 where none. */
export function holdRadii(centre: Pt, circles: Circle[], steps = STEPS): number[] {
  return Array.from({ length: steps }, (_, k) => {
    const a = angleOf(k, steps), ux = Math.cos(a), uy = Math.sin(a);
    let best = 0;
    for (const c of circles) {
      const dx = c.x - centre[0], dy = c.y - centre[1], along = dx * ux + dy * uy, off2 = dx * dx + dy * dy - along * along;
      if (along > 0 && off2 < c.r * c.r) best = Math.max(best, along + Math.sqrt(c.r * c.r - off2));
    }
    return best;
  });
}

/**
 * Bends the outline through each pin: at its angle the radius becomes the pin's distance, and the change fades into the angles round it
 * with a cosine window that widens the further the outline has to move, so the bend never spikes. `hold` radii are a floor.
 */
export function bendRadii(radii: number[], centre: Pt, pins: Pt[], hold?: number[]): number[] {
  const out = radii.slice(), mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
  const apply = (pin: Pt) => {
    const d = Math.hypot(pin[0] - centre[0], pin[1] - centre[1]);
    if (d < mean * 0.15) return;
    // the line runs a hair beyond the place, so that the place still stands inside the ground it bounds
    const angle = Math.atan2(pin[1] - centre[1], pin[0] - centre[0]), delta = d + mean * 0.006 - radiusAt(out, angle);
    const half = Math.min(75, Math.max(12, ((Math.abs(delta) * 1.3) / Math.max(d, mean * 0.2)) * (180 / Math.PI))) * (Math.PI / 180);
    for (let k = 0; k < out.length; k++) {
      const gap = Math.abs(wrap(angleOf(k, out.length) - angle));
      if (gap < half) out[k] += delta * 0.5 * (1 + Math.cos((Math.PI * gap) / half));
    }
  };
  for (let pass = 0; pass < 6; pass++) for (const pin of pins) apply(pin);
  return out.map((r, k) => Math.max(mean * 0.1, hold?.[k] ? Math.max(r, hold[k]) : r));
}

export const polyArea = (p: Pt[]) => Math.abs(polygonArea(p));

/** The nearest walled district a place lies in, whose wall it is on; none means the city's. */
export const wallOwnerId = (tree: { ancestors(id: string): string[]; byId: Map<string, MapPlace> }, id: string) =>
  tree.ancestors(id).find((a) => { const p = tree.byId.get(a); return p?.type === "district" && p.walled; });

/** A place on the wall: any type that stands as a spot, not a district or room. */
export const isPinned = (p: MapPlace) => !!p.onWall && !p.hidden && p.type !== "district" && p.type !== "room";

/**
 * A settlement's ground given the author's wall shape (0 to 100) and the places on its wall.
 * The smooth shape holds `contents` in a rounded hull, scaled to the ground's own area (more where it must, to hold them all), or is a circle of that area with nothing inside.
 * `pins` pull the outline through them, up to `reach` from the centre; `pad` is the room round each place.
 */
export function reshapeFootprint(fp: SettlementFootprint, o: { centre: Pt; shape: number; contents: Pt[]; pins: Pt[]; pad: number; reach: number; elevation: (x: number, y: number) => number }): SettlementFootprint {
  const { centre, pad } = o, rings = o.contents.map((p): Circle => ({ x: p[0], y: p[1], r: pad }));
  const radius = Math.sqrt(fp.area / Math.PI);
  let target = circleRadii(fp.area);
  if (rings.length) {
    const hull = roundedHull([{ x: centre[0], y: centre[1], r: radius }, ...rings]), flat = polarOf(hull, centre);
    let k = Math.sqrt(fp.area / polyArea(hull));
    for (const p of o.contents) k = Math.max(k, (Math.hypot(p[0] - centre[0], p[1] - centre[1]) + pad) / (radiusAt(flat, Math.atan2(p[1] - centre[1], p[0] - centre[0])) || 1));
    target = flat.map((r) => r * k);
  }
  const smooth = blendRadii(polarOf(fp.outline, centre), target, o.shape);
  const pins = o.pins.filter((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]) <= o.reach);
  const hold = holdRadii(centre, rings), outline = fromPolar(centre, pins.length ? bendRadii(smooth, centre, pins, hold) : smooth.map((r, k) => Math.max(r, hold[k])));
  const zone = region(outline), holes = fp.holes.filter((hole) => zone.has(hole[0][0], hole[0][1])), holeZones = holes.map(region);
  const area = Math.max(0, polyArea(outline) - holes.reduce((sum, hole) => sum + polyArea(hole), 0));
  return { ...fp, outline, holes, area, has: (x, y) => zone.has(x, y) && !holeZones.some((hole) => hole.has(x, y)) && o.elevation(x, y) >= 0 };
}

/**
 * A town shaped by its blobs, with places on its wall: the outline bends locally along its own normal to run through each pin, with a cosine window along the line (wider the further it moves).
 * Pins farther than `reach` from the outline are left alone. The line runs a hair beyond a pin it takes in, so the place stays inside.
 */
export function bendOutline(fp: SettlementFootprint, pins: Pt[], o: { pad: number; reach: number; elevation: (x: number, y: number) => number }): SettlementFootprint {
  const n = fp.outline.length;
  if (!pins.length || n < 8) return fp;
  const pts = fp.outline.map((p): Pt => [p[0], p[1]]), cum = [0];
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i % n][0] - pts[i - 1][0], pts[i % n][1] - pts[i - 1][1]));
  const total = cum[n], hair = o.pad * 0.05;
  const normal = (at: Pt[], i: number): Pt => {
    const a = at[(i - 2 + n) % n], b = at[(i + 2) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  // which way is out: at the leftmost vertex the normal must point left
  let left = 0;
  for (let i = 1; i < n; i++) if (pts[i][0] < pts[left][0]) left = i;
  const out = normal(pts, left)[0] < 0 ? 1 : -1;
  for (let pass = 0; pass < 3; pass++) for (const pin of pins) {
    let at = 0, d = Infinity;
    for (let i = 0; i < n; i++) { const e = Math.hypot(pts[i][0] - pin[0], pts[i][1] - pin[1]); if (e < d) { d = e; at = i; } }
    if (d > o.reach) continue;
    const inside = polygonContains(pts, pin), delta = inside ? -Math.max(0, d - hair) : d + hair;
    if (Math.abs(delta) < hair) continue;
    const half = Math.max(Math.abs(delta) * 3, o.pad * 1.5), normals = pts.map((_, i) => normal(pts, i));
    for (let i = 0; i < n; i++) {
      const gap = Math.min(Math.abs(cum[i] - cum[at]), total - Math.abs(cum[i] - cum[at]));
      if (gap >= half) continue;
      const w = delta * 0.5 * (1 + Math.cos((Math.PI * gap) / half)) * out;
      pts[i] = [pts[i][0] + normals[i][0] * w, pts[i][1] + normals[i][1] * w];
    }
  }
  const zone = region(pts), holes = fp.holes.filter((hole) => zone.has(hole[0][0], hole[0][1])), holeZones = holes.map(region);
  const area = Math.max(0, polyArea(pts) - holes.reduce((sum, hole) => sum + polyArea(hole), 0));
  return { ...fp, outline: pts, holes, area, has: (x, y) => zone.has(x, y) && !holeZones.some((hole) => hole.has(x, y)) && o.elevation(x, y) >= 0 };
}
