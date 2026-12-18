import { polygonCentroid } from "d3-polygon";
import { region, type Pt } from "./geometry";
import { hash2, idNum } from "./noise";
import type { Field } from "./types";
import { polarOf, radiusAt } from "./wall-shape";
import type { Kind } from "./vignette";

/**
 * Farmland round a settlement: a ring of irregular patches outside its ground, in a few tones, each with the turn of its furrows. Each patch is a
 * sector of the ring, jittered, and is left out where the ground is wet, wooded, steep, on a road or in another settlement's ground, so that the
 * villages in a forest have none and a town on open ground has a patchwork. Seeded by the place's ID.
 */

/** The width of each row of patches, by kind of settlement; none for a castle. */
const ROWS: Record<Kind, number[]> = { hamlet: [8], village: [10, 9], town: [11, 10, 9], city: [13, 12, 11, 10], castle: [] };
/** The share of patches of each row that are left out (fallow, wood, a pond): more further out, so the farmland frays into open land. */
const DROP = [0.08, 0.22, 0.4, 0.55];
const TAU = Math.PI * 2;

export type FieldPlace = { id: string; kind: Kind; ring: Pt[] };

export function buildFields(places: FieldPlace[], seed: number, fits: (x: number, y: number) => boolean, nearRoad: (x: number, y: number) => boolean): Field[] {
  const out: Field[] = [], regions = places.map((p) => ({ id: p.id, has: region(p.ring).has }));
  for (const place of places) {
    const rows = ROWS[place.kind];
    if (!rows.length || place.ring.length < 3) continue;
    const salt = idNum(place.id) * 31 + seed, key = (a: number, b: number, k: number) => hash2(a, b, salt + k), c = polygonCentroid(place.ring) as Pt;
    const polar = polarOf(place.ring, c), mean = polar.reduce((s, r) => s + r, 0) / polar.length;
    const count = Math.max(8, Math.min(28, Math.round((TAU * (mean + 8)) / 10)));
    const edges = [2.4]; for (const w of rows) edges.push(edges[edges.length - 1] + w);
    const turn = key(0, 0, 1) * TAU;
    const corner = (i: number, level: number, k: number, row: number): Pt => {
      const a = turn + ((i + (key(i, row, 10 + k) - 0.5) * 0.3) / count) * TAU, r = radiusAt(polar, a) + edges[level] + (key(i, level, 20 + k) - 0.5) * 2.6;
      return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
    };
    // The jitter of a corner belongs to the corner, so the patches next to each other meet.
    const at = (i: number, level: number): Pt => corner(i % count, level, 0, 0);
    for (let row = 0; row < rows.length; row++) for (let i = 0; i < count; i++) {
      if (key(i, row, 30) < (DROP[row] ?? 0.4)) continue;
      const q: Pt[] = [at(i, row), at(i + 1, row), at(i + 1, row + 1), at(i, row + 1)], m = polygonCentroid(q) as Pt;
      // A hedge's width of the ground between patches.
      const pts = q.map(([x, y]): Pt => [x + (m[0] - x) * 0.09, y + (m[1] - y) * 0.09]);
      const test: Pt[] = [...pts, m, ...pts.map((p, k): Pt => [(p[0] + pts[(k + 1) % 4][0]) / 2, (p[1] + pts[(k + 1) % 4][1]) / 2])];
      if (test.some(([x, y]) => !fits(x, y) || nearRoad(x, y) || regions.some((r) => r.has(x, y)))) continue;
      const theta = Math.atan2(m[1] - c[1], m[0] - c[0]) * 180 / Math.PI;
      out.push({
        points: pts.map(([x, y]): Pt => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]) as Field["points"],
        tone: Math.floor(key(Math.floor(i / 2), row + 3, 40) * 4) % 4,
        angle: Math.round(theta + (key(i, row, 50) < 0.5 ? 0 : 90) + (key(i, row, 51) - 0.5) * 36),
      });
    }
  }
  return out;
}
