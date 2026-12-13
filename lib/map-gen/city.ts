import { H, W, chain, coastLines, f1, grow, nearestOnOutline, overlaps, region, round1, segDist, segX, shrink, type Pt } from "./geometry";
import { ranksOf } from "./detail";
import { keepOnSheet } from "./labels";
import { Heap } from "./heap";
import { isInner, type Placed } from "./layout";
import { cellsPath, cellsWhere, coastSegs, makeMesh } from "./mesh";
import { fbm, hash2, idNum } from "./noise";
import { isLandmarkType, type LandmarkType } from "../schema/place-types";
import { buildLandmark, footprint as landmarkFootprint, landmarkRadius } from "./landmark";
import type { CityMap, Glyph, Label, Landmark, LogEntry, MapInput, Marker, Spot } from "./types";
import { districtWall, wallCrosses, wallGates, wallTowers } from "./inner-wall";
import { icons, solveWorld } from "./world";

export const ZOOM = 4;
const OPENABLE = ["city", "town", "port", "castle"];

type View = Pick<CityMap, "center" | "zoom" | "ky">;
/** World percent to city-view percent at the fitted zoom. A world that is taller or shorter than 700 px stretches y by `ky`. */
export const toCity = (v: View, x: number, y: number): [number, number] => [(x - v.center.x) * v.zoom + 50, (y - v.center.y) * v.zoom * v.ky + 50];
export const toWorld = (v: View, x: number, y: number): [number, number] => [(x - 50) / v.zoom + v.center.x, (y - 50) / (v.zoom * v.ky) + v.center.y];

