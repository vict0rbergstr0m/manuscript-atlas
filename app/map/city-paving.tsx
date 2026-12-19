import { memo, useCallback, useMemo, useRef } from "react";
import type { Pt } from "../../lib/map-gen";
import { Merged } from "./city-ink";
import { usePicture, type Ink } from "./ink-picture";

/**
 * The paved streets of a city, painted once into a picture: a darker kerb along each edge (a wide stroke, which as a live path cost a third of the frames
 * of a pan), the paving, and a faint cobble stipple on the main streets to match the squares'. Side streets and lanes stay plain. Until the picture is
 * painted (and where a canvas is missing) the streets are live paths without the kerb and the cobbles.
 */
export type Lane = { rank: number; width: number; d: string };

/** The stones of the city's paving: a few faint dots in a tile, the same as the squares' (`#city-stipple` in map-defs.tsx). */
const STONES: [number, number, number, number][] = [[2.6, 3.1, 0.5, 0.3], [9.1, 1.7, 0.4, 0.24], [6.4, 8.2, 0.5, 0.3], [11.5, 10.6, 0.4, 0.22], [1.4, 11, 0.4, 0.24]];

export const Paving = memo(function Paving({ lanes, streets }: { lanes: Lane[]; streets: { points: Pt[]; width: number }[] }) {
  const box = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, margin = 6;
    for (const { points, width } of streets) {
      margin = Math.max(margin, width + 2);
      for (const [x, y] of points) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    }
    return x1 > x0 ? { x: Math.floor(x0 - margin), y: Math.floor(y0 - margin), width: Math.ceil(x1 - x0 + 2 * margin), height: Math.ceil(y1 - y0 + 2 * margin) } : null;
  }, [streets]);
  const paint = useCallback(({ css, stroke, tile }: Ink) => {
    const kerb = css("--map-city-kerb"), street = css("--map-city-street"), main = css("--map-city-main"), dot = css("--map-cobble-dot");
    for (const { width, d } of lanes) stroke(d, kerb, 0.55, width + 1.7);
    for (const { rank, width, d } of lanes) stroke(d, rank === 0 ? main : street, 1, width);
    const stones = tile(13, 13, (context) => {
      context.fillStyle = dot;
      for (const [x, y, r, alpha] of STONES) { context.globalAlpha = alpha * 1.15; context.beginPath(); context.arc(x, y, r, 0, Math.PI * 2); context.fill(); }
    });
    if (stones) for (const { rank, width, d } of lanes) if (rank === 0) stroke(d, stones, 1, width * 0.86);
  }, [lanes]);
  const probe = useRef<SVGGElement>(null), picture = usePicture(paint, box, probe, 7_000_000);
  if (picture) return <g ref={probe} className="paving-picture"><image href={picture.href} x={picture.x} y={picture.y} width={picture.width} height={picture.height} preserveAspectRatio="none" /></g>;
  return <g ref={probe}>{lanes.map(({ rank, width, d }) => <Merged key={`s${rank}`} className={`st st-r${rank}`} strokeWidth={width} d={d} />)}</g>;
});
