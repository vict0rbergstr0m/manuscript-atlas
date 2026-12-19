import type { LandmarkType } from "../schema/place-types";
import { f1, round1, type Pt } from "./geometry";
import { hash2 } from "./noise";
import { edgeDist, inside } from "./squares";
import type { Glyph, Landmark } from "./types";

/** What the size slider counts, in city px a unit; a landmark's radius is its size times this. */
export const SIZE_UNIT = 12;
export const sizeRange = { min: 1, max: 12 };
/** The size (the place's `reach`) a landmark has when none is set. */
export const landmarkSize: Record<LandmarkType, number> = { castle: 6, temple: 4, market: 4, harbour: 5, park: 5, gate: 3 };
export const landmarkRadius = (kind: LandmarkType, size?: number) =>
  Math.min(sizeRange.max, Math.max(sizeRange.min, size && size > 0 ? size : landmarkSize[kind])) * SIZE_UNIT;

const TAU = Math.PI * 2;
const treeIcons = ["g-tree-b1", "g-tree-b2", "g-tree-b3", "g-tree-s", "g-tree-c1"];
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** A point in the landmark's own frame: `u` runs the way it faces, `v` to its right. */
const frame = (x: number, y: number, angle: number) => {
  const c = Math.cos(rad(angle)), s = Math.sin(rad(angle));
  return (u: number, v: number): Pt => [x + u * c - v * s, y + u * s + v * c];
};
type At = ReturnType<typeof frame>;
const box = (at: At, u0: number, v0: number, u1: number, v1: number): Pt[] => [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
const ring = (x: number, y: number, r: number, n = 20): Pt[] => Array.from({ length: n }, (_, i): Pt => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r]);
const sizeOf = (id: string) => { let h = 7; for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return Math.abs(h) % 9973; };

type Spec = { id: string; kind: LandmarkType; x: number; y: number; r: number; angle: number; seed: number;
  /** A harbour with no water near: one jetty and a small quay. */ dock?: boolean };

/** The ground a landmark claims before its facing is known: what blocks and lots keep out of. A harbour and a gate depend on their facing; the rest are round. */
export function footprint({ kind, x, y, r, angle }: Pick<Spec, "kind" | "x" | "y" | "r" | "angle">): Pt[] {
  const at = frame(x, y, angle);
  if (kind === "harbour") return box(at, -0.55 * r, -0.95 * r, 0.9 * r, 0.95 * r).map(round1);
  if (kind === "gate") return box(at, -0.45 * r, -0.95 * r, 0.8 * r, 0.95 * r).map(round1);
  return ring(x, y, r).map(round1);
}

