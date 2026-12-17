import { hash2, rng } from "../map-gen/noise";
import type { Pt } from "../map-gen/geometry";

/**
 * The geometry of the map's mountains and hills, as plain numbers: a family of seeded peaks and hills, each with a jagged (or rounded) silhouette
 * split by a ridge into a lit face on the west and a shadow face on the east, matching `LIGHT`. Nothing here draws; `app/map/relief-sprites.ts`
 * paints the shapes. A shape's own units are the glyph's: x runs across, y grows down, and the foot of the peak is on y = 0 so that a glyph placed at
 * a point stands on it (which is also what sorting glyphs by y, back to front, wants).
 */

/** Peaks 0 to 31: ten small (foothills), twelve medium, ten big. Peaks from `SNOW_FROM` also come with a snowcap. */
export const PEAK_VARIANTS = 32, SNOW_FROM = 16, HILL_VARIANTS = 12;
export type PeakClass = 0 | 1 | 2;
export const peakClass = (n: number): PeakClass => (n < 10 ? 0 : n < 22 ? 1 : 2);
/** The variants of a size class, and of those the ones that can wear snow. */
export const peaksOfClass = (cls: PeakClass, snow = false) => Array.from({ length: PEAK_VARIANTS }, (_, n) => n).filter((n) => peakClass(n) === cls && (!snow || n >= SNOW_FROM));
/** The name a peak is registered under. */
export const peakIcon = (n: number, snow = false) => (snow ? `g-peak-snow-v${n}` : `g-peak-v${n}`);
export const hillIcon = (n: number) => `g-hill-v${n}`;
/** The variant and snow of a peak's icon, or null if it is not one of these. */
export function peakOf(icon: string): { n: number; snow: boolean } | null {
  const m = /^g-peak-(snow-)?v(\d+)$/.exec(icon);
  return m ? { n: Number(m[2]), snow: Boolean(m[1]) } : null;
}

/** Width and height of a size class at scale 1, before each variant's own variation. */
const CLASS = [{ w: 19, h: 11 }, { w: 28, h: 17 }, { w: 38, h: 26 }] as const;

export type Face = {
  /** The polygon of the face. */ poly: Pt[];
  /** The ridge line that bounds it, from the top down. */ ridge: Pt[];
  /** Short strokes down the face. */ hatch: [Pt, Pt][];
};
export type PeakShape = {
  width: number; height: number;
  /** The top edge from the foot on the left to the foot on the right: x increases, the ends are on y = 0. The shape is this and the straight line of the ground. */
  skyline: Pt[];
  /** Index in `skyline` of the highest point. */ summit: number;
  /** The face towards the light, and the main shadow face with the ridge between them. */ lit: Pt[]; ridge: Pt[]; main: Face;
  /** Shadow faces of the lesser peaks on the light side of the summit. */ spurs: Face[];
  /** Lit slivers of the lesser peaks on the shadow side, painted over the shadow. */ slivers: Pt[][];
  /** The lower edge of the snowcap (a zig-zag across the whole width), when the peak has one. */ snow: Pt[] | null;
  /** Specks of rubble at the foot. */ scree: Pt[];
  /** How far the shape (stroke included) reaches from its origin in any direction. */ reach: number;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seeded = (kind: number, n: number) => { const R = rng(Math.floor(hash2(n, kind, 4711) * 2e9) + 1); R(); R(); return R; };

/** The point a distance `s` along a polyline. */
function along(line: Pt[], s: number): Pt {
  for (let i = 1; i < line.length; i++) {
    const d = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (s <= d || i === line.length - 1) { const t = d ? Math.min(1, s / d) : 0; return [lerp(line[i - 1][0], line[i][0], t), lerp(line[i - 1][1], line[i][1], t)]; }
    s -= d;
  }
  return line[0];
}
const lengthOf = (line: Pt[]) => line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);

