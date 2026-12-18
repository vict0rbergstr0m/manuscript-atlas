import type { Pt } from "./geometry";

/**
 * A planar street graph. Streets are laid into it as straight pieces; wherever one crosses another (or ends on it) both are split into a node, so the
 * ground between the streets can be read back as faces (the town's blocks). Every loop here has an explicit cap.
 */

/** 0-2 are streets (main, side, lane); 3 the town's outline or wall; 4 any other boundary (a landmark's ground, an inner wall, a square). */
export type Edge = { a: number; b: number; rank: number; width: number; dead: boolean };

const CELL = 24;
const cellKey = (ix: number, iy: number) => (ix + 16) * 1024 + (iy + 16);
const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

export type Crossing = { e: number; at: Pt; t: number; node: number };

export class Net {
  nodes: Pt[] = [];
  edges: Edge[] = [];
  incident: number[][] = [];
  private nodeHash = new Map<number, number[]>();
  private edgeHash = new Map<number, number[]>();
  private mark: number[] = [];
  private stamp = 0;

  addNode(p: Pt): number {
    const id = this.nodes.length;
    this.nodes.push(p);
    this.incident.push([]);
    const k = cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)), list = this.nodeHash.get(k);
    if (list) list.push(id); else this.nodeHash.set(k, [id]);
    return id;
  }

  /** The node within `tol` of a point, or -1. */
  nodeNear(p: Pt, tol: number): number {
    const ix = Math.floor(p[0] / CELL), iy = Math.floor(p[1] / CELL);
    let best = -1, bd = tol;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const list = this.nodeHash.get(cellKey(ix + dx, iy + dy));
      if (!list) continue;
      for (const id of list) { const d = Math.hypot(this.nodes[id][0] - p[0], this.nodes[id][1] - p[1]); if (d <= bd) { bd = d; best = id; } }
    }
    return best;
  }

  private register(e: number) {
    const { a, b } = this.edges[e], A = this.nodes[a], B = this.nodes[b];
    const x0 = Math.floor(Math.min(A[0], B[0]) / CELL), x1 = Math.floor(Math.max(A[0], B[0]) / CELL), y0 = Math.floor(Math.min(A[1], B[1]) / CELL), y1 = Math.floor(Math.max(A[1], B[1]) / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) {
      const k = cellKey(ix, iy), list = this.edgeHash.get(k);
      if (list) list.push(e); else this.edgeHash.set(k, [e]);
    }
  }

  /** A straight piece between two nodes; where the pair is already joined the stronger of the two kinds stays. */
  addEdge(a: number, b: number, rank: number, width: number): number {
    if (a === b) return -1;
    for (const e of this.incident[a]) {
      const E = this.edges[e];
      if ((E.a === b || E.b === b) && !E.dead) { if (rank < E.rank) { E.rank = rank; E.width = width; } return e; }
    }
    const e = this.edges.length;
    this.edges.push({ a, b, rank, width, dead: false });
    this.mark.push(0);
    this.incident[a].push(e); this.incident[b].push(e);
    this.register(e);
    return e;
  }

  /** Splits an edge at a node; the new half keeps its kind. */
  split(e: number, m: number): number {
    const E = this.edges[e], b = E.b;
    if (m === E.a || m === b) return -1;
    E.b = m;
    this.incident[b] = this.incident[b].filter((x) => x !== e);
    const e2 = this.edges.length;
    this.edges.push({ a: m, b, rank: E.rank, width: E.width, dead: false });
    this.mark.push(0);
    this.incident[m].push(e, e2); this.incident[b].push(e2);
    this.register(e2);
    return e2;
  }

  /** The edge nearest a point within `tol`, with the nearest point on it. */
  nearestEdge(p: Pt, tol: number, skip?: (e: number) => boolean): { e: number; at: Pt; d: number } | null {
    const ix = Math.floor(p[0] / CELL), iy = Math.floor(p[1] / CELL), reach = Math.ceil(tol / CELL);
    this.stamp++;
    let best: { e: number; at: Pt; d: number } | null = null;
    for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
      const list = this.edgeHash.get(cellKey(ix + dx, iy + dy));
      if (!list) continue;
      for (const e of list) {
        if (this.mark[e] === this.stamp) continue;
        this.mark[e] = this.stamp;
        const E = this.edges[e];
        if (E.dead || (skip && skip(e))) continue;
        const A = this.nodes[E.a], B = this.nodes[E.b], vx = B[0] - A[0], vy = B[1] - A[1], L = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * vx + (p[1] - A[1]) * vy) / L)), q: Pt = [A[0] + t * vx, A[1] + t * vy], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d <= tol && (!best || d < best.d)) best = { e, at: q, d };
      }
    }
    return best;
  }

  /** The first place the segment a-b crosses an edge, skipping edges that touch the nodes `s1` and `s2`. */
  firstCross(a: Pt, b: Pt, s1 = -1, s2 = -1): Crossing | null {
    const x0 = Math.floor(Math.min(a[0], b[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0]) / CELL), y0 = Math.floor(Math.min(a[1], b[1]) / CELL), y1 = Math.floor(Math.max(a[1], b[1]) / CELL);
    this.stamp++;
    const rx = b[0] - a[0], ry = b[1] - a[1];
    let best: Crossing | null = null;
    for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) {
      const list = this.edgeHash.get(cellKey(ix, iy));
      if (!list) continue;
      for (const e of list) {
        if (this.mark[e] === this.stamp) continue;
        this.mark[e] = this.stamp;
        const E = this.edges[e];
        if (E.dead || E.a === s1 || E.b === s1 || E.a === s2 || E.b === s2) continue;
        const C = this.nodes[E.a], D = this.nodes[E.b], sx = D[0] - C[0], sy = D[1] - C[1], den = cross(rx, ry, sx, sy);
        if (Math.abs(den) < 1e-9) continue;
        const t = cross(C[0] - a[0], C[1] - a[1], sx, sy) / den, u = cross(C[0] - a[0], C[1] - a[1], rx, ry) / den;
        if (t <= 1e-4 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) continue;
        if (!best || t < best.t) best = { e, at: [a[0] + t * rx, a[1] + t * ry], t, node: u < 0.002 ? E.a : u > 0.998 ? E.b : -1 };
      }
    }
    return best;
  }

  /** A node at a point: an existing one within `nodeTol`, else one made on the nearest edge within `edgeTol` (splitting it), else a new one. */
  attach(p: Pt, nodeTol = 3, edgeTol = 1.8): number {
    const near = this.nodeNear(p, nodeTol);
    if (near >= 0) return near;
    const hit = this.nearestEdge(p, edgeTol);
    if (hit) {
      const m = this.addNode(hit.at);
      this.split(hit.e, m);
      return m;
    }
    return this.addNode(p);
  }

  /** Lays a polyline (or a closed ring) in, splitting at every crossing. */
  commit(pts: Pt[], rank: number, width: number, closed = false, reach = 1.8) {
    const m = pts.length;
    if (m < 2) return;
    let cur = closed ? this.addNode(pts[0]) : this.attach(pts[0], 3, reach);
    // both ends are placed before anything is laid, so neither can land on the line's own pieces
    const endNode = closed ? -1 : this.attach(pts[m - 1], 3, reach);
    const first = cur, last = closed ? m : m - 1;
    for (let k = 1; k <= last; k++) {
      let tgt = -1, tgtPt: Pt = pts[k % m];
      if (closed && k === m) tgt = first;
      else if (!closed && k === m - 1) { tgt = endNode; tgtPt = this.nodes[tgt]; }
      for (let it = 0; it < 14 && cur !== tgt; it++) {
        const P = this.nodes[cur], Q = tgt >= 0 ? this.nodes[tgt] : tgtPt, x = this.firstCross(P, Q, cur, tgt);
        if (!x) break;
        let mid = x.node;
        if (mid < 0) { mid = this.nodeNear(x.at, 0.6); if (mid < 0) { mid = this.addNode(x.at); this.split(x.e, mid); } }
        if (mid === cur) break;
        this.addEdge(cur, mid, rank, width);
        cur = mid;
      }
      if (tgt < 0) tgt = this.addNode(tgtPt);
      if (cur !== tgt) this.addEdge(cur, tgt, rank, width);
      cur = tgt;
    }
  }

  /** Every inner face of the graph once its dead ends are cut away: corner points and the edge that runs from each corner to the next. */
  faces(): { pts: Pt[]; es: number[] }[] {
    const E = this.edges, N = this.nodes.length, deg = new Int32Array(N), stack: number[] = [];
    for (const e of E) if (!e.dead) { deg[e.a]++; deg[e.b]++; }
    const dead = E.map((e) => e.dead);
    for (let i = 0; i < N; i++) if (deg[i] === 1) stack.push(i);
    for (let guard = 0; stack.length && guard < 100000; guard++) {
      const v = stack.pop()!;
      if (deg[v] !== 1) continue;
      for (const e of this.incident[v]) {
        if (dead[e]) continue;
        dead[e] = true;
        const o = E[e].a === v ? E[e].b : E[e].a;
        deg[v]--; deg[o]--;
        if (deg[o] === 1) stack.push(o);
        break;
      }
    }
    // outgoing half-edges of each node, by angle
    const out: number[][] = Array.from({ length: N }, () => []), pos = new Int32Array(E.length * 2).fill(-1);
    const ang = (h: number) => { const e = E[h >> 1], from = h & 1 ? e.b : e.a, to = h & 1 ? e.a : e.b; return Math.atan2(this.nodes[to][1] - this.nodes[from][1], this.nodes[to][0] - this.nodes[from][0]); };
    const from = (h: number) => (h & 1 ? E[h >> 1].b : E[h >> 1].a), to = (h: number) => (h & 1 ? E[h >> 1].a : E[h >> 1].b);
    for (let e = 0; e < E.length; e++) if (!dead[e]) { out[E[e].a].push(2 * e); out[E[e].b].push(2 * e + 1); }
    const A = new Float64Array(E.length * 2);
    for (let v = 0; v < N; v++) {
      const list = out[v];
      if (list.length > 1) { for (const h of list) A[h] = ang(h); list.sort((x, y) => A[x] - A[y]); }
      for (let i = 0; i < list.length; i++) pos[list[i]] = i;
    }
    const seen = new Uint8Array(E.length * 2), faces: { pts: Pt[]; es: number[] }[] = [];
    const cap = E.length * 2 + 8;
    for (let h0 = 0; h0 < E.length * 2; h0++) {
      if (dead[h0 >> 1] || seen[h0]) continue;
      const ring: number[] = [];
      let h = h0, ok = false;
      for (let step = 0; step < cap; step++) {
        seen[h] = 1;
        if (ring.length && ring[ring.length - 1] === (h ^ 1)) ring.pop(); else ring.push(h);
        const v = to(h), list = out[v], p = pos[h ^ 1];
        if (p < 0 || !list.length) break;
        h = list[(p - 1 + list.length) % list.length];
        if (h === h0) { ok = true; break; }
      }
      // a spike at the seam
      while (ok && ring.length > 2 && ring[0] === (ring[ring.length - 1] ^ 1)) { ring.pop(); ring.shift(); }
      if (!ok || ring.length < 3) continue;
      const pts = ring.map((x) => this.nodes[from(x)]);
      let area = 0;
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; }
      if (area <= 0) continue;
      faces.push({ pts, es: ring.map((x) => x >> 1) });
    }
    return faces;
  }
}
