import { hash2, rng } from "../map-gen/noise";
import type { Pt } from "../map-gen/geometry";
import { LIGHT } from "./palette";

/**
 * The geometry of the map's trees, as plain numbers: broadleaf crowns (a cloud of three to six lobes), conifers (jagged tiers), shrubs and dead
 * trees. Nothing here draws; `app/map/tree-sprites.ts` paints the shapes. The units are the glyph's: x runs across, y grows down, and the foot of
 * a tree is on y = 0 so that a glyph placed at a point stands on it (which is what sorting glyphs by y, back to front, wants). Crowns rise above y = 0.
 *
 * A crown or conifer comes in `TONES` shades, and the shade belongs to the variant (`toneOf`): the lightest for the edge of a wood, the darkest for its
 * heart, so a stand reads as one mass that darkens inward without every variant being drawn three times.
 */

export const CROWN_VARIANTS = 16, FIR_VARIANTS = 10, SHRUB_VARIANTS = 6, SNAG_VARIANTS = 4, TONES = 3;
export type TreeKind = "crown" | "fir" | "shrub" | "snag";
const COUNT: Record<TreeKind, number> = { crown: CROWN_VARIANTS, fir: FIR_VARIANTS, shrub: SHRUB_VARIANTS, snag: SNAG_VARIANTS };
export const treeVariants = (kind: TreeKind) => COUNT[kind];

/** The name a tree is registered under. */
export const crownIcon = (n: number) => `g-crown-v${n}`;
export const firIcon = (n: number) => `g-fir-v${n}`;
export const shrubIcon = (n: number) => `g-shrub-v${n}`;
export const snagIcon = (n: number) => `g-snag-v${n}`;
export const treeIcon = (kind: TreeKind, n: number) => `g-${kind}-v${n}`;
/** The kind and variant of a tree's icon, or null if it is not one of these. */
export function treeOf(icon: string): { kind: TreeKind; n: number } | null {
  const m = /^g-(crown|fir|shrub|snag)-v(\d+)$/.exec(icon);
  return m ? { kind: m[1] as TreeKind, n: Number(m[2]) } : null;
}
/** Whether an icon is a tree of the woods or of the open land (this module's, or the old stamps). */
export const isTreeIcon = (icon: string) => treeOf(icon) !== null || /^g-tree-/.test(icon);

/** The shade of a variant, 0 lightest to `TONES` - 1 darkest. */
export const toneOf = (n: number) => n % TONES;
/** The variants of a kind that are of a shade. */
export const variantsOfTone = (kind: TreeKind, tone: number) => Array.from({ length: COUNT[kind] }, (_, n) => n).filter((n) => toneOf(n) === tone);

const seeded = (kind: number, n: number) => { const R = rng(Math.floor(hash2(n, kind, 9173) * 2e9) + 1); R(); R(); return R; };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The cast shadow on the ground: an ellipse to the south-east of the foot. */
export type Shadow = { x: number; y: number; rx: number; ry: number };

export type CrownShape = {
  width: number; height: number;
  /** The closed outline of the cloud, scalloped. */ outline: Pt[];
  /** The lit part: the outline drawn smaller and moved towards the light, painted over the shade. */ lit: Pt[];
  /** The notches between lobes, each with a point a little way in, for the short strokes that part one lobe from the next. */ creases: [Pt, Pt][];
  /** The middle of the crown, which the shadow side is measured from. */ centre: Pt;
  shadow: Shadow;
  reach: number;
};
export type FirShape = {
  width: number; height: number;
  outline: Pt[]; /** The shadow face: the right of the tree. */ shade: Pt[]; /** The right edge from the apex down, for the heavier ink line. */ rightEdge: Pt[];
  /** The lower edge of each tier but the last, a zig-zag. */ tiers: Pt[][];
  trunk: [Pt, Pt]; shadow: Shadow; reach: number;
};
export type SnagShape = { width: number; height: number; strokes: { points: Pt[]; width: number }[]; shadow: Shadow; reach: number };

/** A scalloped closed outline round an ellipse: `lobes` bumps, the notches between them cusping inwards. */
function cloud(lobes: number, rx: number, ry: number, cy: number, depth: number, R: () => number, flat: number) {
  const steps = 12 * lobes, shift = Math.floor(R() * steps), phase = (shift / steps) * Math.PI * 2, amps = Array.from({ length: lobes }, () => 0.86 + 0.28 * R());
  const outline: Pt[] = [], notches: number[] = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2, u = ((theta + phase) / (Math.PI * 2)) * lobes, lobe = ((Math.floor(u) % lobes) + lobes) % lobes, f = u - Math.floor(u);
    const bump = Math.sin(Math.PI * f) ** 0.6;
    const r = amps[lobe] * (1 - depth * (1 - bump));
    const s = Math.sin(theta);
    outline.push([Math.cos(theta) * rx * r, cy + s * ry * r * (s > 0 ? flat : 1)]);
    if ((i + shift) % 12 === 0) notches.push(i);
  }
  return { outline, notches };
}

