import { ROOF_TONES } from "../map-gen/buildings";
import type { Pt } from "../map-gen/geometry";
import { LIGHT } from "./palette";

/**
 * The roofs of a city, seen from above: a pitched roof is two slopes split by its ridge, the one that faces the light (`LIGHT`) lit and the other in
 * shade. Houses are grouped by kind of roof and slope so that thousands of them are a handful of paths.
 */

/** The kinds of roof, by the index a building's `tone` holds (`wood` is a hovel's, `ruin` a roofless shell's): the palette's names (`homes.clay` and so on). */
export const ROOFS = ["clay", "slate", "thatch", "weathered", "wood", "ruin"] as const;
export type RoofKind = (typeof ROOFS)[number];
export { ROOF_TONES };

type House = { points: Pt[]; ridge: [Pt, Pt]; tone: number };

/** A roof's two slopes: the polygon cut along its ridge, as [lit, shade]. The lit one is the slope whose middle lies furthest toward the light. */
export function roofSlopes({ points, ridge: [a, b] }: House): [Pt[], Pt[]] {
  const side = ([x, y]: Pt) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  const left: Pt[] = [], right: Pt[] = [], n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i], q = points[(i + 1) % n], sp = side(p), sq = side(q);
    (sp >= 0 ? left : right).push(p);
    if ((sp >= 0) !== (sq >= 0)) {
      const t = sp / (sp - sq), x: Pt = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      left.push(x); right.push(x);
    }
  }
  const toward = (list: Pt[]) => list.reduce((sum, [x, y]) => sum + x * LIGHT[0] + y * LIGHT[1], 0) / (list.length || 1);
  return toward(left) >= toward(right) ? [left, right] : [right, left];
}

const n1 = (v: number) => Math.round(v * 10) / 10;
/** Path data for polygons. */
export const polygonPath = (list: Pt[][]) => list.map((p) => p.length < 3 ? "" : `M${p.map(([x, y]) => `${n1(x)} ${n1(y)}`).join("L")}Z`).join("");

export type RoofPaths = { lit: string[]; shade: string[]; /** Every building's outline, one path, for its shadow. */ foot: string };
/** One path for the lit slopes and one for the shaded slopes of each kind of roof. */
export function roofPaths(buildings: readonly House[]): RoofPaths {
  const lit: Pt[][][] = ROOFS.map(() => []), shade: Pt[][][] = ROOFS.map(() => []);
  for (const house of buildings) {
    const [a, b] = roofSlopes(house), k = ((house.tone % ROOFS.length) + ROOFS.length) % ROOFS.length;
    lit[k].push(a); shade[k].push(b);
  }
  return { lit: lit.map(polygonPath), shade: shade.map(polygonPath), foot: polygonPath(buildings.map(({ points }) => points)) };
}