/** Strokes down a face from its ridge: short, uneven, each leaning a little away from the light. `floor` keeps them below a snowline. */
function hatching(ridge: Pt[], depth: number, step: number, R: () => number, floor = -Infinity): [Pt, Pt][] {
  const total = lengthOf(ridge), out: [Pt, Pt][] = [];
  for (let s = step * 0.7; s < total - step * 0.3; s += step * (0.8 + 0.5 * R())) {
    const p = along(ridge, s), t = s / total, lean = 0.42 + 0.3 * (R() - 0.5);
    const y0 = Math.max(p[1] + 0.3, floor), x0 = p[0] + 0.7 + (y0 - p[1]) * lean, len = depth * (0.25 + 0.5 * R()) * (1 - 0.35 * t), norm = Math.hypot(lean, 1);
    const y1 = Math.min(-0.4, y0 + (len / norm)), x1 = x0 + (y1 - y0) * lean;
    if (y1 - y0 > 1) out.push([[x0, y0], [x1, y1]]);
  }
  return out;
}

/** Peak `n`: always the same shape for the same number. With `snow` it has a cap above a ragged snowline. */
export function peakShape(n: number, snow = false): PeakShape {
  const cls = peakClass(n), R = seeded(1, n), size = CLASS[cls];
  const W = size.w * (0.86 + 0.28 * R()), H = size.h * (0.86 + 0.28 * R());
  // 0 is round and old, 1 is alpine.
  const sharp = cls === 2 ? 1 : cls === 1 ? 0.6 : 0.3;
  const sx = (R() - 0.5) * 0.36 * W;

  // The peaks in order from the left; the lesser ones are lower and set further out.
  type Node = { x: number; h: number };
  const side = (sign: -1 | 1): Node[] => {
    const count = cls === 0 ? (R() < 0.3 ? 1 : 0) : R() < 0.2 ? 0 : R() < 0.6 ? 1 : 2;
    const nodes: Node[] = [], lo = sx + sign * 0.2 * W, hi = sign * 0.36 * W;
    for (let j = 0; j < count; j++) {
      const x = lerp(lo, hi, (j + 0.5) / count) + (R() - 0.5) * 0.07 * W;
      if (Math.abs(x - sx) > 0.16 * W && Math.abs(x) < 0.4 * W) nodes.push({ x, h: H * (0.4 + 0.32 * R()) });
    }
    return sign < 0 ? nodes : nodes.reverse();
  };
  const left = side(-1).sort((a, b) => a.x - b.x), right = side(1).sort((a, b) => a.x - b.x);
  const peaks = [...left, { x: sx, h: H }, ...right], mainAt = left.length;

  // The skyline: a shoulder, then up to each peak with a notch between, and down the other side.
  const L: Pt = [-W / 2, 0], Rr: Pt = [W / 2, 0], top: Pt[] = [], valley: Pt[] = [], peakPts: Pt[] = [];
  const shoulder = (from: Pt, to: Node, dir: 1 | -1): Pt[] => {
    const x = lerp(from[0], to.x, 0.38 + 0.2 * R()), y = -to.h * (0.2 + 0.2 * R());
    return R() < 0.65 ? [[x, y], [x + dir * (0.07 + 0.04 * R()) * W, y - 0.07 * H * (0.5 + R())]] : [[x, y]];
  };
  const raw: Pt[] = [L, ...shoulder(L, peaks[0], 1)];
  peaks.forEach((p, i) => {
    const blunt = i === mainAt && sharp < 1 && R() > sharp + 0.15;
    const a: Pt = [blunt ? p.x - 0.7 : p.x, -p.h];
    peakPts.push(a); raw.push(a);
    if (blunt) raw.push([p.x + 0.8, -p.h + 0.35 + 0.4 * R()]);
    if (i + 1 < peaks.length) {
      const q = peaks[i + 1], v: Pt = [lerp(p.x, q.x, 0.4 + 0.2 * R()), -Math.min(p.h, q.h) * (0.32 + 0.3 * R() * (1.2 - 0.5 * sharp))];
      valley.push(v); raw.push(v);
    }
  });
  raw.push(...shoulder(Rr, peaks[peaks.length - 1], -1).reverse(), Rr);
  // Each long run gets one or two bends of its own, sideways when it is steep and up or down when it is not.
  const skyline: Pt[] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy), bends = d > 9 ? 2 : d > 4.5 ? 1 : 0;
    for (let m = 1; m <= bends; m++) {
      const t = (m + (R() - 0.5) * 0.3) / (bends + 1), amp = (0.4 + 0.8 * R()) * (0.6 + 0.6 * sharp) * (R() < 0.5 ? -1 : 1);
      skyline.push(Math.abs(dy) > Math.abs(dx) ? [lerp(a[0], b[0], t) + amp, lerp(a[1], b[1], t)] : [lerp(a[0], b[0], t), lerp(a[1], b[1], t) + amp * 0.8]);
    }
    skyline.push(b);
  }
  for (let i = 1; i < skyline.length - 1; i++) skyline[i][0] = Math.max(skyline[i][0], skyline[i - 1][0] + 0.05);
  for (let i = skyline.length - 2; i > 0; i--) skyline[i][0] = Math.min(skyline[i][0], skyline[i + 1][0] - 0.05);
  const at = (p: Pt) => skyline.indexOf(p);
  let summit = 0;
  skyline.forEach((p, i) => { if (p[1] < skyline[summit][1]) summit = i; });

  // The ridge from the summit to the foot, a little to the shadow side of straight down.
  const S = skyline[summit], bx = Math.max(-W / 2 + 2, Math.min(W / 2 - 2, S[0] + W * (0.05 + 0.14 * R())));
  const ridge: Pt[] = [S, ...[0.28, 0.55, 0.8].map((t): Pt => [lerp(S[0], bx, t) + (R() - 0.5) * 0.05 * W, lerp(S[1], 0, t) + (R() - 0.5) * 0.6]), [bx, 0]];

  // The snowline, if any, a ragged edge about two thirds of the way up.
  const cut = -H * (0.5 + 0.12 * R());
  let zig: Pt[] | null = null;
  if (snow) {
    zig = [];
    const tooth = 2.4 + 0.8 * R();
    for (let x = -W / 2 - 1, i = 0; x <= W / 2 + 1 + tooth; x += tooth * (0.7 + 0.6 * R()), i++) zig.push([x, cut + (i % 2 ? 1.2 + 1.4 * R() : -0.3 * R())]);
  }
  const floor = snow ? cut + 1.6 : -Infinity;

  const main: Face = {
    poly: [...skyline.slice(summit), ...[...ridge].reverse().slice(0, -1)], ridge,
    hatch: hatching(ridge, H * 0.9, cls === 0 ? 1.5 : 1.7, R, floor),
  };
  const lit: Pt[] = [...skyline.slice(0, summit + 1), ...ridge.slice(1)];

  // Lesser peaks: on the light side each has a shadow face of its own, on the shadow side a lit sliver.
  const spurs: Face[] = [], slivers: Pt[][] = [];
  peaks.forEach((p, i) => {
    if (i === mainAt) return;
    const A = peakPts[i], ia = at(A);
    if (i < mainAt) {
      const V = valley[i], iv = at(V), E: Pt = [lerp(A[0], V[0], 0.4), V[1] * 0.35], M: Pt = [lerp(A[0], E[0], 0.5) + 0.4, lerp(A[1], E[1], 0.5)];
      const sub = [A, M, E];
      spurs.push({ poly: [...skyline.slice(ia, iv + 1), E, M], ridge: sub, hatch: hatching(sub, p.h * 0.7, 1.5, R, floor) });
    } else {
      const V = valley[i - 1], iv = at(V), E: Pt = [lerp(A[0], V[0], 0.4), V[1] * 0.35], M: Pt = [lerp(A[0], E[0], 0.5) - 0.3, lerp(A[1], E[1], 0.5)];
      slivers.push([...skyline.slice(iv, ia + 1).reverse(), E, M]);
    }
  });

  const scree: Pt[] = [], dots = cls === 2 ? 8 : cls === 1 ? 4 : R() < 0.4 ? 2 : 0;
  for (let i = 0; i < dots; i++) scree.push([lerp(bx - 0.04 * W, W / 2 + 2.5, R()), 0.9 + 2.4 * R()]);

  const reach = Math.ceil(Math.max(W / 2 + 4, H + 2, 6));
  return { width: W, height: H, skyline, summit, lit, ridge, main, spurs, slivers, snow: zig, scree, reach };
}

