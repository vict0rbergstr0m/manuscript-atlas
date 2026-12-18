import { segX, type Pt } from "./geometry";

/**
 * The wall of a settlement on the world map: a ring with a gap at every gate (where a road crosses it) and a round tower at each corner and
 * either side of every gate. Pure geometry, used by the generator for the gates and by the sheet for the runs of wall between them.
 */

/** Where each road meets the ring: the first crossing of the line that leaves `at` (the road's end at the settlement). Gates nearer than `apart` to one another are one. */
export function gatesOf(ring: Pt[], roads: Pt[][], apart = 6): Pt[] {
  const gates: Pt[] = [];
  for (const line of roads) {
    let hit: Pt | null = null;
    for (let i = 0; i + 1 < line.length && !hit; i++) {
      for (let j = 0; j < ring.length; j++) {
        const p = segX(line[i], line[i + 1], ring[j], ring[(j + 1) % ring.length]);
        if (p) { hit = p; break; }
      }
    }
    if (hit && gates.every((g) => Math.hypot(g[0] - hit![0], g[1] - hit![1]) >= apart)) gates.push([Math.round(hit[0] * 10) / 10, Math.round(hit[1] * 10) / 10]);
  }
  return gates;
}

type Walk = { cum: number[]; total: number; at: (t: number) => Pt; between: (a: number, b: number) => Pt[]; near: (p: Pt) => number };
/** A ring walked by distance along it from its first point. */
export function walk(ring: Pt[]): Walk {
  const n = ring.length, cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]));
  const total = cum[n] || 1;
  const find = (t: number) => { let k = 0; while (k < n - 1 && cum[k + 1] < t) k++; return k; };
  const at = (t0: number): Pt => {
    const t = ((t0 % total) + total) % total, k = find(t), a = ring[k], b = ring[(k + 1) % n], f = (t - cum[k]) / ((cum[k + 1] - cum[k]) || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const part = (a: number, b: number): Pt[] => {
    const pts: Pt[] = [at(a)];
    for (let k = 0; k < n; k++) if (cum[k] > a && cum[k] < b) pts.push(ring[k]);
    pts.push(at(b));
    return pts;
  };
  const between = (a0: number, b0: number): Pt[] => {
    const wrap = a0 >= total ? total : 0, a = a0 - wrap, b = b0 - wrap;
    return b <= total ? part(a, b) : [...part(a, total), ...part(0, b - total).slice(1)];
  };
  const near = (p: Pt) => {
    let best = Infinity, t = 0;
    for (let k = 0; k < n; k++) {
      const a = ring[k], b = ring[(k + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
      const f = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)), d = Math.hypot(p[0] - a[0] - f * dx, p[1] - a[1] - f * dy);
      if (d < best) { best = d; t = cum[k] + f * (cum[k + 1] - cum[k]); }
    }
    return t;
  };
  return { cum, total, at, between, near };
}

/** The ring as open runs of wall, broken by a gap `gap` wide at each gate. With no gate it is one closed run (its first point repeated at the end). */
export function wallRuns(ring: Pt[], gates: Pt[], gap: number): Pt[][] {
  if (ring.length < 3) return [];
  const w = walk(ring);
  if (!gates.length) return [[...ring, ring[0]]];
  const cuts = gates.map((g) => w.near(g)).sort((a, b) => a - b), runs: Pt[][] = [];
  for (let i = 0; i < cuts.length; i++) {
    const from = cuts[i] + gap / 2, next = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + w.total, to = next - gap / 2;
    if (to > from) runs.push(w.between(from, to));
  }
  return runs;
}

/** Towers: one every `spacing` or so round the ring, and one each side of every gate, leaving out those that would stand in a gate's gap. */
export function wallTowers(ring: Pt[], gates: Pt[], gap: number, spacing = 13): Pt[] {
  if (ring.length < 3) return [];
  const w = walk(ring), cuts = gates.map((g) => w.near(g)), count = Math.max(5, Math.min(18, Math.round(w.total / spacing))), out: Pt[] = [];
  const clear = (t: number) => cuts.every((c) => { const u = (((t - c) % w.total) + w.total) % w.total; return Math.min(u, w.total - u) > gap * 0.75; });
  for (let i = 0; i < count; i++) { const t = (i / count) * w.total; if (clear(t)) out.push(w.at(t)); }
  for (const c of cuts) out.push(w.at(c - gap / 2), w.at(c + gap / 2));
  return out.map(([x, y]): Pt => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
