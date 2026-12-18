import { palette } from "../../lib/map-style";
import {
  CROWN_VARIANTS, FIR_VARIANTS, SHRUB_VARIANTS, SNAG_VARIANTS, crownIcon, crownShape, firIcon, firShape, shrubIcon, shrubShape, snagIcon, snagShape, toneOf,
  type CrownShape, type FirShape, type Shadow, type SnagShape,
} from "../../lib/map-style/trees";
import { GRASS_VARIANTS, grassIcon } from "../../lib/map-gen/meadow";
import type { Pt } from "../../lib/map-gen/geometry";
import { registerSprite, type Context } from "./glyph-canvas";

/**
 * The trees of the woods and the open land, drawn by code from the shapes of `lib/map-style/trees`: a crown is a scalloped cloud with its lit
 * north-west and a darker south-east, a conifer a stack of jagged tiers, a shrub a low clump, a dead tree a few bare boughs. Each stands on a small
 * cast shadow to the south-east. The ink is only a light line on the shadow side, so crowns that overlap run together into one mass of canopy.
 * Registered as `g-crown-v{n}`, `g-fir-v{n}`, `g-shrub-v{n}` and `g-snag-v{n}`; the shade of a variant is `toneOf(n)`.
 */

const ink = palette.ink.base;
const TONE_NAMES = ["edge", "mid", "heart"] as const;
const trace = (context: Context, points: readonly Pt[], close = false) => {
  context.beginPath();
  points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
  if (close) context.closePath();
};
const fill = (context: Context, points: readonly Pt[], color: string, alpha = 1) => { context.fillStyle = color; context.globalAlpha = alpha; trace(context, points, true); context.fill(); };
const line = (context: Context, points: readonly Pt[], width: number, alpha: number, color: string = ink) => {
  context.strokeStyle = color; context.lineWidth = width; context.globalAlpha = alpha; context.lineCap = "round"; context.lineJoin = "round";
  trace(context, points); context.stroke();
};
const cast = (context: Context, { x, y, rx, ry }: Shadow) => {
  context.fillStyle = palette.ink.umber; context.globalAlpha = 0.17;
  context.beginPath(); context.ellipse(x, y, rx, ry, 0.12, 0, Math.PI * 2); context.fill();
};

function drawCrown(context: Context, shape: CrownShape, colors: { lit: string; shade: string }) {
  const { outline, lit, creases, centre, shadow } = shape;
  cast(context, shadow);
  fill(context, outline, colors.shade);
  context.save();
  trace(context, outline, true); context.clip();
  fill(context, lit, colors.lit);
  // A few creases between lobes keep a big crown from reading as one blob.
  for (const [a, b] of creases) line(context, [a, b], 0.5, 0.2, colors.shade);
  context.restore();
  // Ink only along the lower, shadow side, and light.
  let open = false;
  context.strokeStyle = ink; context.lineWidth = 0.6; context.globalAlpha = 0.5; context.lineCap = "round"; context.lineJoin = "round";
  context.beginPath();
  const n = outline.length;
  for (let i = 0; i <= n; i++) {
    const [x, y] = outline[i % n], on = (x - centre[0]) * 0.45 + (y - centre[1]) * 0.9 > 0.1 * shape.height;
    if (on) { if (open) context.lineTo(x, y); else { context.moveTo(x, y); open = true; } } else open = false;
  }
  context.stroke();
  context.globalAlpha = 1;
}

function drawFir(context: Context, shape: FirShape, colors: { lit: string; shade: string }) {
  const { outline, shade, rightEdge, tiers, trunk, shadow } = shape;
  cast(context, shadow);
  line(context, trunk, 1.1, 0.8, palette.ink.bark);
  fill(context, outline, colors.lit);
  context.save();
  trace(context, outline, true); context.clip();
  fill(context, shade, colors.shade);
  for (const band of tiers) line(context, band, 0.55, 0.3, colors.shade);
  context.restore();
  line(context, rightEdge, 0.6, 0.5);
  line(context, [[-shape.width * 0.2, -1.3], [shape.width * 0.5, -1.3]], 0.5, 0.4);
  context.globalAlpha = 1;
}

function drawSnag(context: Context, shape: SnagShape) {
  cast(context, shape.shadow);
  for (const { points, width } of shape.strokes) line(context, points, width, 0.85, palette.forest.snag);
  context.globalAlpha = 1;
}

for (let n = 0; n < CROWN_VARIANTS; n++) {
  const shape = crownShape(n), colors = palette.forest.crown[TONE_NAMES[toneOf(n)]];
  registerSprite(crownIcon(n), (context) => drawCrown(context, shape, colors), shape.reach);
}
for (let n = 0; n < FIR_VARIANTS; n++) {
  const shape = firShape(n), colors = palette.forest.fir[TONE_NAMES[toneOf(n)]];
  registerSprite(firIcon(n), (context) => drawFir(context, shape, colors), shape.reach);
}
for (let n = 0; n < SHRUB_VARIANTS; n++) {
  const shape = shrubShape(n);
  registerSprite(shrubIcon(n), (context) => drawCrown(context, shape, palette.forest.copse), shape.reach);
}
for (let n = 0; n < SNAG_VARIANTS; n++) {
  const shape = snagShape(n);
  registerSprite(snagIcon(n), (context) => drawSnag(context, shape), shape.reach);
}

/** A tuft of grass: three short strokes, fanned, no two alike. */
for (let n = 0; n < GRASS_VARIANTS; n++) {
  const lean = (n - 1.5) * 0.35, long = 2.8 + (n % 2) * 0.9;
  registerSprite(grassIcon(n), (context) => {
    line(context, [[-1.6, 0], [-2.4 + lean, -long * 0.8]], 0.55, 0.65, palette.forest.grass);
    line(context, [[0, 0.2], [lean * 0.6, -long - 0.8]], 0.55, 0.7, palette.forest.grass);
    line(context, [[1.5, 0], [2.6 + lean, -long * 0.7]], 0.55, 0.65, palette.forest.grass);
    context.globalAlpha = 1;
  }, 6);
}
