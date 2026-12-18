import type { Pt } from "./geometry";

/** Longest-to-shortest spread (standard deviation) a shape needs before its name is set along it, and the steepest and shallowest tilt (degrees) a name takes. */
export const MIN_ELONGATION = 1.6, MAX_TILT = 40, MIN_TILT = 5;

/** The tilt of the principal axis of `points` (a shape's outline or the cells it covers), in degrees from the x axis, y growing down (so a positive tilt runs down to the right). Always in (-90, 90]: text set along it never reads upside down. `elongation` is the spread along the axis over the spread across it. Pure and deterministic. */
export function principalAxis(points: Pt[]): { angle: number; elongation: number } | undefined {
  const n = points.length;
  if (n < 3) return undefined;
  let mx = 0, my = 0;
  for (const [x, y] of points) { mx += x; my += y; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of points) { const dx = x - mx, dy = y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const half = (sxx - syy) / 2, root = Math.hypot(half, sxy), major = (sxx + syy) / 2 + root, minor = (sxx + syy) / 2 - root;
  if (major <= 0) return undefined;
  let angle = (Math.atan2(2 * sxy, sxx - syy) / 2) * (180 / Math.PI);
  if (angle > 90) angle -= 180;
  if (angle <= -90) angle += 180;
  return { angle, elongation: minor > 0 ? Math.sqrt(major / minor) : Infinity };
}

/** The tilt (whole degrees) to set a name at along the shape's axis, or nothing when the shape is too round or the axis too near flat to bother. Capped at `MAX_TILT` either way, so a name never stands on end. */
export function labelTilt(points: Pt[]): number | undefined {
  const axis = principalAxis(points);
  if (!axis || axis.elongation < MIN_ELONGATION) return undefined;
  const tilt = Math.round(Math.max(-MAX_TILT, Math.min(MAX_TILT, axis.angle)));
  return Math.abs(tilt) < MIN_TILT ? undefined : tilt;
}

/** The size of the box that bounds a `w` by `h` box turned by `tilt` degrees about its centre. */
export function tiltedBox(w: number, h: number, tilt: number) {
  const a = (tilt * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { w: w * c + h * s, h: w * s + h * c };
}

/** Straight typographic quotes and apostrophes as curly ones, for display: an opening mark follows the start or a space or bracket; any other is closing or an apostrophe. */
export function typeset(text: string) {
  return text.replace(/(^|[\s([{—])'/g, "$1‘").replace(/'/g, "’").replace(/(^|[\s([{—])"/g, "$1“").replace(/"/g, "”");
}
