import { polygonArea, polygonContains } from "d3-polygon";
import { chain, mean, round1, type Pt } from "./geometry";
import { largest, simplify } from "./inner-wall";
import { edgeSegs, type Mesh } from "./mesh";
import { tints, type Tint } from "../schema/tints";
import { chaikin } from "./wall-shape";

/** Pulls a point that strays outside `ok` toward `centre` until it stands inside. */
function pulled(p: Pt, centre: Pt, ok: (p: Pt) => boolean): Pt {
  for (let t = 0; t <= 1; t += 0.05) { const q: Pt = [p[0] + (centre[0] - p[0]) * t, p[1] + (centre[1] - p[1]) * t]; if (ok(q)) return q; }
  return centre;
}

/** A closed ring held inside `ok`, with its points rounded. */
const held = (ring: Pt[], ok: (p: Pt) => boolean) => {
  const centre: Pt = [mean(ring.map((p) => p[0])), mean(ring.map((p) => p[1]))];
  return ring.map((p) => round1(ok(p) ? p : pulled(p, centre, ok)));
};

/** The outline of the ground of a district, as closed rings: the cell boundary of its largest run and of every run holding a place of its own (`keep`), simplified and smoothed like a wall, and held inside `ok`. Rings with holes come back as one ring each, to be filled with the even-odd rule. */
export function groundRings(m: Mesh, cells: number[], keep: number[], ok: (p: Pt) => boolean): Pt[][] {
  const out: Pt[][] = [];
  for (const run of largest(m, cells, keep)) {
    const set = new Set(run);
    for (const line of chain(edgeSegs(m, (p, q) => set.has(p) !== set.has(q)).map(({ seg }) => seg))) {
      const raw = line.closed ? line.pts.slice(0, -1) : line.pts;
      if (raw.length < 3 || Math.abs(polygonArea(raw)) < 100) continue;
      let ring = simplify([...raw, raw[0]], 3).slice(0, -1);
      if (ring.length < 3) continue;
      for (let r = 0; r < 3; r++) ring = chaikin(ring, true);
      out.push(held(ring, ok));
    }
  }
  return out;
}

/** A smooth outline (a district's own, from its wall shape), held inside `ok`. */
export const outlineRing = (outline: Pt[], ok: (p: Pt) => boolean): Pt[] => held(outline, ok);

/** A closed ring moved `d` px inward along its normals, where that stays inside it; a point that cannot move stays put. */
export function inset(ring: Pt[], d: number): Pt[] {
  const n = ring.length, sign = polygonArea(ring) > 0 ? 1 : -1;
  return ring.map((p, i): Pt => {
    const a = ring[(i - 2 + n) % n], b = ring[(i + 2) % n], tx = b[0] - a[0], ty = b[1] - a[1], L = Math.hypot(tx, ty) || 1;
    const q: Pt = [p[0] - (sign * ty / L) * d, p[1] + (sign * tx / L) * d];
    return polygonContains(ring, q) ? round1(q) : p;
  });
}

/**
 * Colours for districts so that those that touch differ: the author's own first, then each of the rest, in the order given, takes the first colour its neighbours do not wear, starting from one picked by its ID so the same districts keep their colours.
 * `touching[k]` holds the indices of the districts next to district k.
 */
export function colourDistricts(ids: string[], fixed: (Tint | undefined)[], touching: Set<number>[], pick: (id: string) => number): Tint[] {
  const out: (Tint | undefined)[] = [...fixed];
  ids.forEach((id, k) => {
    if (out[k]) return;
    const used = new Set([...touching[k]].map((j) => out[j]));
    const start = pick(id) % tints.length;
    out[k] = tints[[...tints.keys()].map((t) => (start + t) % tints.length).find((t) => !used.has(tints[t])) ?? start];
  });
  return out as Tint[];
}

/** A district's Size in metres of radius, to the nearest 10 m, from its stored reach (percent of the map's width: 1 % is 10 m per km of the width). It does not depend on the city view's zoom. */
export const sizeMetres = (reach: number | undefined, widthKm: number) => Math.round((reach ?? 0) * widthKm) * 10;
/** The reach to store for a Size in metres. */
export const reachOfMetres = (metres: number, widthKm: number) => +(metres / (widthKm * 10)).toFixed(8);