export type HillShape = {
  width: number; height: number;
  skyline: Pt[]; /** Index in `skyline` of the highest point, where the stroke thickens. */ apex: number;
  /** The shadow crescents on the right of each hump, and the curved strokes within them. */ crescents: Pt[][]; hachures: Pt[][];
  reach: number;
};

/** Hill `n`: a rounded hump, a third of them double, with a few curved strokes down the shadow side. */
export function hillShape(n: number): HillShape {
  const R = seeded(2, n), double = n % 3 === 2, W = (double ? 27 : 20) + 7 * R(), H1 = W * (0.33 + 0.13 * R()), H2 = H1 * (0.55 + 0.25 * R());
  type Hump = { cx: number; hw: number; h: number };
  const humps: Hump[] = double
    ? (R() < 0.5
      ? [{ cx: -W * 0.2, hw: W * 0.36, h: H1 }, { cx: W * 0.22, hw: W * 0.3, h: H2 }]
      : [{ cx: -W * 0.22, hw: W * 0.3, h: H2 }, { cx: W * 0.2, hw: W * 0.36, h: H1 }])
    : [{ cx: (R() - 0.5) * 0.14 * W, hw: W * 0.5, h: H1 }];
  const height = (x: number) => humps.reduce((m, { cx, hw, h }) => { const u = Math.abs(x - cx) / hw; return u >= 1 ? m : Math.max(m, h * (1 - u * u) ** 1.25); }, 0);
  const skyline: Pt[] = [], steps = Math.round(W / 1.3);
  for (let i = 0; i <= steps; i++) { const x = -W / 2 + (W * i) / steps; skyline.push([x, i === 0 || i === steps ? 0 : -height(x) - (R() - 0.5) * 0.25]); }
  let apex = 0;
  skyline.forEach((p, i) => { if (p[1] < skyline[apex][1]) apex = i; });
  // A crescent per hump, from its top to where its right side ends: at the next hump's foot or the edge.
  const crescents: Pt[][] = [], hachures: Pt[][] = [];
  humps.forEach(({ cx, hw }, k) => {
    const next = humps[k + 1], endX = next ? Math.min(cx + hw, next.cx - next.hw * 0.55) : W / 2;
    const run = skyline.filter((p, i) => i > 0 && p[0] >= cx - 0.05 * hw && p[0] <= endX);
    if (run.length < 3) return;
    const x0 = run[0][0], x1 = run[run.length - 1][0], thick = (t: number) => Math.sin(Math.PI * t) ** 0.8 * (x1 - x0) * 0.42;
    const inner = (f: number, from = 0, to = 1) => run.filter((_, i) => i / (run.length - 1) >= from && i / (run.length - 1) <= to).map((p): Pt => [p[0] - f * thick((p[0] - x0) / (x1 - x0)), p[1]]);
    crescents.push([...run, ...inner(1).reverse()]);
    const count = 2 + Math.floor(R() * 3);
    for (let j = 0; j < count; j++) hachures.push(inner(0.25 + (0.6 * (j + 0.4)) / count, 0.12 + 0.2 * R(), 0.7 + 0.25 * R()));
  });
  return { width: W, height: Math.max(H1, H2), skyline, apex, crescents, hachures, reach: Math.ceil(Math.max(W / 2 + 3, H1 + 3, 6)) };
}

const widths = new Map<string, number>();
/** How wide peak `n` or hill `n` is at scale 1, which sets how far apart neighbours stand. */
export const peakWidth = (n: number) => { const key = `p${n}`; let w = widths.get(key); if (w === undefined) { w = peakShape(n).width; widths.set(key, w); } return w; };
export const hillWidth = (n: number) => { const key = `h${n}`; let w = widths.get(key); if (w === undefined) { w = hillShape(n).width; widths.set(key, w); } return w; };
