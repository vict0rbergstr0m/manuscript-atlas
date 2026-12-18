import { idNum } from "../map-gen/noise";
import type { Pt } from "../map-gen/geometry";
import type { RoadClass } from "../map-gen/traffic";
import { smooth, wobble } from "./hand";

/**
 * Roads drawn by a hand: the leg's points taken through a smooth curve, then moved a little sideways by noise of where they are (so the same road
 * wanders the same way on every load, and a road laid over the same ground as another meets it), with a stroke of its own for each class.
 */

/** How each class of road is inked: `case` is a darker line under a king's road, which the paper line on top of it leaves as two lines. */
export const ROAD_STYLE: Record<RoadClass, { width: number; case?: number; dash?: string; round?: boolean; wobble: number }> = {
  king: { width: 2.2, case: 4.2, wobble: 0.5 },
  road: { width: 1.8, wobble: 0.7 },
  track: { width: 1.35, dash: "4.4 2.6", wobble: 0.9 },
  path: { width: 1.1, dash: "0.1 2.7", round: true, wobble: 1.0 },
};

const f2 = (v: number) => Math.round(v * 100) / 100;
/** The road's points as hand-drawn polylines: one, or two when a junction sits in the middle (the road has a corner there). */
export function roadLines(points: Pt[], junctionIndex: number | undefined, cls: RoadClass, key: number): Pt[][] {
  const halves = junctionIndex === undefined || junctionIndex <= 0 || junctionIndex >= points.length - 1 ? [points] : [points.slice(0, junctionIndex + 1), points.slice(junctionIndex)];
  return halves.map((half) => half.length < 2 ? half : wobble(smooth(half, 4), ROAD_STYLE[cls].wobble, 0.045, key % 9973 + 11).map(([x, y]): Pt => [f2(x), f2(y)]));
}
/** The seed of a road: where it runs between. */
export const roadKey = (fromId: string, toId: string) => idNum(fromId) * 7 + idNum(toId);
/** Path data for polylines. */
export const polyPath = (lines: Pt[][]) => lines.map((line) => `M${line.map(([x, y]) => `${x} ${y}`).join("L")}`).join("");
