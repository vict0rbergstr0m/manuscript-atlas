import type { Pt } from "../map-gen/geometry";

/** The furrows of a field: lines `spacing` apart at `angle` degrees, each clipped to the (convex) quad. */
export function furrows(quad: readonly Pt[], angle: number, spacing: number): [Pt, Pt][] {
  const a = (angle * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
  const across = quad.map(([x, y]) => x * vx + y * vy), low = Math.min(...across), high = Math.max(...across), out: [Pt, Pt][] = [];
  for (let t = low + spacing / 2; t < high; t += spacing) {
    const hits: Pt[] = [];
    for (let i = 0; i < quad.length; i++) {
      const p = quad[i], q = quad[(i + 1) % quad.length], dp = across[i], dq = across[(i + 1) % quad.length];
      if ((dp - t) * (dq - t) <= 0 && dp !== dq) { const f = (t - dp) / (dq - dp); hits.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }
    }
    if (hits.length >= 2) {
      hits.sort((m, n) => m[0] * ux + m[1] * uy - (n[0] * ux + n[1] * uy));
      out.push([hits[0], hits[hits.length - 1]]);
    }
  }
  return out;
}