/** Crown `n`: always the same shape for the same number. */
export function crownShape(n: number, scale = 1, kind: 0 | 1 = 0): CrownShape {
  const R = seeded(kind + 1, n), w = (kind ? 7.5 + 2 * R() : 12 + 3.4 * R()) * scale, h = w * (kind ? 0.6 + 0.12 * R() : 0.78 + 0.16 * R());
  const lobes = kind ? 3 : 3 + Math.floor(R() * 4);
  const cy = -h / 2 - 0.9 * scale, { outline, notches } = cloud(lobes, w / 2, h / 2, cy, kind ? 0.16 : 0.28, R, 0.78);
  const shift = [LIGHT[0] * 0.1 * w, LIGHT[1] * 0.1 * h] as const;
  const lit = outline.map(([x, y]): Pt => [x * 0.8 + shift[0], cy + (y - cy) * 0.8 + shift[1]]);
  const creases = notches.map((i): [Pt, Pt] => {
    const [x, y] = outline[i];
    return [[x, y], [x * 0.55, cy + (y - cy) * 0.55]];
  });
  const shadow: Shadow = { x: w * 0.2, y: 0.5 * scale, rx: w * 0.5, ry: Math.max(1.4, w * 0.13) };
  return { width: w, height: h, outline, lit, creases, centre: [0, cy], shadow, reach: Math.ceil(Math.max(w * 0.75, -cy + h / 2, shadow.y + shadow.ry + 1)) + 2 };
}

/** Shrub `n`: a low clump of three lobes. */
export const shrubShape = (n: number): CrownShape => crownShape(n, 1, 1);

/** Conifer `n`: three to five tiers of a jagged cone. */
export function firShape(n: number): FirShape {
  const R = seeded(3, n), tiers = 3 + Math.floor(R() * 3), w = 8 + 3.4 * R(), h = 15 + 5 * R(), foot = -1.4, top = -h;
  // Each tier is a cone from `top` to `bottom`, wider than the last; tier i's lower edge is jagged.
  const left: Pt[] = [], bands: Pt[][] = [];
  const bottoms = Array.from({ length: tiers }, (_, i) => lerp(top + h * 0.38, foot, (i + 1) / tiers));
  const half = (i: number) => (w / 2) * lerp(0.5, 1, tiers === 1 ? 1 : i / (tiers - 1)) * (0.92 + 0.16 * R());
  let prev = top;
  for (let i = 0; i < tiers; i++) {
    const hw = half(i), y1 = bottoms[i], y0 = i ? lerp(prev, y1, 0.38) : top;
    // Down the tier's slope, then a small notch in before the next tier (the lower edge turns up and in).
    left.push([-hw * (i ? 0.42 : 0.02), y0]);
    left.push([-hw, y1]);
    if (i < tiers - 1) left.push([-hw * 0.5, y1 - (y1 - prev) * 0.1 - 0.4]);
    bands.push([[-hw, y1], [-hw * 0.5, y1 - 0.5 - R() * 0.6], [0, y1 - 0.2 - R() * 0.8], [hw * 0.5, y1 - 0.5 - R() * 0.6], [hw, y1]]);
    prev = y1;
  }
  // Mirror to the right, with its own wobble.
  const right = [...left].reverse().map(([x, y]): Pt => [-x * (0.95 + 0.1 * R()), y]);
  const outline: Pt[] = [[0, top - 0.4], ...left.slice(1), ...right.slice(0, -1)];
  // The right side from the apex down is the shadow face.
  const rightEdge: Pt[] = [[0, top - 0.4], ...[...right].reverse().slice(1)];
  const shade: Pt[] = [...rightEdge, [0, foot]];
  const shadow: Shadow = { x: w * 0.25, y: 0.5, rx: w * 0.55, ry: Math.max(1.3, w * 0.13) };
  bands.pop();
  return { width: w, height: h, outline, shade, rightEdge, tiers: bands, trunk: [[0, foot], [0, 0.4]], shadow, reach: Math.ceil(Math.max(w * 0.7, h + 1, shadow.rx + shadow.x)) + 2 };
}

/** Dead tree `n`: a bare trunk with a few forking boughs, leaning a little. */
export function snagShape(n: number): SnagShape {
  const R = seeded(4, n), h = 11 + 4 * R(), lean = (R() - 0.5) * 3, strokes: SnagShape["strokes"] = [];
  const trunk: Pt[] = [[0, 0], [lean * 0.3, -h * 0.4], [lean, -h * 0.8]];
  strokes.push({ points: trunk, width: 1.15 });
  const limbs = 3 + Math.floor(R() * 2);
  for (let i = 0; i < limbs; i++) {
    const side = i % 2 ? 1 : -1, at = 0.35 + 0.5 * (i / limbs) + 0.05 * R(), bx = lean * at, by = -h * at, len = (3 + 3.5 * R()) * (1 - at * 0.45);
    const mid: Pt = [bx + side * len * 0.55, by - len * 0.5], end: Pt = [bx + side * len, by - len * (0.85 + 0.4 * R())];
    strokes.push({ points: [[bx, by], mid, end], width: 0.7 });
    if (R() < 0.6) strokes.push({ points: [mid, [mid[0] + side * len * 0.3, mid[1] - len * 0.5]], width: 0.5 });
  }
  strokes.push({ points: [trunk[2], [lean + (R() - 0.5) * 1.6, -h - 1.6]], width: 0.6 });
  const shadow: Shadow = { x: 1.8, y: 0.4, rx: 3.4, ry: 1.1 };
  return { width: 9, height: h + 2, strokes, shadow, reach: Math.ceil(Math.max(h + 3, 8)) };
}
