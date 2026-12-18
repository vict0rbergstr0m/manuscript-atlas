import { polygonArea } from "d3-polygon";
import { W, chain, f1, mean, type Pt } from "./geometry";
import { Heap } from "./heap";
import { labelTilt } from "./label-axis";

/** The most a realm or region name leans, in degrees. */
const REALM_TILT = 18;
import { isSettlement, isTerritory, type Layout } from "./layout";
import { cellsPath, edgeSegs, type Mesh } from "./mesh";
import { idNum } from "./noise";
import type { Border, Label, LogEntry, Territory } from "./types";

/** Land farther than this from every member, walking the cheapest way, stays unclaimed: 18% of the map's width. Road cost decides who owns the land in reach; the walk's length decides how far reach goes. */
export const CLAIM = 0.18 * W;
/** A muted palette; a realm or region takes one by its id. */
const palette = ["#b5694b", "#5f86a3", "#8c9a4f", "#a0638c", "#c19a3f", "#4f8f86", "#9a7a5e", "#7a6f9f"];

/** Who owns what: `deep[cell]` indexes `ids` (the realm or region that holds the cell, the innermost one), or -1. */
export type Claim = { ids: string[]; deep: Int32Array };

type Ground = { lay: Layout; mesh: Mesh; e: Float32Array; mw: Float32Array; river: Uint8Array; water: Uint8Array; step: (c: number, m: number) => number };

