import { palette } from "../../lib/map-style";
import { HILL_VARIANTS, hillIcon, hillShape, PEAK_VARIANTS, peakIcon, peakShape, SNOW_FROM, type HillShape, type PeakShape } from "../../lib/map-style/peaks";
import type { Pt } from "../../lib/map-gen/geometry";
import { registerSprite, type Context } from "./glyph-canvas";

/**
 * Mountains and hills, drawn by code from the shapes of `lib/map-style/peaks`: each variant a jagged silhouette with its lit west face, a warm
 * shadow on the east, ink hatching down the shadow, a heavier ink line on the shadow side and, on the tall ones, a snowcap and a scatter of scree.
 * Registered as `g-peak-v{n}`, `g-peak-snow-v{n}` and `g-hill-v{n}`.
 */

const ink = palette.ink.base, { rock } = palette;
const trace = (context: Context, points: readonly Pt[], close = false) => {
  context.beginPath();
  points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
  if (close) context.closePath();
};
const stroke = (context: Context, points: readonly Pt[], width: number, alpha = 1) => {
  context.strokeStyle = ink; context.lineWidth = width; context.globalAlpha = alpha; context.lineCap = "round"; context.lineJoin = "round";
  trace(context, points); context.stroke();
};
const fill = (context: Context, points: readonly Pt[], color: string, alpha = 1) => { context.fillStyle = color; context.globalAlpha = alpha; trace(context, points, true); context.fill(); };

function drawPeak(context: Context, shape: PeakShape) {
  const { skyline, summit, main, spurs, slivers, snow, scree, width } = shape, outline = skyline;
  // Everything is painted inside the silhouette.
  context.save();
  trace(context, outline, true); context.clip();
  fill(context, outline, rock.lit);
  for (const { poly } of [main, ...spurs]) fill(context, poly, rock.shade);
  for (const poly of slivers) fill(context, poly, rock.lit, 0.55);
  if (snow) {
    const top = Math.min(...skyline.map((p) => p[1])) - 4;
    const cap: Pt[] = [[snow[0][0], top], ...snow, [snow[snow.length - 1][0], top]];
    context.save();
    trace(context, cap, true); context.clip();
    fill(context, outline, rock.snow);
    for (const { poly } of [main, ...spurs]) fill(context, poly, rock.snowShade);
    context.restore();
    stroke(context, snow, 0.55, 0.45);
  }
  // Hatching down each shadow face, trimmed to it.
  for (const face of [main, ...spurs]) {
    context.save();
    trace(context, face.poly, true); context.clip();
    context.strokeStyle = rock.shadow; context.lineWidth = Math.max(0.45, width * 0.017); context.globalAlpha = 0.6; context.lineCap = "round";
    context.beginPath();
    for (const [a, b] of face.hatch) { context.moveTo(a[0], a[1]); context.lineTo(b[0], b[1]); }
    context.stroke();
    context.restore();
  }
  context.restore();
  // Ridges, then the outline: light on the lit side of the summit, heavier on the shadow side.
  stroke(context, main.ridge, 0.6, 0.65);
  for (const { ridge } of spurs) stroke(context, ridge, 0.5, 0.55);
  stroke(context, skyline.slice(0, summit + 1), 0.85);
  stroke(context, skyline.slice(summit), 1.5);
  // The ground at the foot, and rubble where the shadow falls.
  stroke(context, [[skyline[0][0] - 1, 0.3], [skyline[0][0] * 0.4, 0.9], [skyline[skyline.length - 1][0] * 0.4, 0.8], [skyline[skyline.length - 1][0] + 1, 0.2]], 0.6, 0.4);
  context.fillStyle = ink; context.globalAlpha = 0.6;
  scree.forEach(([x, y], i) => { context.beginPath(); context.arc(x, y, i % 2 ? 0.35 : 0.5, 0, Math.PI * 2); context.fill(); });
  context.globalAlpha = 1;
}

function drawHill(context: Context, shape: HillShape) {
  const { skyline, apex, crescents, hachures } = shape;
  context.save();
  trace(context, skyline, true); context.clip();
  fill(context, skyline, rock.lit);
  for (const crescent of crescents) fill(context, crescent, rock.shade, 0.8);
  context.restore();
  for (const line of hachures) stroke(context, line, 0.5, 0.6);
  stroke(context, skyline.slice(0, apex + 1), 0.8);
  stroke(context, skyline.slice(apex), 1.25);
  stroke(context, [[skyline[0][0] - 0.5, 0.3], [0, 0.8], [skyline[skyline.length - 1][0] + 0.5, 0.3]], 0.55, 0.4);
  context.globalAlpha = 1;
}

for (let n = 0; n < PEAK_VARIANTS; n++) {
  for (const snow of n >= SNOW_FROM ? [false, true] : [false]) {
    const shape = peakShape(n, snow);
    registerSprite(peakIcon(n, snow), (context) => drawPeak(context, shape), shape.reach);
  }
}
for (let n = 0; n < HILL_VARIANTS; n++) {
  const shape = hillShape(n);
  registerSprite(hillIcon(n), (context) => drawHill(context, shape), shape.reach);
}
