import { memo, useMemo } from "react";
import { journeyOf } from "../../lib/map-gen/journey";
import { K, LifeBuilder, type Life } from "../../lib/map-gen/life";
import { palette } from "../../lib/map-style";
import { curve } from "./sheet";

/**
 * A character's journey drawn over the sheet: a dashed ink line leg by leg (along the roads where they join the places), with the chapter each
 * stop was reached in at its end, and one small figure walking the latest leg on a loop (drawn by a `LifeCanvas` of its own, so it follows the Life
 * switch and reduced motion like everything else that moves).
 */

export type Journey = ReturnType<typeof journeyOf>;

/** Sheet px a second the traveller walks: a little quicker than the road's walkers, so a leg reads as a journey. */
const PACE = 9;

/** The life of the one traveller, on the latest leg of a journey; null when there is none (a single stop, or a leg without length). */
export function journeyLife(journey: Journey | undefined): Life | null {
  const leg = journey?.legs.at(-1);
  if (!leg) return null;
  const b = new LifeBuilder(), path = b.path(leg.points);
  if (path < 0) return null;
  b.walker(K.WALKER, path, PACE, 0, { loop: true, fade: true, size: 1.2 });
  // Shown from far out: the figure is the point of the line, so it needs no closer a view than the line.
  return b.build({ reveal: 0.5, unit: 1.25 });
}

const INK = palette.ink.base, PAPER = palette.paper.light;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The line and its numbers. `scale` is the screen px per sheet px, which keeps the numbers a readable size as the sheet zooms. */
export const JourneyLines = memo(function JourneyLines({ journey, scale }: { journey: Journey; scale: number }) {
  const lines = useMemo(() => journey.legs.map((leg) => curve.basis(leg.points)), [journey]);
  const size = Math.max(3.4, Math.min(8.5, 8.5 / (scale || 1)));
  // A stop that is come back to has its number set beside the first, so they do not lie on one another.
  const marks = useMemo(() => {
    const seen = new Map<string, number>();
    return journey.stops.map((stop) => { const key = `${Math.round(stop.x)},${Math.round(stop.y)}`, n = seen.get(key) ?? 0; seen.set(key, n + 1); return { ...stop, n }; });
  }, [journey]);
  return (
    <g className="journey" aria-hidden="true">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {lines.map((d, i) => <path key={`h${i}`} d={d} stroke={PAPER} strokeOpacity={0.6} strokeWidth={size * 0.62} />)}
        {lines.map((d, i) => <path key={i} className="journey-line" d={d} stroke={INK} strokeWidth={size * 0.24} strokeDasharray={`${r1(size * 0.8)} ${r1(size * 0.62)}`} />)}
      </g>
      {marks.map(({ x, y, chapter, n }, i) => (
        <g key={i} transform={`translate(${r1(x + n * size * 0.9)} ${r1(y - size * 1.5 - n * size * 0.6)})`}>
          <circle r={size} fill={PAPER} stroke={INK} strokeWidth={size * 0.14} />
          <text className="journey-number" y={size * 0.36} style={{ fontSize: r1(size * (chapter > 99 ? 0.82 : 1.05)) }}>{chapter}</text>
        </g>
      ))}
    </g>
  );
});