/** A city, town or port fitted to its real footprint. An explicit zoom retains the view during edits. */
export function buildCity(input: MapInput, cityId: string, viewZoom?: number): CityMap | null {
  const { lay, mesh: wm, e: we, fw: wfw, world, outlines, footprints } = solveWorld(input);
  const c = lay.byId.get(cityId);
  if (!c || !OPENABLE.includes(c.type)) return null;
  const cx = c.x, cy = c.y;
  const isCastle = c.type === "castle", hull = outlines.get(c.id) ?? [], footprint = footprints.get(c.id);
  const reachX = Math.max(...hull.map(([x]) => Math.abs(x - c.x)), 0.000001);
  const reachY = Math.max(...hull.map(([, y]) => Math.abs(y - c.y)), 0.000001);
  const S = input.seed, Z = viewZoom ?? (hull.length ? Math.min(W * 0.33 / reachX, H * 0.33 / reachY) : ZOOM), log: LogEntry[] = world.log.filter(({ placeId }) => placeId === c.id);
  const rule = (text: string) => log.push({ level: "rule", text });
  const toV = (x: number, y: number): Pt => [(x - c.x) * Z + W / 2, (y - c.y) * Z + H / 2];
  const toWd = (x: number, y: number): Pt => [(x - W / 2) / Z + c.x, (y - H / 2) / Z + c.y];

  const m = makeMesh(idNum(c.id) * 101 + S, 46, 32), { pts, n, nb, del } = m, ctr: Pt = [W / 2, H / 2];
  // ground: world elevation and forest, smoothly sampled, plus fine noise
  const e = new Float32Array(n), fw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [wx, wy] = toWd(...pts[i]), k = wm.del.find(wx, wy);
    let sw = 0, se = 0, sf = 0;
    for (const j of [k, ...wm.nb[k]]) {
      const d = Math.hypot(wm.pts[j][0] - wx, wm.pts[j][1] - wy), w = 1 / (d * d + 4);
      sw += w; se += w * we[j]; sf += w * wfw[j];
    }
    e[i] = se / sw + (fbm(pts[i][0] / 70, pts[i][1] / 70, S + 40) - 0.5) * 0.07;
    fw[i] = sf / sw;
  }
  const kids = lay.tree.descendants(c.id)
    .map((id) => lay.tree.byId.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p && !p.hidden && (isInner(p.type) || p.type === "castle"));
  const walled = lay.hulls.has(c.id);
  // A castle has no ground of its own on the world map: the town round it is an oval about its keep.
  const wall = isCastle ? Array.from({ length: 40 }, (_, k): Pt => [W / 2 + Math.cos((k / 40) * Math.PI * 2) * 330, H / 2 + Math.sin((k / 40) * Math.PI * 2) * 235]) : hull.map((p) => toV(...p)), wallRegion = region(wall);
  const sizes = new Map(input.places.map((place) => [place.id, place.reach]));
  const cityAuto: Record<string, { x: number; y: number }> = {};
  const stable: Map<string, Pt> = new Map();
  function suggestedPoint(wanted: Pt): Pt | undefined {
    let best: Pt | undefined, distance = Infinity;
    for (let i = 0; i < n; i++) {
      if (e[i] < 0 || !wallRegion.has(...pts[i]) || (footprint && !footprint.has(...toWd(...pts[i])))) continue;
      const d = Math.hypot(pts[i][0] - wanted[0], pts[i][1] - wanted[1]);
      if (d < distance) { distance = d; best = pts[i]; }
    }
    return best;
  }
  /** A placed spot kept on the city's ground. A place put far off in the world, outside the city, stands at the nearest edge. */
  const stranded: string[] = [];
  function fit(point: Pt, id: string): Pt {
    if (wallRegion.has(...point) && (!footprint || footprint.has(...toWd(...point)))) return point;
    stranded.push(id);
    return suggestedPoint(point) ?? [Math.max(20, Math.min(W - 20, point[0])), Math.max(20, Math.min(H - 20, point[1]))];
  }
  const districts = kids.filter((p) => p.type === "district").sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const directionAngle: Record<string, number> = { n: -90, ne: -45, e: 0, se: 45, s: 90, sw: 135, w: 180, nw: -135 };
  districts.forEach((district, index) => {
    const placed = lay.byId.get(district.id);
    if (placed) { stable.set(district.id, fit(toV(placed.x, placed.y), district.id)); return; }
    const direction = district.conditions?.find((condition) => condition.direction)?.direction;
    const angle = direction ? directionAngle[direction] * Math.PI / 180 :
      ((index / Math.max(1, districts.length)) * Math.PI * 2) - Math.PI / 2;
    const radius = districts.length === 1 ? 150 : 145 + (idNum(district.id) % 25);
    const point = suggestedPoint([ctr[0] + Math.cos(angle) * radius, ctr[1] + Math.sin(angle) * radius * 0.72]);
    if (!point) return;
    stable.set(district.id, point);
    cityAuto[district.id] = { x: +(districtWorldX(point[0])).toFixed(8), y: +(districtWorldY(point[1])).toFixed(8) };
  });

  function districtWorldX(x: number) { return ((x - W / 2) / Z + cx) / 10; }
  function districtWorldY(y: number) { return (((y - H / 2) / Z + cy) * 100) / lay.H; }

  for (const place of kids) {
    if (place.type === "district" || place.type === "room") continue;
    const explicit = lay.byId.get(place.id);
    if (explicit) { stable.set(place.id, fit(toV(explicit.x, explicit.y), place.id)); continue; }
    const parentDistrict = lay.tree.ancestors(place.id).find((id) => lay.tree.byId.get(id)?.type === "district");
    const parentPoint = parentDistrict ? stable.get(parentDistrict) : undefined;
    const siblings = kids.filter((sibling) => sibling.parentId === (place.parentId ?? "")).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const index = siblings.findIndex((sibling) => sibling.id === place.id);
    const angle = ((index / Math.max(1, siblings.length)) * Math.PI * 2) + (idNum(place.id) % 360) * Math.PI / 180;
    const centre = parentPoint ?? ctr;
    const point = suggestedPoint([clampCity(centre[0] + Math.cos(angle) * 54), clampCity(centre[1] + Math.sin(angle) * 54)]);
    if (!point) continue;
    stable.set(place.id, point);
    cityAuto[place.id] = { x: +districtWorldX(point[0]).toFixed(8), y: +districtWorldY(point[1]).toFixed(8) };
  }

  function clampCity(value: number) { return Math.max(20, Math.min(W - 20, value)); }
  const inside = Uint8Array.from({ length: n }, (_, i) => (wallRegion.has(...pts[i]) && (!footprint || footprint.has(...toWd(...pts[i]))) ? 1 : 0));
  const water = Uint8Array.from(e, (v) => (v < 0 ? 1 : 0));

  // rivers and roads carried over from the world map
  const rivers = world.rivers.map((r) => ({ points: r.points.map((p) => toV(...p)), width: Math.min(24, r.width * Z * 1.3) }));
  const onRiver = new Uint8Array(n);
  for (const r of rivers) {
    const xs = r.points.map((p) => p[0]), ys = r.points.map((p) => p[1]);
    if (Math.max(...xs) < -50 || Math.min(...xs) > W + 50 || Math.max(...ys) < -50 || Math.min(...ys) > H + 50) continue;
    for (let i = 0; i < n; i++) {
      if (water[i]) continue;
      for (let k = 1; k < r.points.length; k++) if (segDist(pts[i][0], pts[i][1], ...r.points[k - 1], ...r.points[k]) < r.width / 2 + 5) { onRiver[i] = 1; break; }
    }
  }
  const roads = world.roads.map((r) => ({ points: r.points.map((p) => toV(...p)), fromId: r.fromId, toId: r.toId, junctionIndex: r.junctionIndex }));
  const gates: CityMap["gates"] = [];
  for (const r of world.roads) {
    if (r.fromId !== c.id && r.toId !== c.id) continue;
    const line = (r.fromId === c.id ? r.points : [...r.points].reverse()).map((p) => toV(...p));
    let g: Pt | null = null;
    for (let k = 1; k < line.length && !g; k++) for (let j = 0; j < wall.length && !g; j++) g = segX(line[k - 1], line[k], wall[j], wall[(j + 1) % wall.length]);
    if (g) gates.push({ x: f1(g[0]), y: f1(g[1]), angle: f1((Math.atan2(g[1] - ctr[1], g[0] - ctr[0]) * 180) / Math.PI), toId: r.fromId === c.id ? r.toId : r.fromId });
  }

  // landmarks claim ground of their own: a gate snaps to the wall, a harbour to the water
  type Plan = { id: string; kind: LandmarkType; x: number; y: number; r: number; angle: number; dock?: boolean; area: Pt[]; zone: ReturnType<typeof region> };
  const plans: Plan[] = [];
  const centre = wall.reduce((sum, p) => [sum[0] + p[0] / wall.length, sum[1] + p[1] / wall.length], [0, 0]);
  const outward = (p: Pt) => {
    let best = Infinity, tangent: Pt = [1, 0];
    for (let k = 0; k < wall.length; k++) {
      const a = wall[k], b = wall[(k + 1) % wall.length], d = segDist(p[0], p[1], ...a, ...b);
      if (d < best) { best = d; tangent = [b[0] - a[0], b[1] - a[1]]; }
    }
    const normal: Pt = [tangent[1], -tangent[0]], sign = normal[0] * (p[0] - centre[0]) + normal[1] * (p[1] - centre[1]) < 0 ? -1 : 1;
    return f1((Math.atan2(normal[1] * sign, normal[0] * sign) * 180) / Math.PI);
  };
  const plan = (id: string, kind: LandmarkType, at: Pt, angle: number, dock?: boolean, size = landmarkRadius(kind, sizes.get(id))) => {
    const area = landmarkFootprint({ kind, x: at[0], y: at[1], r: size, angle });
    plans.push({ id, kind, x: at[0], y: at[1], r: size, angle, ...(dock ? { dock } : {}), area, zone: region(area) });
  };
  if (isCastle) plan(c.id, "castle", ctr, 90);
  for (const k of kids) {
    const at = stable.get(k.id);
    if (!at || !isLandmarkType(k.type)) continue;
    const r = landmarkRadius(k.type, sizes.get(k.id));
    if (k.type === "gate") {
      const edge = nearestOnOutline(wall, at[0], at[1]).at, road = gates.find((g) => !g.landmark && Math.hypot(g.x - edge[0], g.y - edge[1]) < r * 1.5);
      if (road) { road.landmark = k.id; plan(k.id, "gate", [road.x, road.y], road.angle); continue; }
      const angle = outward(edge);
      gates.push({ x: f1(edge[0]), y: f1(edge[1]), angle, toId: k.id, landmark: k.id });
      plan(k.id, "gate", edge, angle);
    } else if (k.type === "harbour") {
      // the nearest shore: a sea or lake cell beside a dry one, or the bank of a river
      let best = Infinity, shore: Pt | undefined, toward = 0;
      for (let i = 0; i < n; i++) {
        if (water[i] || !nb[i].some((j) => water[j])) continue;
        const d = Math.hypot(pts[i][0] - at[0], pts[i][1] - at[1]);
        if (d >= best) continue;
        const wet = pts.filter((_, j) => water[j] && Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]) < 45);
        const wx = wet.reduce((sum, p) => sum + p[0] - pts[i][0], 0), wy = wet.reduce((sum, p) => sum + p[1] - pts[i][1], 0);
        best = d; shore = pts[i]; toward = (Math.atan2(wy, wx) * 180) / Math.PI;
        const close = nb[i].filter((j) => water[j]);
        shore = [pts[i][0] + (close.reduce((sum, j) => sum + pts[j][0], 0) / close.length - pts[i][0]) / 2, pts[i][1] + (close.reduce((sum, j) => sum + pts[j][1], 0) / close.length - pts[i][1]) / 2];
      }
      for (const river of rivers) for (let j = 1; j < river.points.length; j++) {
        const a = river.points[j - 1], b = river.points[j], dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / len)), q: Pt = [a[0] + t * dx, a[1] + t * dy], away = Math.hypot(at[0] - q[0], at[1] - q[1]);
        if (away - river.width / 2 >= best) continue;
        const bank = river.width / 2 + 2, ux = (at[0] - q[0]) / (away || 1), uy = (at[1] - q[1]) / (away || 1);
        best = away - river.width / 2; shore = [q[0] + ux * bank, q[1] + uy * bank]; toward = (Math.atan2(-uy, -ux) * 180) / Math.PI;
      }
      if (shore && best < 320) plan(k.id, "harbour", [shore[0] - Math.cos((toward * Math.PI) / 180) * 0.2 * r, shore[1] - Math.sin((toward * Math.PI) / 180) * 0.2 * r], f1(toward), false, r);
      else {
        const edge = nearestOnOutline(wall, at[0], at[1]).at, angle = outward(edge), small = r * 0.7;
        plan(k.id, "harbour", [edge[0] - Math.cos((angle * Math.PI) / 180) * 0.2 * small, edge[1] - Math.sin((angle * Math.PI) / 180) * 0.2 * small], angle, true, small);
      }
    } else plan(k.id, k.type, at, 90);
  }
  // two landmarks never share ground: a later one moves off an earlier one
  const round = plans.filter((p) => p.kind !== "gate" && p.kind !== "harbour");
  round.forEach((p, k) => {
    for (const q of round.slice(0, k)) {
      const gap = (p.r + q.r) * 0.9, d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d >= gap) continue;
      const a = d > 0.5 ? Math.atan2(p.y - q.y, p.x - q.x) : (idNum(p.id) % 360) * Math.PI / 180;
      p.x += Math.cos(a) * (gap - d); p.y += Math.sin(a) * (gap - d);
    }
    // nor covers the gate a road comes in at
    for (const g of gates) {
      if (g.landmark) continue;
      const gap = p.r * 1.05 + 8, d = Math.hypot(p.x - g.x, p.y - g.y);
      if (d >= gap) continue;
      const a = d > 0.5 ? Math.atan2(p.y - g.y, p.x - g.x) : Math.atan2(ctr[1] - g.y, ctr[0] - g.x);
      p.x = g.x + Math.cos(a) * gap; p.y = g.y + Math.sin(a) * gap;
    }
    p.area = landmarkFootprint(p); p.zone = region(p.area);
  });
  const landArea = plans.map((p) => grow(p.area, 1.06));
  const taken = new Uint8Array(n), solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) plans.forEach((p, k) => { if (overlaps(m.poly[i], landArea[k])) { taken[i] = 1; if (p.kind !== "gate") solid[i] = 1; } });
  // where a main street first reaches each landmark: a castle or temple faces it
  const entries = new Map<string, Pt>();
  /** A street ends where it meets the edge of a landmark, as it does at a market or a castle's bailey. */
  function stopAtLandmarks(line: Pt[]): Pt[] {
    // a street that starts inside one (a harbour at a gate) starts at its edge instead
    const within = (p: Pt) => plans.some((q) => q.kind !== "gate" && q.zone.has(...p));
    let from = 0;
    while (from < line.length && within(line[from])) from++;
    if (from > 0 && from < line.length) line = [[(line[from - 1][0] + line[from][0]) / 2, (line[from - 1][1] + line[from][1]) / 2], ...line.slice(from)];
    for (let k = 1; k < line.length; k++) for (const p of plans) {
      if (p.kind === "gate" || !p.zone.has(...line[k]) || p.zone.has(...line[k - 1])) continue;
      let hit: Pt = [(line[k - 1][0] + line[k][0]) / 2, (line[k - 1][1] + line[k][1]) / 2];
      for (let j = 0; j < p.area.length; j++) { const x = segX(line[k - 1], line[k], p.area[j], p.area[(j + 1) % p.area.length]); if (x) { hit = x; break; } }
      if (!entries.has(p.id)) entries.set(p.id, hit);
      return [...line.slice(0, k), hit];
    }
    return line;
  }

  // main streets: each gate to the market square over the city's own cells
  const plazaPoint = suggestedPoint(ctr), plaza = plazaPoint ? del.find(...plazaPoint) : -1, street = new Uint8Array(n), bridges: Spot[] = [];
  for (const g of gates) {
    if (plaza < 0) continue;
    const a = del.find(g.x + (ctr[0] - g.x) * 0.08, g.y + (ctr[1] - g.y) * 0.08);
    const D = new Float64Array(n).fill(Infinity), pv = new Int32Array(n).fill(-1), q = new Heap();
    D[a] = 0; q.push(0, a);
    while (q.size) {
      const u = q.pop();
      if (u === plaza) break;
      for (const v of nb[u]) {
        if (!inside[v] || water[v]) continue;
        const L = Math.hypot(pts[v][0] - pts[u][0], pts[v][1] - pts[u][1]);
        let k = 1 + 12 * Math.abs(e[v] - e[u]);
        if (onRiver[v] && !onRiver[u]) k += 6;
        if (street[v]) k *= 0.5;
        if (solid[v]) k *= 4;
        const nd = D[u] + L * k;
        if (nd < D[v]) { D[v] = nd; pv[v] = u; q.push(nd, v); }
      }
    }
    if (!isFinite(D[plaza])) continue;
    const path: number[] = [];
    for (let u = plaza; u !== -1; u = pv[u]) path.push(u);
    path.forEach((u, k) => {
      street[u] = 1;
      if (onRiver[u] && k && !onRiver[path[k - 1]]) {
        const p0 = pts[path[k - 1]], p1 = pts[path[Math.min(path.length - 1, k + 1)]];
        bridges.push({ x: f1(pts[u][0]), y: f1(pts[u][1]), angle: f1((Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI) });
      }
    });
    g.street = stopAtLandmarks([[g.x, g.y] as Pt, ...[...path].reverse().map((u) => pts[u])]).map(round1);
  }

  // districts claim the ground inside the walls nearest to them
  const dseeds = [{ x: ctr[0], y: ctr[1], p: undefined as (typeof kids[number] | undefined) },
    ...districts.flatMap((district) => { const point = stable.get(district.id); return point ? [{ x: point[0], y: point[1], p: district }] : []; })];
  const region_ = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (inside[i]) {
    let b = 0, bd = Infinity;
    dseeds.forEach((d, k) => {
      const dd = Math.hypot(pts[i][0] - d.x, pts[i][1] - d.y) * (1 + (fbm(pts[i][0] / 60 + k * 7, pts[i][1] / 60, S + 50) - 0.5) * 0.6);
      if (dd < bd) { bd = dd; b = k; }
    });
    region_[i] = b;
  }
  // a walled district claims the cells inside its own blobs, then closes a wall around its largest run of cells
  const innerWalls: CityMap["innerWalls"] = [];
  dseeds.forEach((d, k) => {
    if (!d.p?.walled) return;
    for (const blob of (lay.byId.get(d.p.id)?.blobs ?? []).filter((b) => b.r > 0)) {
      const [bx, by] = toV(blob.x, blob.y);
      for (let i = 0; i < n; i++) if (inside[i] && Math.hypot(pts[i][0] - bx, pts[i][1] - by) < blob.r * Z) region_[i] = k;
    }
  });
  dseeds.forEach((d, k) => {
    if (!d.p?.walled) return;
    const ok = (p: Pt) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p)));
    const streets = gates.flatMap((g) => g.street ? [g.street] : []);
    for (const { points, closed } of districtWall(m, cellsWhere(n, (i) => region_[i] === k), inside, ok, wall)) {
      const doors = wallGates(points, closed, streets);
      innerWalls.push({ id: d.p.id, points: points.map(round1), closed, gates: doors, towers: wallTowers(points, closed, doors) });
    }
  });
  const special = new Set(kids.filter((k) => k.type !== "district" && k.type !== "room").map((k) => {
    const point = stable.get(k.id);
    return point ? del.find(...point) : del.find(...toV(k.x ?? c.x, k.y ?? c.y));
  }));

  // open land outside the walls is farmed
  const fields: CityMap["fields"] = [];
  for (let i = 0; i < n; i++) {
    if (inside[i] || water[i] || onRiver[i] || taken[i] || fw[i] > 0.28 || e[i] > 0.55) continue;
    const d = Math.hypot(pts[i][0] - ctr[0], pts[i][1] - ctr[1]);
    if (d > 330 || hash2(i, 7, S) < 0.08) continue;
    fields.push({ points: shrink(m.poly[i], 2.5).pts.map(round1), pattern: Math.floor(hash2(i, 9, S) * 3) });
  }

  // piers along water near the walls
  const piers: Spot[] = [];
  for (let i = 0; i < n; i++) {
    if (water[i] || taken[i]) continue;
    const d = Math.hypot(pts[i][0] - ctr[0], pts[i][1] - ctr[1]);
    if (!inside[i] && d > 260) continue;
    const wn = nb[i].find((j) => water[j]);
    if (wn == null || hash2(i, 11, S) < 0.35) continue;
    const [x0, y0] = pts[i], [x1, y1] = pts[wn];
    piers.push({ x: f1(x0), y: f1(y0), angle: f1((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) });
  }

  // inside the walls: open ground, then blocks split into lots
  const blocks: Pt[][] = [], lots: [Pt, Pt][] = [], gardens: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    if (!inside[i] || water[i] || onRiver[i] || street[i] || taken[i] || special.has(i)) continue;
    if (Math.hypot(pts[i][0] - ctr[0], pts[i][1] - ctr[1]) < 34) continue;
    const edge = nb[i].some((j) => region_[j] !== region_[i] && region_[j] >= 0), outer = nb[i].some((j) => !inside[j]);
    if (m.poly[i].some((point) => !wallRegion.has(...point) || (footprint && !footprint.has(...toWd(...point))))) continue;
    const density = world.settlements[c.id]?.density ?? 10000;
    if (hash2(i, 70, S) > Math.min(0.98, 0.3 + Math.log(density / 250) / Math.log(200) * 0.68)) { gardens.push(shrink(m.poly[i], 4).pts.map(round1)); continue; }
    const sh = shrink(m.poly[i], edge ? 6 : 3);
    if (innerWalls.some((w) => wallCrosses(sh.pts, w.points, w.closed))) continue;
    if (outer && hash2(i, 13, S) < 0.35) { gardens.push(sh.pts.map(round1)); continue; }
    blocks.push(sh.pts.map(round1));
    const cnt = sh.pts.length;
    for (let k = 0; k < cnt; k++) {
      if (hash2(i, 30 + k, S) < 0.3) continue;
      const a = sh.pts[k], b = sh.pts[(k + 1) % cnt];
      lots.push([round1(sh.c), round1([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])]);
    }
  }

  // suburbs along roads outside the walls, trees and peaks beyond
  const gl: Glyph[] = [];
  const roadBox = roads.map((r) => ({ r: r.points, x0: Math.min(...r.points.map((p) => p[0])) - 16, x1: Math.max(...r.points.map((p) => p[0])) + 16, y0: Math.min(...r.points.map((p) => p[1])) - 16, y1: Math.max(...r.points.map((p) => p[1])) + 16 }));
  for (let i = 0; i < n; i++) {
    if (inside[i] || water[i] || onRiver[i] || taken[i]) continue;
    const [x, y] = pts[i], h = hash2(i, 3, S);
    if (e[i] > 0.68) { gl.push({ x, y, icon: "g-peak", scale: 1.7 }); continue; }
    if (fw[i] > 0.28) {
      for (let t = 0; t < 3; t++) { const a = hash2(i, 10 + t, S), b = hash2(i, 20 + t, S); gl.push({ x: x + (a - 0.5) * 16, y: y + (b - 0.5) * 14, icon: a < 0.55 ? "g-tree" : "g-tree2", scale: 1.2 + b * 0.4 }); }
      continue;
    }
    const d = Math.hypot(x - ctr[0], y - ctr[1]);
    if (d >= 300 || h >= 0.55) continue;
    const nearRoad = !footprint && roadBox.some((rb) => x >= rb.x0 && x <= rb.x1 && y >= rb.y0 && y <= rb.y1 && rb.r.some((p, k) => k && segDist(x, y, ...rb.r[k - 1], ...p) < 16));
    if (nearRoad) for (let t = 0; t < 3; t++) {
      const a = hash2(i, 40 + t, S), b = hash2(i, 50 + t, S), hx = x + (a - 0.5) * 14, hy = y + (b - 0.5) * 14;
      gl.push({ x: hx, y: hy, icon: "g-house", scale: 1.7, angle: Math.round(hash2(Math.round(hx), Math.round(hy), S) * 40 - 20) });
    }
  }
  gl.sort((a, b) => a.y - b.y);
  for (const g of gl) { g.x = f1(g.x); g.y = f1(g.y); g.scale = Math.round(g.scale * 100) / 100; }

  // landmarks, drawn from where they stand and the way they face
  const landmarks: Landmark[] = plans.map((p) => {
    let angle = p.angle;
    if (p.kind === "castle" || p.kind === "temple") {
      let toward = entries.get(p.id), best = 3 * p.r;
      if (!toward) for (const g of gates) for (const q of g.street ?? []) { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < best) { best = d; toward = q; } }
      toward ??= ctr;
      angle = Math.hypot(toward[0] - p.x, toward[1] - p.y) > 4 ? f1((Math.atan2(toward[1] - p.y, toward[0] - p.x) * 180) / Math.PI) : 90;
    }
    return buildLandmark({ id: p.id, kind: p.kind, x: p.x, y: p.y, r: p.r, angle, seed: S, ...(p.dock ? { dock: true } : {}) });
  });
  const stands = new Map(landmarks.map((l) => [l.id, l]));
  const markers: Marker[] = [stands.has(c.id) ? { id: c.id, x: ctr[0], y: ctr[1], icon: "", scale: 1, box: stands.get(c.id)!.r } : { id: c.id, x: ctr[0], y: ctr[1], icon: icons[c.type], scale: 2 }];
  const labels: Label[] = [];
  for (const d of dseeds.slice(1)) labels.push({ id: d.p!.id, text: d.p!.name, x: f1(d.x), y: f1(d.y), kind: "district" });
  for (const k of kids) if (k.type !== "district" && k.type !== "room" && stable.has(k.id)) {
    const point = stable.get(k.id) ?? (k.x !== undefined && k.y !== undefined ? toV(k.x, k.y) : ctr);
    const [x, y] = point, l = stands.get(k.id);
    if (l) {
      markers.push({ id: k.id, x: l.x, y: l.y, icon: "", scale: 1, box: l.r, ...(cityAuto[k.id] ? { auto: true } : {}) });
      labels.push({ id: k.id, text: k.name, x: l.x, y: f1(l.y + l.r + 14), kind: "inner", size: 15, at: [l.x, l.y] });
      continue;
    }
    markers.push({ id: k.id, x: f1(x), y: f1(y), icon: icons[k.type] ?? (k.type === "building" ? "g-building" : "g-district"), scale: 1.7, ...(cityAuto[k.id] ? { auto: true } : {}) });
    labels.push({ id: k.id, text: k.name, x: f1(x), y: f1(y + 28), kind: "inner", size: 15, at: [f1(x), f1(y)] });
  }
  for (const g of gates) {
    const dx = g.x - ctr[0], dy = g.y - ctr[1], L = Math.hypot(dx, dy) || 1, to = lay.byId.get(g.toId);
    if (to && g.landmark !== g.toId) labels.push({ id: g.toId, text: `to ${to.name}`, x: f1(g.x + (dx / L) * 44), y: f1(g.y + (dy / L) * 44), kind: "gate", size: 14 });
  }

  // what happened
  const gn = gates.length, other = kids.filter((k) => k.type !== "district");
  if (c.blobs.length > 1) rule(`${c.name} is shaped from ${c.blobs.length} blobs, so its ${walled ? "wall" : "outline"} and blocks cover all of them.`);
  if (!walled && !isCastle) rule(`${c.name} has no walls: a ${c.type} gets them once a district, inn or temple is placed inside it.`);
  rule(gn ? `${gn} road${gn > 1 ? "s reach" : " reaches"} ${c.name}, so ${walled ? `the wall has ${gn} gate${gn > 1 ? "s" : ""}, and ` : ""}a main street runs from ${gn > 1 ? "each" : "it"} to the market square.` : `No roads reach ${c.name} yet, so the wall has no gates. Add a settlement on the world map to connect it.`);
  const nd = dseeds.length - 1;
  rule(nd ? `${nd} district${nd > 1 ? "s" : ""} split the ground inside the walls; wider streets mark where they meet.` : `No districts yet. Add one here and ${c.name} splits along it.`);
  if (innerWalls.length) rule(`${innerWalls.map((w) => lay.tree.byId.get(w.id)!.name).join(", ")} ${innerWalls.length > 1 ? "have their own walls" : "has its own wall"} inside the city, with a gate where a main street crosses.`);
  if (bridges.length) rule(`A river runs through ${c.name}, and the main streets cross it on ${bridges.length} bridge${bridges.length > 1 ? "s" : ""}.`);
  if (piers.length) rule(`${c.name} meets the water, so piers line the waterfront.`);
  if (fields.length) rule("Open land outside the settlement is farmed.");
  const named = (id: string) => lay.tree.byId.get(id)?.name ?? id;
  for (const l of landmarks) {
    const name = named(l.id), plan = plans.find((p) => p.id === l.id);
    rule({
      castle: `${name} is a castle: a keep inside a curtain wall with ${l.walls[0]?.length ?? 0} corner towers, and a gatehouse that faces the nearest main street.`,
      temple: `${name} is drawn as a church with a bell tower, and an open square before its door.`,
      market: `${name} is a paved square with stalls round a fountain; main streets end at its edge.`,
      harbour: plan?.dock ? `No water lies near ${name}, so it is a small dock at the edge of the city.` : `${name} stands on the nearest water, with a quay, piers and warehouses.`,
      park: `${name} is a green with trees, a path${l.dots.some(({ kind }) => kind === "pond") ? " and a pond" : ""}.`,
      gate: `${name} is a gatehouse on the city wall; a main street runs from it to the market square.`,
    }[l.kind]);
  }
  if (stranded.length) rule(`${stranded.map(named).join(", ")} ${stranded.length > 1 ? "lie" : "lies"} out beyond the ground of ${c.name} on the world map, so ${stranded.length > 1 ? "they stand" : "it stands"} at its nearest edge; drag ${stranded.length > 1 ? "them" : "it"} to where you want ${stranded.length > 1 ? "them" : "it"}.`);
  if (other.length) rule(`${other.map((k) => k.name).join(", ")} ${other.length > 1 ? "stand where you placed them" : "stands where you placed it"}; move them here or on the world map.`);

  const idx = (f: (i: number) => boolean) => cellsPath(m, cellsWhere(n, f));
  return {
    width: W, height: H,
    center: { x: c.x / 10, y: (c.y * 100) / lay.H }, zoom: Z, ky: lay.H / H,
    areas: { hill: [0.45, 0.62].map((t) => idx((i) => !water[i] && e[i] > t)), water: idx((i) => !!water[i]) },
    fields,
    coast: coastLines(chain(coastSegs(m, water))),
    rivers: rivers.map((r) => ({ points: r.points.map(round1), width: f1(r.width) })),
    roads: roads.map((r) => ({ ...r, points: r.points.map(round1) })),
    piers,
    wall: wall.map(round1), holes: (footprint?.holes ?? []).map((hole) => hole.map((p) => toV(...p))), walled,
    towers: walled ? wall.filter((_, k) => k % Math.max(1, Math.floor(wall.length / 14)) === 0).map(round1) : [],
    gardens, blocks, lots, gates, landmarks, bridges, innerWalls, glyphs: gl, markers, labels: keepOnSheet(labels), autoPlaced: cityAuto, ranks: { ...ranksOf(input.places, "city"), [c.id]: 0 }, log,
  };
}