/** Realms, then regions inside them, claim the land nearest their settlements by road cost. Also borders, labels and the log. */
export function claimLand({ lay, mesh, e, mw, river, water, step }: Ground) {
  const { pts, nb, n, del, border } = mesh, { tree, byId } = lay;
  const log: LogEntry[] = [];
  const nameOf = (id: string) => tree.byId.get(id)?.name ?? id;
  const cell = (id: string) => { const p = byId.get(id); return p ? del.find(p.x, p.y) : -1; };
  const parentOf = (id: string) => tree.ancestors(id).find((a) => isTerritory(tree.byId.get(a)!.type));

  // Territories with something inside them, outermost first.
  const list = [...tree.byId.values()].filter((p) => isTerritory(p.type)).map((p) => {
    const inside = tree.descendants(p.id), seeds: number[] = [], members: string[] = [], blobCells: number[] = [];
    for (const id of [p.id, ...inside]) {
      const q = byId.get(id);
      if (!q || (id !== p.id && !isSettlement(q.type) && !isTerritory(q.type))) continue;
      const c = cell(id);
      if (c < 0 || water[c]) continue;
      seeds.push(c);
      if (isSettlement(q.type)) members.push(id);
    }
    // Each extra blob is land the territory claims outright: every dry cell within its reach.
    for (const b of byId.get(p.id)?.blobs.slice(1) ?? []) for (let i = 0; i < n; i++) if (!water[i] && Math.hypot(pts[i][0] - b.x, pts[i][1] - b.y) <= b.r) blobCells.push(i);
    return { id: p.id, kind: p.type as "realm" | "region", seeds, blobCells, members, parent: parentOf(p.id), depth: tree.ancestors(p.id).filter((a) => isTerritory(tree.byId.get(a)!.type)).length };
  }).filter((t) => t.seeds.length || t.blobCells.length).sort((a, b) => a.depth - b.depth);
  const index = new Map(list.map((t, i) => [t.id, i]));
  const up = list.map((t) => (t.parent !== undefined && index.has(t.parent) ? index.get(t.parent)! : -1));
  /** From the outermost territory down to t. */
  const chainOf = list.map((_, i) => { const c: number[] = []; for (let a = i; a >= 0; a = up[a]) c.unshift(a); return c; });
  // An unnamed village or town has no parent. It counts as a settlement of the nearest territory's land (the innermost on a tie), and of the ones above it.
  for (const s of lay.placed) {
    if (!s.unnamed || !isSettlement(s.type)) continue;
    const c = cell(s.id);
    if (c < 0 || water[c]) continue;
    let best = -1, bd = CLAIM;
    list.forEach((t, i) => {
      const d = Math.min(...t.seeds.map((q) => Math.hypot(pts[q][0] - s.x, pts[q][1] - s.y)));
      if (d < bd || (d === bd && best >= 0 && t.depth > list[best].depth)) { bd = d; best = i; }
    });
    if (best >= 0) for (const i of chainOf[best]) { list[i].seeds.push(c); list[i].members.push(s.id); }
  }

  const flood = (sources: [number, number][], allow: (i: number) => boolean) => {
    const D = new Float64Array(n).fill(Infinity), len = new Float64Array(n), own = new Int32Array(n).fill(-1), q = new Heap();
    for (const [c, t] of sources) if (allow(c) && D[c] > 0) { D[c] = 0; own[c] = t; q.push(0, c); }
    while (q.size) {
      const c = q.pop();
      for (const m of nb[c]) {
        if (!allow(m)) continue;
        const nd = D[c] + step(c, m), L = len[c] + Math.hypot(pts[m][0] - pts[c][0], pts[m][1] - pts[c][1]);
        if (nd < D[m] && L <= CLAIM) { D[m] = nd; len[m] = L; own[m] = own[c]; q.push(nd, m); }
      }
    }
    return own;
  };

  const deep = new Int32Array(n).fill(-1);
  // One pass per parent: the territories sharing it compete for the parent's land (or for all land, at the top).
  const groups = new Map<string, number[]>();
  list.forEach((t, i) => { const k = up[i] >= 0 ? `in:${t.parent}` : `top:${t.kind}`; const g = groups.get(k); if (g) g.push(i); else groups.set(k, [i]); });
  for (const members of [...groups.values()].sort((a, b) => list[a[0]].depth - list[b[0]].depth)) {
    const parent = up[members[0]], was = Int32Array.from(deep);
    // Cells of a blob come first, so they win over any other territory's seed.
    const own = flood([...members.flatMap((i) => list[i].blobCells.map((c): [number, number] => [c, i])), ...members.flatMap((i) => list[i].seeds.map((c): [number, number] => [c, i]))], (i) => !water[i] && (parent < 0 || was[i] === parent));
    for (let i = 0; i < n; i++) if (own[i] >= 0) deep[i] = own[i];
  }
  const inside = (i: number, t: number) => deep[i] >= 0 && chainOf[deep[i]].includes(t);

  const color = (id: string) => palette[idNum(id) % palette.length];
  const territories: Territory[] = [], labels: Label[] = [], cellArea = (i: number) => Math.abs(polygonArea(mesh.poly[i]));
  list.forEach((t, k) => {
    const cells: number[] = [];
    for (let i = 0; i < n; i++) if (inside(i, k)) cells.push(i);
    if (!cells.length) return;
    const area = cells.reduce((s, i) => s + cellArea(i), 0);
    territories.push({ id: t.id, kind: t.kind, d: cellsPath(mesh, cells), color: color(t.id), area: Math.round(area), members: t.members.length });

    // The label goes near the claimed cell farthest from the border, nudged toward the middle of the land.
    const dist = new Float64Array(n).fill(Infinity), q = new Heap(), has = new Uint8Array(n);
    for (const i of cells) has[i] = 1;
    for (const i of cells) if (border[i] || nb[i].some((m) => !has[m])) { dist[i] = 0; q.push(0, i); }
    while (q.size) {
      const c = q.pop();
      for (const m of nb[c]) if (has[m]) {
        const nd = dist[c] + Math.hypot(pts[m][0] - pts[c][0], pts[m][1] - pts[c][1]);
        if (nd < dist[m]) { dist[m] = nd; q.push(nd, m); }
      }
    }
    const far = Math.max(...cells.map((i) => dist[i])), cx = mean(cells.map((i) => pts[i][0])), cy = mean(cells.map((i) => pts[i][1]));
    const best = cells.filter((i) => dist[i] >= far * 0.8).sort((a, b) => Math.hypot(pts[a][0] - cx, pts[a][1] - cy) - Math.hypot(pts[b][0] - cx, pts[b][1] - cy))[0];
    const realm = t.kind === "realm", spacing = realm ? 0.3 : 0.2, chars = [...nameOf(t.id)].length || 1;
    const want = realm ? Math.max(22, Math.min(44, 14 + Math.sqrt(area) / 13)) : Math.max(15, Math.min(28, 12 + Math.sqrt(area) / 16));
    // No wider than the land around it.
    const size = Math.max(11, Math.min(want, (far * 2.2) / (chars * (0.55 + spacing))));
    // Other places for the name, deep in the land and well apart.
    const spots = [best];
    for (const i of cells.filter((i) => dist[i] >= far * 0.55 && i !== best).sort((a, b) => dist[b] - dist[a])) {
      if (spots.length < 5 && spots.every((j) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) >= far * 0.9)) spots.push(i);
    }
    const alt = spots.slice(1).map((i): [number, number] => [f1(pts[i][0]), f1(pts[i][1] + size * 0.3)]);
    // A realm's name leans with its land, but only a little: wide-tracked capitals read badly on a slope.
    const lean = labelTilt(cells.map((i): [number, number] => [pts[i][0], pts[i][1]])), tilt = lean && Math.max(-REALM_TILT, Math.min(REALM_TILT, lean));
    labels.push({ id: t.id, text: nameOf(t.id), x: f1(pts[best][0]), y: f1(pts[best][1] + size * 0.3), kind: t.kind, size: f1(size), ...(tilt ? { tilt } : {}), ...(alt.length ? { alt } : {}) });
  });

  // Borders: where two owners meet on land, as joined Voronoi edges. The first level at which two cells' owners differ says whether it is a realm or a region border.
  const levels = (p: number, q: number) => {
    const a = deep[p] < 0 ? [] : chainOf[deep[p]], b = deep[q] < 0 ? [] : chainOf[deep[q]];
    let at = 0;
    while (at < a.length && a[at] === b[at]) at++;
    return a[at] === undefined && b[at] === undefined ? undefined : [a[at], b[at]] as [number | undefined, number | undefined];
  };
  const kindOf = (l: [number | undefined, number | undefined]) => l.some((t) => t !== undefined && list[t].kind === "realm") ? "realm" as const : "region" as const;
  const edges = edgeSegs(mesh, (p, q) => !water[p] && !water[q] && deep[p] !== deep[q] && !!levels(p, q));
  const borders: Border[] = [];
  for (const kind of ["region", "realm"] as const)
    for (const line of chain(edges.filter(({ p, q }) => kindOf(levels(p, q)!) === kind).map(({ seg }) => seg)))
      borders.push({ points: line.pts.map((p): Pt => [f1(p[0]), f1(p[1])]), kind });

  // What each border between two realms mostly follows.
  const reach = lay.placed.filter((p) => ["mountains", "hills", "marsh"].includes(p.type));
  const pairs = new Map<string, Map<string, number>>();
  for (const { seg, p, q } of edges) {
    const l = levels(p, q)!;
    if (l[0] === undefined || l[1] === undefined || list[l[0]].kind !== "realm" || list[l[1]].kind !== "realm") continue;
    const key = [list[l[0]].id, list[l[1]].id].sort().join("\n"), tally = pairs.get(key) ?? new Map<string, number>();
    const mid: Pt = [(seg[0][0] + seg[1][0]) / 2, (seg[0][1] + seg[1][1]) / 2];
    const near = (types: string[]) => reach.filter((r) => types.includes(r.type) && Math.hypot(r.x - mid[0], r.y - mid[1]) < r.r)
      .sort((a, b) => Math.hypot(a.x - mid[0], a.y - mid[1]) / a.r - Math.hypot(b.x - mid[0], b.y - mid[1]) / b.r)[0];
    const high = (e[p] + e[q]) / 2 > 0.5 ? near(["mountains", "hills"]) : undefined, fen = mw[p] > 0.3 || mw[q] > 0.3;
    const what = high ? `along ${high.name}` : river[p] || river[q] ? "along a river" : fen ? `through ${near(["marsh"])?.name ?? "a marsh"}` : "across open country";
    tally.set(what, (tally.get(what) ?? 0) + 1);
    pairs.set(key, tally);
  }
  for (const [key, tally] of [...pairs].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const [a, b] = key.split("\n"), total = [...tally.values()].reduce((s, v) => s + v, 0);
    // A feature that carries a third of the border is named, even when the rest runs over open ground.
    const ranked = [...tally].filter(([what]) => what !== "across open country").sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    const top = ranked[0] && ranked[0][1] >= total * 0.3 ? ranked[0][0] : "across open country";
    log.push({ level: "rule", text: `${nameOf(a)} and ${nameOf(b)} meet ${top}.` });
  }

  // A settlement that sits nearer another realm's settlement than any of its own realm's stands in that realm's land,
  // unless that other settlement is the more isolated one, which is then the stray.
  const realmOf = (id: string) => tree.ancestors(id).find((a) => tree.byId.get(a)!.type === "realm");
  const home = new Map<number, { realm: string; id: string }>();
  for (const s of lay.placed) {
    const realm = isSettlement(s.type) ? realmOf(s.id) : s.type === "realm" ? s.id : undefined, c = cell(s.id);
    if (realm !== undefined && !water[c] && !home.has(c)) home.set(c, { realm, id: s.id });
  }
  const kin = (realm: string, except: string) => [...home.values()].filter((h) => h.realm === realm && h.id !== except).length;
  const probe = new Map<string, { realm: string; own: number; foreign: number; other?: { realm: string; id: string } }>();
  for (const s of lay.placed) {
    const realm = isSettlement(s.type) ? realmOf(s.id) : undefined, from = cell(s.id);
    if (realm === undefined || water[from]) continue;
    const D = new Float64Array(n).fill(Infinity), len = new Float64Array(n), q = new Heap(), found: { realm: string; own: number; foreign: number; other?: { realm: string; id: string } } = { realm, own: Infinity, foreign: Infinity };
    D[from] = 0; q.push(0, from);
    while (q.size && (found.own === Infinity || found.foreign === Infinity)) {
      const c = q.pop(), h = c !== from ? home.get(c) : undefined;
      if (h?.realm === realm) found.own = Math.min(found.own, D[c]);
      else if (h && D[c] < found.foreign) { found.foreign = D[c]; found.other = h; }
      for (const m of nb[c]) {
        if (water[m]) continue;
        const nd = D[c] + step(c, m), L = len[c] + Math.hypot(pts[m][0] - pts[c][0], pts[m][1] - pts[c][1]);
        if (nd < D[m] && L <= CLAIM) { D[m] = nd; len[m] = L; q.push(nd, m); }
      }
    }
    probe.set(s.id, found);
  }
  for (const s of lay.placed) {
    const p = probe.get(s.id);
    if (p && p.other && (p.own < Infinity || kin(p.realm, s.id)) && p.foreign < p.own * 0.75 && p.own >= (probe.get(p.other.id)?.own ?? Infinity))
      log.push({ level: "warn", text: `${s.name} belongs to ${nameOf(p.realm)} but stands in ${nameOf(p.other.realm)}'s land.` });
  }

  return { territories, borders, labels, log, claim: { ids: list.map((t) => t.id), deep } satisfies Claim };
}