/** Draws a landmark from its centre, size (radius) and facing. Deterministic from the seed and the place's ID. */
export function buildLandmark(spec: Spec): Landmark {
  const { id, kind, x, y, r, angle, seed } = spec, at = frame(x, y, angle), salt = sizeOf(id), h = (k: number) => hash2(salt, k, seed);
  const out: Landmark = { id, kind, x: f1(x), y: f1(y), r: f1(r), angle: f1(angle), area: footprint(spec), ground: [], walls: [], buildings: [], towers: [], lines: [], dots: [], trees: [] };
  const tower = (p: Pt, radius: number) => out.towers.push({ x: p[0], y: p[1], r: Math.max(3, radius) });

  if (kind === "castle") {
    // A curtain wall round a bailey, a tower at each corner, the gatehouse on the middle of the side that faces `angle`.
    const n = 4 + Math.floor(h(1) * 3), rw = 0.84 * r, apothem = rw * Math.cos(Math.PI / n);
    const corners = Array.from({ length: n }, (_, k): Pt => { const a = Math.PI / n + (k * TAU) / n; return at(rw * Math.cos(a), rw * Math.sin(a)); });
    out.walls.push(corners);
    out.ground.push(corners.map((p): Pt => [x + (p[0] - x) * 0.94, y + (p[1] - y) * 0.94]));
    for (const p of corners) tower(p, 0.11 * r);
    out.lines.push({ kind: "causeway", points: [at(apothem, 0), at(r, 0)] });
    out.buildings.push({ kind: "gatehouse", points: box(at, apothem - 0.09 * r, -0.15 * r, apothem + 0.09 * r, 0.15 * r) });
    tower(at(apothem, -0.17 * r), 0.07 * r); tower(at(apothem, 0.17 * r), 0.07 * r);
    out.buildings.push({ kind: "hall", points: box(at, 0.1 * r, 0.24 * r, 0.42 * r, 0.36 * r) });
    out.buildings.push({ kind: "hall", points: box(at, 0.14 * r, -0.36 * r, 0.4 * r, -0.25 * r) });
    out.buildings.push({ kind: "keep", points: box(at, -0.38 * r, -0.19 * r, 0.06 * r, 0.19 * r) });
    for (const [u, v] of [[-0.38, -0.19], [-0.38, 0.19], [0.06, -0.19], [0.06, 0.19]]) tower(at(u * r, v * r), 0.045 * r);
  } else if (kind === "temple") {
    // A cruciform church: a long nave, a transept and a bell tower at the west end, which faces the parvis. Behind it a churchyard with graves and trees; before it an apron of cobbles.
    const w = 0.17 * r, u0 = -0.8 * r, u1 = 0.34 * r, t0 = -0.4 * r, t1 = -0.1 * r, tv = 0.48 * r;
    const cross: [number, number][] = [[u1, -w], [t1, -w], [t1, -tv], [t0, -tv], [t0, -w], [u0, -w], [u0, w], [t0, w], [t0, tv], [t1, tv], [t1, w], [u1, w]];
    const church = cross.map(([u, v]) => at(u, v));
    out.buildings.push({ kind: "hall", points: church });
    out.buildings.push({ kind: "keep", points: box(at, u1 - 0.02 * r, -0.15 * r, u1 + 0.24 * r, 0.15 * r) });
    const arc = (rr: number, from: number, to: number, n: number): Pt[] => Array.from({ length: n + 1 }, (_, k): Pt => { const a = from + ((to - from) * k) / n; return at(rr * Math.cos(a), rr * Math.sin(a)); });
    const cut = 0.6 * r, aApron = Math.acos(cut / (0.97 * r)), aYard = Math.acos(cut / (0.94 * r));
    out.ground.push(arc(0.97 * r, -aApron, aApron, 8));
    const yard = arc(0.94 * r, aYard, TAU - aYard, 18);
    out.lawn = [yard];
    out.lines.push({ kind: "hedge", points: yard });
    const graves: Pt[] = [], seats: Pt[] = [];
    for (let gy = -0.86 * r, row = 0; gy <= 0.86 * r && graves.length < 70; gy += 6.2, row++) for (let gx = -0.88 * r, k = 0; gx <= 0.5 * r; gx += 6.2, k++) {
      const p = at(gx + (h(600 + row * 31 + k) - 0.5) * 2.4, gy + (h(700 + row * 31 + k) - 0.5) * 2.4);
      if (Math.hypot(p[0] - x, p[1] - y) > 0.84 * r || h(800 + row * 31 + k) > 0.55) continue;
      if (inside(church, p[0], p[1]) || edgeDist(church, p[0], p[1]) < 3.4) continue;
      graves.push(p);
    }
    out.graves = graves;
    for (let k = 0; k < 3; k++) { const a = Math.PI + (h(900 + k) - 0.5) * 1.5 + (k - 1) * 0.55, p = at(Math.cos(a) * 0.74 * r, Math.sin(a) * 0.74 * r); if (!inside(church, p[0], p[1]) && edgeDist(church, p[0], p[1]) > 4) seats.push(p); }
    out.trees = seats.map((p, k) => ({ x: f1(p[0]), y: f1(p[1]), icon: treeIcons[Math.floor(h(950 + k) * treeIcons.length)], scale: f1(0.9 + h(960 + k) * 0.4) })).sort((a, b) => a.y - b.y);
  } else if (kind === "market") {
    // Paved ground with a fountain in a kerb ring, and stalls round it.
    out.ground.push(Array.from({ length: 16 }, (_, k): Pt => { const a = (k / 16) * TAU, rr = r * (0.9 + 0.07 * h(10 + k)); return [x + Math.cos(a) * rr, y + Math.sin(a) * rr]; }));
    out.lines.push({ kind: "kerb", points: ring(x, y, 0.2 * r, 12), closed: true });
    out.dots.push({ kind: "well", x, y, r: Math.max(2.6, 0.09 * r) });
    const count = Math.max(6, Math.min(12, Math.round(r / 5))), phase = h(2) * TAU;
    for (let k = 0; k < count; k++) {
      const a = phase + (k / count) * TAU, rr = r * (0.58 + 0.08 * h(20 + k)), p = frame(x + Math.cos(a) * rr, y + Math.sin(a) * rr, (a * 180) / Math.PI + 90);
      out.buildings.push({ kind: "stall", points: box(p, -0.09 * r, -0.05 * r, 0.09 * r, 0.05 * r) });
    }
  } else if (kind === "park") {
    // A lawn with a winding path, a pond and trees between.
    const phase = h(3) * TAU;
    out.ground.push(Array.from({ length: 24 }, (_, k): Pt => { const a = (k / 24) * TAU, rr = r * (0.84 + 0.1 * Math.sin(3 * a + phase) + 0.05 * h(30 + k)); return [x + Math.cos(a) * rr, y + Math.sin(a) * rr]; }));
    const ph = h(4) * TAU, loop = Array.from({ length: 16 }, (_, k): Pt => { const a = (k / 16) * TAU, rr = 0.52 * r * (1 + 0.12 * Math.sin(3 * a + ph)); return at(Math.cos(a) * rr, Math.sin(a) * rr * 0.9); });
    out.lines.push({ kind: "path", points: loop, closed: true });
    out.lines.push({ kind: "hedge", points: out.ground[0].map((p): Pt => [x + (p[0] - x) * 0.97, y + (p[1] - y) * 0.97]), closed: true });
    const path = [...loop, loop[0]];
    const pond = r >= 40 ? at(0.06 * r, 0.04 * r * Math.sin(phase)) : undefined;
    if (pond) out.dots.push({ kind: "pond", x: pond[0], y: pond[1], r: 0.15 * r });
    const trees: Glyph[] = [];
    for (let gy = -r; gy <= r; gy += 14) for (let gx = -r; gx <= r; gx += 14) {
      const k = Math.round((gx + r) / 14) * 31 + Math.round((gy + r) / 14), px = x + gx + (h(100 + k) - 0.5) * 9, py = y + gy + (h(200 + k) - 0.5) * 9;
      if (Math.hypot(px - x, py - y) > r * 0.82 || h(300 + k) > 0.62) continue;
      if (path.some((q, i) => i && segmentNear(px, py, path[i - 1], q, 9)) || (pond && Math.hypot(px - pond[0], py - pond[1]) < 0.14 * r + 8)) continue;
      trees.push({ x: f1(px), y: f1(py), icon: treeIcons[Math.floor(h(400 + k) * treeIcons.length)], scale: f1(0.8 + h(500 + k) * 0.4) });
    }
    out.trees = trees.sort((a, b) => a.y - b.y);
  } else if (kind === "harbour") {
    // `angle` points at the water. A paved quay along the shore, piers out into the water, warehouses behind.
    const dock = spec.dock, span = dock ? 0.5 : 0.95, quay = 0.2 * r;
    out.ground.push(box(at, -0.5 * r, -span * r, quay, span * r));
    out.lines.push({ kind: "quay", points: [at(quay, -span * r), at(quay, span * r)] });
    const piers = dock ? 1 : r < 50 ? 3 : 4, width = Math.max(5, 0.1 * r);
    for (let k = 0; k < piers; k++) {
      const v = piers === 1 ? 0 : -0.7 * r + (k / (piers - 1)) * 1.4 * r, len = (0.5 + 0.35 * h(40 + k)) * r;
      out.buildings.push({ kind: "pier", points: box(at, quay - 0.03 * r, v - width / 2, quay + len, v + width / 2) });
    }
    // crates and barrels along the quay edge, between the piers
    const stacks: Pt[] = [];
    for (let k = 0, v = -span * r + 6; v < span * r - 4 && k < 40; v += 5 + 4 * h(70 + k), k++) {
      if (h(90 + k) < 0.45) continue;
      if (Array.from({ length: piers }, (_, i) => piers === 1 ? 0 : -0.7 * r + (i / (piers - 1)) * 1.4 * r).some((pv) => Math.abs(pv - v) < width / 2 + 3)) continue;
      stacks.push(at(quay - 2.6 - h(110 + k) * 3, v));
    }
    out.crates = stacks;
    const sheds = dock ? 1 : 3;
    for (let k = 0; k < sheds; k++) {
      const v = sheds === 1 ? 0 : (k - 1) * 0.6 * r, depth = (0.28 + 0.08 * h(50 + k)) * r;
      out.buildings.push({ kind: "hall", points: box(at, -0.42 * r, v - 0.16 * r, -0.42 * r + depth, v + 0.16 * r) });
    }
  } else {
    // A gatehouse across the wall: two round towers, the passage between, a paved apron outside. `angle` points out of the city.
    out.ground.push(box(at, 0.25 * r, -0.5 * r, 0.8 * r, 0.5 * r));
    out.buildings.push({ kind: "gatehouse", points: box(at, -0.28 * r, -0.5 * r, 0.28 * r, 0.5 * r) });
    out.buildings.push({ kind: "passage", points: box(at, -0.3 * r, -0.15 * r, 0.3 * r, 0.15 * r) });
    tower(at(0, -0.68 * r), 0.3 * r); tower(at(0, 0.68 * r), 0.3 * r);
  }

  const rp = (list: Pt[]) => list.map(round1);
  out.ground = out.ground.map(rp); out.walls = out.walls.map(rp);
  out.buildings = out.buildings.map(({ kind: k, points }) => ({ kind: k, points: rp(points) }));
  out.towers = out.towers.map(({ x: tx, y: ty, r: tr }) => ({ x: f1(tx), y: f1(ty), r: f1(tr) }));
  out.lines = out.lines.map(({ points, ...rest }) => ({ ...rest, points: rp(points) }));
  out.dots = out.dots.map(({ x: dx, y: dy, r: dr, kind: k }) => ({ kind: k, x: f1(dx), y: f1(dy), r: f1(dr) }));
  if (out.lawn) out.lawn = out.lawn.map(rp);
  if (out.graves) out.graves = out.graves.map(round1);
  if (out.crates) out.crates = out.crates.map(round1);
  return out;
}

function segmentNear(px: number, py: number, a: Pt, b: Pt, limit: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy) < limit;
}
