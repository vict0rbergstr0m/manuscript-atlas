import { polygonArea, polygonContains } from "d3-polygon";
import { H, W, chain, coastLines, dist as span, f1, grow, nearestOnOutline, overlaps, region, round1, segDist, segX, shrink, type Pt } from "./geometry";
import { ranksOf } from "./detail";
import { districtSize, keepOnSheet } from "./labels";
import { poles } from "./polylabel";
import { Heap } from "./heap";
import { isInner } from "./layout";
import { cellsPath, cellsWhere, cheapest, coastSegs, component, edgeSegs, finder, makeMesh } from "./mesh";
import { fbm, hash2, idNum } from "./noise";
import { isLandmarkType, type LandmarkType } from "../schema/place-types";
import { cityPlan } from "../schema/settlement";
import { axisOf, offsetOutline, rayHit, reachFn, turn } from "./city-plan";
import { beside, bridgeSpots, dryRuns, makeRiver, makeShore, resample, runsWhere, sideAngle } from "./city-water";
import { buildLandmark, footprint as landmarkFootprint, landmarkRadius } from "./landmark";
import type { CityMap, Glyph, Label, Landmark, LogEntry, MapInput, Marker, Spot } from "./types";
import { breakWall, districtWall, largest, shapedWall, wallGates, wallTowers, type WallLine } from "./inner-wall";
import { colourDistricts, groundRings, inset, outlineRing } from "./district-area";
import { blendRadii, bendRadii, fromPolar, holdRadii, isPinned, polarOf, polarWhere, radiusAt, roundedHull, wallOwnerId, type Circle } from "./wall-shape";
import { icons, solveWorld } from "./world";
import { ROOF_TONES, type House } from "./buildings";
import { buildNet, routeMain, type Square } from "./streets";
import { clipAtSquares, edgeDist as polyEdgeDist, fitMarket, forecourtOf, marketShape, inside as polyInside } from "./squares";
import { buildLots } from "./lots";
import { cityShore } from "./city-shore";

export const ZOOM = 4;
const OPENABLE = ["city", "town", "port", "castle"];

type View = Pick<CityMap, "center" | "zoom" | "ky">;
/** World percent to city-view percent at the fitted zoom. A world that is taller or shorter than 700 px stretches y by `ky`. */
export const toCity = (v: View, x: number, y: number): [number, number] => [(x - v.center.x) * v.zoom + 50, (y - v.center.y) * v.zoom * v.ky + 50];
export const toWorld = (v: View, x: number, y: number): [number, number] => [(x - 50) / v.zoom + v.center.x, (y - 50) / (v.zoom * v.ky) + v.center.y];

/** Cities already built from a world, by ID and zoom: the view asks again with the zoom it was fitted to, and should get the same map. */
const built = new WeakMap<object, Map<string, CityMap | null>>();

/** A city, town or port fitted to its real footprint. An explicit zoom retains the view during edits. */
export function buildCity(input: MapInput, cityId: string, viewZoom?: number): CityMap | null {
  const solvedWorld = solveWorld(input);
  let cities = built.get(solvedWorld);
  if (!cities) built.set(solvedWorld, cities = new Map());
  const key = `${cityId}:${viewZoom ?? "fit"}`;
  if (cities.has(key)) return cities.get(key)!;
  const city = makeCity(input, cityId, viewZoom);
  cities.set(key, city);
  if (city) cities.set(`${cityId}:${city.zoom}`, city);
  return city;
}

function makeCity(input: MapInput, cityId: string, viewZoom?: number): CityMap | null {
  const { lay, mesh: wm, e: we, fw: wfw, world, outlines, footprints } = solveWorld(input);
  const c = lay.byId.get(cityId);
  if (!c || !OPENABLE.includes(c.type)) return null;
  const cx = c.x, cy = c.y;
  const isCastle = c.type === "castle", hull = outlines.get(c.id) ?? [], footprint = footprints.get(c.id);
  const reachX = Math.max(...hull.map(([x]) => Math.abs(x - c.x)), 0.000001);
  const reachY = Math.max(...hull.map(([, y]) => Math.abs(y - c.y)), 0.000001);
  const design = cityPlan(lay.tree.byId.get(c.id));
  const S = input.seed, Z = viewZoom ?? (hull.length ? Math.min(W * 0.33 / reachX, H * 0.33 / reachY) : ZOOM), log: LogEntry[] = world.log.filter(({ placeId }) => placeId === c.id);
  const rule = (text: string) => log.push({ level: "rule", text });
  const toV = (x: number, y: number): Pt => [(x - c.x) * Z + W / 2, (y - c.y) * Z + H / 2];
  const toWd = (x: number, y: number): Pt => [(x - W / 2) / Z + c.x, (y - H / 2) / Z + c.y];

  const m = makeMesh(idNum(c.id) * 101 + S, 46, 32), { pts, n, nb, del } = m, ctr: Pt = [W / 2, H / 2];
  // ground: world elevation and forest, smoothly sampled, plus fine noise
  const e = new Float32Array(n), fw = new Float32Array(n), nearWorld = finder(wm);
  for (let i = 0; i < n; i++) {
    const [wx, wy] = toWd(...pts[i]), k = nearWorld(wx, wy);
    let sw = 0, se = 0, sf = 0;
    for (const j of [k, ...wm.nb[k]]) {
      const d = Math.hypot(wm.pts[j][0] - wx, wm.pts[j][1] - wy), w = 1 / (d * d + 4);
      sw += w; se += w * we[j]; sf += w * wfw[j];
    }
    e[i] = se / sw + (fbm(pts[i][0] / 70, pts[i][1] / 70, S + 40) - 0.5) * 0.07;
    fw[i] = sf / sw;
  }
  // water the author chose: none leaves the world's water out, a coast or lake is cut in below
  const mode = design.water;
  if (mode === "none") for (let i = 0; i < n; i++) if (e[i] < 0) e[i] = 0.01;
  const kids = lay.tree.descendants(c.id)
    .map((id) => lay.tree.byId.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p && !p.hidden && (isInner(p.type) || p.type === "castle"));
  const walled = design.wall === "none" ? false : design.wall === "auto" ? lay.hulls.has(c.id) : hull.length > 0;
  // A castle has no ground of its own on the world map: the town round it is an oval about its keep.
  const rawWall = isCastle ? Array.from({ length: 40 }, (_, k): Pt => [W / 2 + Math.cos((k / 40) * Math.PI * 2) * 330, H / 2 + Math.sin((k / 40) * Math.PI * 2) * 235]) : hull.map((p) => toV(...p));
  // A coast or lake lies on the side asked for, or toward the world's nearest water, else south; the wall is drawn along its shore.
  function shoreBearing() {
    let wx = 0, wy = 0, wets = 0;
    for (let i = 0; i < n; i++) if (e[i] < 0 && Math.hypot(pts[i][0] - ctr[0], pts[i][1] - ctr[1]) < 520) { wx += pts[i][0] - ctr[0]; wy += pts[i][1] - ctr[1]; wets++; }
    return design.waterSide ? sideAngle[design.waterSide] : wets > 3 ? Math.atan2(wy, wx) : Math.PI / 2;
  }
  const bearing = mode === "coast" || mode === "lake" ? shoreBearing() : 0, shore = mode === "coast" || mode === "lake" ? makeShore(mode, ctr, bearing, Math.max(70, reachFn(rawWall, ctr)(bearing) * 0.7), S + idNum(c.id)) : null;
  const bank = design.wall === "double" ? 15 : 7;
  const wall = shore ? resample(rawWall, 9).map((p) => shore.dry(p, bank)) : rawWall, wallRegion = region(wall);
  const shownWater = Uint8Array.from(e, (v, i) => (v < 0 && !shore?.wet(pts[i], 28) ? 1 : 0));
  if (shore) for (let i = 0; i < n; i++) if (shore.wet(pts[i], 3)) e[i] = Math.min(e[i], -0.05);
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
  // a district inside another is placed after it, so it can start beside it
  const districtParent = (id: string) => lay.tree.ancestors(id).find((a) => lay.tree.byId.get(a)?.type === "district");
  const depthOfId = (id: string) => lay.tree.ancestors(id).filter((a) => lay.tree.byId.get(a)?.type === "district").length;
  [...districts].sort((a, b) => depthOfId(a.id) - depthOfId(b.id)).forEach((district) => {
    const placed = lay.byId.get(district.id), index = districts.indexOf(district);
    if (placed) { stable.set(district.id, fit(toV(placed.x, placed.y), district.id)); return; }
    const parent = districtParent(district.id), parentSeed = parent ? stable.get(parent) : undefined;
    if (parentSeed) {
      const siblings = districts.filter((sibling) => sibling.parentId === district.parentId), angle = ((siblings.indexOf(district) / siblings.length) * Math.PI * 2) + (idNum(district.id) % 360) * Math.PI / 180;
      const near = suggestedPoint([clampCity(parentSeed[0] + Math.cos(angle) * 40), clampCity(parentSeed[1] + Math.sin(angle) * 40)]);
      if (!near) return;
      stable.set(district.id, near);
      cityAuto[district.id] = { x: +(districtWorldX(near[0])).toFixed(8), y: +(districtWorldY(near[1])).toFixed(8) };
      return;
    }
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
  if (mode === "none") rivers.length = 0;
  let madeRiver = false;
  if (mode === "river") {
    // along a world river that passes near, else a channel of its own across the footprint, crossing the main road
    const near = rivers.filter((r) => r.points.some((p, k) => k && segDist(ctr[0], ctr[1], ...r.points[k - 1], ...p) < 150));
    for (const r of near) r.width = Math.max(r.width, 10);
    if (!near.length) {
      const road = world.roads.find((r) => r.fromId === c.id || r.toId === c.id), line = road ? (road.fromId === c.id ? road.points : [...road.points].reverse()).map((p) => toV(...p)) : [], q = line[Math.min(2, line.length - 1)];
      const seed = S + idNum(c.id), turn_ = q && Math.hypot(q[0] - ctr[0], q[1] - ctr[1]) > 1 ? Math.atan2(q[1] - ctr[1], q[0] - ctr[0]) + Math.PI / 2 + (hash2(seed, 3, 66) - 0.5) * 0.6 : hash2(seed, 4, 66) * Math.PI;
      rivers.push(makeRiver(ctr, turn_, (hash2(seed, 5, 66) < 0.5 ? -1 : 1) * (36 + hash2(seed, 6, 66) * 34), seed, [W, H]));
      madeRiver = true;
    }
  }
  const onRiver = new Uint8Array(n);
  for (const r of rivers) {
    const xs = r.points.map((p) => p[0]), ys = r.points.map((p) => p[1]);
    if (Math.max(...xs) < -50 || Math.min(...xs) > W + 50 || Math.max(...ys) < -50 || Math.min(...ys) > H + 50) continue;
    const reach_ = r.width / 2 + 5;
    // each stretch with the box it can be near (a cell far from a stretch is not measured against it)
    const stretches = r.points.slice(1).map((q, k) => ({ a: r.points[k], b: q, x0: Math.min(r.points[k][0], q[0]) - reach_, x1: Math.max(r.points[k][0], q[0]) + reach_, y0: Math.min(r.points[k][1], q[1]) - reach_, y1: Math.max(r.points[k][1], q[1]) + reach_ }));
    for (let i = 0; i < n; i++) {
      if (water[i]) continue;
      const [px, py] = pts[i];
      for (const st of stretches) if (px >= st.x0 && px <= st.x1 && py >= st.y0 && py <= st.y1 && segDist(px, py, ...st.a, ...st.b) < reach_) { onRiver[i] = 1; break; }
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

  if (shore) {
    // a road ends where it meets the water; a gate on the shore is a quay gate
    const cut = roads.flatMap((r) => dryRuns(r.points, (p) => shore.wet(p, 1)).map((points) => (points === r.points ? r : { ...r, points, junctionIndex: undefined })));
    roads.splice(0, roads.length, ...cut);
  }
  // The author's plan: more gates than the roads give, each with a short road outward, and a turn for a grid.
  const roadGn = gates.length, deg = (a: number) => (a * 180) / Math.PI, angleOf = (g: { x: number; y: number }) => Math.atan2(g.y - ctr[1], g.x - ctr[0]);
  const custom = design.streets === "grid" || design.streets === "radial", mixed = design.streets === "mixed";
  /** Whether a point lies within `gap` (at most 24) of a river's bank; the river's pieces are kept in a grid so a query looks at few of them. */
  let riverGrid: Map<number, [Pt, Pt, number][]> | null = null;
  const nearRiver = (p: Pt, gap: number) => {
    if (!riverGrid) {
      riverGrid = new Map();
      for (const { points, width } of rivers) for (let k = 1; k < points.length; k++) {
        const a = points[k - 1], b = points[k], reach = width / 2 + 26;
        // a stretch off the sheet is never asked about
        if (Math.max(a[0], b[0]) < -60 || Math.min(a[0], b[0]) > W + 60 || Math.max(a[1], b[1]) < -60 || Math.min(a[1], b[1]) > H + 60) continue;
        for (let ix = Math.floor((Math.min(a[0], b[0]) - reach) / 32); ix <= Math.floor((Math.max(a[0], b[0]) + reach) / 32); ix++) for (let iy = Math.floor((Math.min(a[1], b[1]) - reach) / 32); iy <= Math.floor((Math.max(a[1], b[1]) + reach) / 32); iy++) {
          const key = ix * 4096 + iy, list = riverGrid.get(key);
          if (list) list.push([a, b, width / 2]); else riverGrid.set(key, [[a, b, width / 2]]);
        }
      }
    }
    const list = riverGrid.get(Math.floor(p[0] / 32) * 4096 + Math.floor(p[1] / 32));
    if (list) for (const [a, b, half] of list) if (segDist(p[0], p[1], a[0], a[1], b[0], b[1]) < half + gap) return true;
    return false;
  };
  const inRiver = (p: Pt, gap = 3) => rivers.some(({ points, width }) => points.some((q, k) => k && segDist(p[0], p[1], ...points[k - 1], ...q) < width / 2 + gap));
  /** Water the author chose: the shore, and the river's channel. */
  const wetAt = (p: Pt) => mode !== "auto" && (!!shore?.wet(p, 2) || inRiver(p));
  const nearDry = finder(m), nearPath = finder(m);
  const dry = (p: Pt) => { const k = nearDry(p[0], p[1]); return !water[k] && !onRiver[k] && !wetAt(p); };
  const lengthOf = (line: Pt[]) => line.reduce((sum, p, k) => sum + (k ? Math.hypot(p[0] - line[k - 1][0], p[1] - line[k - 1][1]) : 0), 0);
  const longest = gates.reduce<{ g: typeof gates[number]; len: number } | null>((best, g) => {
    const len = Math.max(0, ...roads.filter((r) => (r.fromId === c.id ? r.toId : r.fromId) === g.toId && (r.fromId === c.id || r.toId === c.id)).map((r) => lengthOf(r.points)));
    return !best || len > best.len ? { g, len } : best;
  }, null);
  const spin = idNum(c.id) + S;
  /** The grid's turn: its main axis runs along the longest road in. */
  const theta = longest ? angleOf(longest.g) : ((spin % 30) - 15) * Math.PI / 180;
  const openGate = (a: number): typeof gates[number] | null => {
    for (const off of [0, 8, -8, 16, -16, 26, -26, 38, -38]) {
      const hit = rayHit(wall, ctr, a + (off * Math.PI) / 180)?.at;
      if (!hit || !dry(hit) || !dry([hit[0] + (ctr[0] - hit[0]) * 0.1, hit[1] + (ctr[1] - hit[1]) * 0.1])) continue;
      if (gates.some((g) => Math.hypot(g.x - hit[0], g.y - hit[1]) < 40)) continue;
      return { x: f1(hit[0]), y: f1(hit[1]), angle: f1(deg(Math.atan2(hit[1] - ctr[1], hit[0] - ctr[0]))), toId: "" };
    }
    return null;
  };
  const addGate = (a: number) => {
    const g = openGate(a);
    if (!g) return false;
    gates.push(g);
    const t = (g.angle * Math.PI) / 180, bend = (hash2(gates.length, 5, S) - 0.5) * 10;
    const stub: Pt[] = [[g.x, g.y], [g.x + Math.cos(t) * 22 - Math.sin(t) * bend, g.y + Math.sin(t) * 22 + Math.cos(t) * bend], [g.x + Math.cos(t) * 46, g.y + Math.sin(t) * 46]];
    if (stub.every((p) => p[0] > 10 && p[0] < W - 10 && p[1] > 10 && p[1] < H - 10 && dry(p))) roads.push({ points: stub.map(round1), fromId: c.id, toId: "", junctionIndex: undefined });
    return true;
  };
  if (design.streets === "grid") for (let k = 0; k < 4; k++) addGate(theta + (k * Math.PI) / 2);
  const wantGates = Math.max(gates.length, design.mainStreets ?? (design.streets === "radial" ? 4 : 0), walled ? design.gates : 0);
  while (gates.length < wantGates) {
    const angles = gates.map((g) => turn(angleOf(g))).sort((a, b) => a - b);
    let target = (spin % 360) * Math.PI / 180;
    if (angles.length) {
      let gap = -1;
      angles.forEach((a, k) => { const next = k + 1 < angles.length ? angles[k + 1] : angles[0] + Math.PI * 2; if (next - a > gap) { gap = next - a; target = a + gap / 2; } });
    }
    if (!addGate(target)) break;
  }
  const reach = custom || mixed ? reachFn(wall, ctr) : () => 0;

  const waterEdge = shore;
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
    // a temple inside the walls stands clear of them, church and churchyard both: it steps toward the middle until its ground is inside
    if (kind === "temple" && walled && wallRegion.has(at[0], at[1])) {
      const clear = (q: Pt) => wallRegion.has(q[0], q[1]) && polyEdgeDist(wall, q[0], q[1]) > 6;
      const fits = (q: Pt) => clear(q) && Array.from({ length: 12 }, (_, k) => k * Math.PI / 6).every((t) => clear([q[0] + Math.cos(t) * size * 1.1, q[1] + Math.sin(t) * size * 1.1]));
      for (let step = 0; step < 24 && !fits(at); step++) at = [at[0] + (centre[0] - at[0]) * 0.06, at[1] + (centre[1] - at[1]) * 0.06];
      at = round1(at);
    }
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
      if (waterEdge) {
        const edge = waterEdge.nearest(at), t = waterEdge.dry(edge.at, 3);
        best = edge.d; shore = t; toward = (edge.toward * 180) / Math.PI;
      }
      else for (let i = 0; i < n; i++) {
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

  // A grid is laid on lines turned to `theta`; its blocks sit between them.
  const PITCH = mixed ? 34 : 31, LINES = 13, cosT = Math.cos(theta), sinT = Math.sin(theta);
  const latLine = (k: number, salt: number) => (k === LINES ? 0 : (k - LINES) * PITCH + (hash2(k, salt, S) - 0.5) * 5);
  const U = Array.from({ length: LINES * 2 + 1 }, (_, k) => latLine(k, 801)), V = Array.from({ length: LINES * 2 + 1 }, (_, k) => latLine(k, 802));
  const fromLat = ([u, v]: Pt): Pt => [ctr[0] + u * cosT - v * sinT, ctr[1] + u * sinT + v * cosT];
  const toLat = (p: Pt): Pt => [(p[0] - ctr[0]) * cosT + (p[1] - ctr[1]) * sinT, -(p[0] - ctr[0]) * sinT + (p[1] - ctr[1]) * cosT];
  const nearest = (list: number[], x: number) => list.reduce((best, v, k) => Math.abs(v - x) < Math.abs(list[best] - x) ? k : best, 0);
  /** Stretches of main street that lie along grid lines: the blocks beside them stand back further. */
  const aligned: [Pt, Pt][] = [];
  const bridges: Spot[] = [];
  let harbourDock = false;
  /** A main street laid straight (radial) or along the grid, or null where it would cross open water. */
  function laidRoute(g: typeof gates[number], end: Pt): Pt[] | null {
    const from: Pt = [g.x, g.y];
    let path: Pt[], legs: [Pt, Pt][] = [];
    if (design.streets === "radial") path = [from, [from[0] + (end[0] - from[0]) / 3, from[1] + (end[1] - from[1]) / 3], [from[0] + (end[0] - from[0]) * 2 / 3, from[1] + (end[1] - from[1]) * 2 / 3], end];
    else {
      const [gu, gv] = toLat(from);
      let lat: Pt[];
      if (Math.abs(gu) >= Math.abs(gv)) { const y = V[nearest(V, gv)]; lat = [[gu, gv], [gu, y], [0, y], [0, 0]]; legs = [[[gu, y], [0, y]], [[0, y], [0, 0]]]; }
      else { const x = U[nearest(U, gu)]; lat = [[gu, gv], [x, gv], [x, 0], [0, 0]]; legs = [[[x, gv], [x, 0]], [[x, 0], [0, 0]]]; }
      path = lat.filter((p, k) => !k || Math.hypot(p[0] - lat[k - 1][0], p[1] - lat[k - 1][1]) > 1.5).map(fromLat);
      legs = legs.map(([a, b]) => [fromLat(a), fromLat(b)] as [Pt, Pt]);
    }
    const found: Spot[] = [];
    let wet = false;
    for (let k = 1; k < path.length && !wet; k++) {
      const a = path[k - 1], b = path[k], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
      let was = k === 1 ? 0 : 1;
      for (let t = 0; t <= steps; t++) {
        const cell = nearPath(a[0] + ((b[0] - a[0]) * t) / steps, a[1] + ((b[1] - a[1]) * t) / steps);
        if (water[cell]) { wet = true; break; }
        if (onRiver[cell] && !was) found.push({ x: f1(pts[cell][0]), y: f1(pts[cell][1]), angle: f1(deg(Math.atan2(b[1] - a[1], b[0] - a[0]))) });
        was = onRiver[cell];
      }
    }
    if (wet) return null;
    bridges.push(...found);
    aligned.push(...legs);
    return path;
  }

  // main streets: each gate to the market square, over the lie of the ground
  const plazaPoint = suggestedPoint(ctr);
  const marketPlan = plans.find((q) => q.kind === "market");
  let marketAt: Pt = marketPlan ? [marketPlan.x, marketPlan.y] : plazaPoint ?? ctr;
  // a square never lies on a castle's or temple's ground: it moves to the open ground beside it
  const heavy = (p: Pt) => plans.find((q) => q.kind !== "gate" && q.kind !== "market" && q.zone.has(...p));
  const blocker = marketPlan ? undefined : heavy(marketAt);
  if (blocker) {
    const turn0 = idNum(c.id) % 12;
    for (let k = 0; k < 12; k++) {
      const a = ((turn0 + k) * Math.PI) / 6, q: Pt = [blocker.x + Math.cos(a) * (blocker.r + 38), blocker.y + Math.sin(a) * (blocker.r + 38)];
      if (wallRegion.has(...q) && dry(q) && !heavy(q)) { marketAt = q; break; }
    }
  }
  const hardWet = (p: Pt) => water[nearDry(p[0], p[1])] === 1 || !!shore?.wet(p, 2);
  const softWet = (p: Pt) => onRiver[nearDry(p[0], p[1])] === 1 || nearRiver(p, 2);
  const marketGround = marketPlan ? marketPlan.area : undefined;
  const bridgeAlong = (line: Pt[]) => {
    let was = false;
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], steps = Math.max(1, Math.ceil(span(a, b) / 4));
      for (let t = 1; t <= steps; t++) {
        const p: Pt = [a[0] + ((b[0] - a[0]) * t) / steps, a[1] + ((b[1] - a[1]) * t) / steps], now = softWet(p);
        if (now && !was) bridges.push({ x: f1(p[0]), y: f1(p[1]), angle: f1(deg(Math.atan2(b[1] - a[1], b[0] - a[0]))) });
        was = now;
      }
    }
  };
  for (const g of gates) {
    if (!custom) continue;
    const route = laidRoute(g, ctr);
    if (route) g.street = stopAtLandmarks(route).map(round1);
  }
  const wallMean = wall.reduce((s, p) => s + span(p, ctr), 0) / wall.length;
  const pending: { x: number; y: number }[] = gates.filter((g) => !g.street);
  const gateCount = pending.length;
  // a town with fewer than three ways in still has main streets: spokes from the square to the edge of its ground, none of which is a gate
  if (gates.length < 3) {
    const turn0 = (idNum(c.id) % 360) * Math.PI / 180, taken_ = gates.map((g) => Math.atan2(g.y - marketAt[1], g.x - marketAt[0]));
    for (let k = 0; k < 12 && pending.length < (gates.length ? 3 : 4); k++) {
      const a = turn0 + (k * Math.PI * 2) / 5;
      if (taken_.some((t) => Math.abs(Math.atan2(Math.sin(t - a), Math.cos(t - a))) < 0.9)) continue;
      const hit = rayHit(wall, marketAt, a)?.at;
      if (!hit || !dry([hit[0] + (marketAt[0] - hit[0]) * 0.08, hit[1] + (marketAt[1] - hit[1]) * 0.08])) continue;
      pending.push({ x: f1(hit[0]), y: f1(hit[1]) }); taken_.push(a);
    }
  }
  const routed = routeMain({
    seed: S + idNum(c.id), ctr, ground: wall, inGround: (p) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p))),
    hard: hardWet, soft: softWet, elev: (p) => e[nearDry(p[0], p[1])],
    zones: plans.filter((q) => q.kind !== "gate" && q.kind !== "market").map((q) => ({ id: q.id, kind: q.kind, area: q.area, zone: q.zone })),
    market: marketAt, ...(marketGround ? { marketZone: marketGround } : {}), gates: pending, radius: wallMean,
  });
  const spokes: Pt[][] = [];
  pending.forEach((g, k) => {
    const route = routed.routes[k];
    if (!route) return;
    const line = stopAtLandmarks(route).map(round1);
    bridgeAlong(line);
    if (k < gateCount) (g as typeof gates[number]).street = line;
    else spokes.push(routed.own[k]!.map(round1));
  });
  // what each main street owns of its line (a trunk it shares with another is drawn once)
  const mainOwn: Pt[][] = [...gates.flatMap((g) => {
    if (!g.street) return [];
    const k = pending.indexOf(g);
    return [k >= 0 && routed.own[k] ? routed.own[k]!.map(round1) : g.street];
  }), ...spokes];

  // districts: the old split gives each the ground nearest to it; it now only caps an automatic size and tells which places a district reaches out to hold
  const dseeds = [{ x: ctr[0], y: ctr[1], p: undefined as (typeof kids[number] | undefined) },
    ...districts.flatMap((district) => { const point = stable.get(district.id); return point ? [{ x: point[0], y: point[1], p: district }] : []; })];
  const indexOf = new Map(dseeds.flatMap((d, k) => d.p ? [[d.p.id, k] as const] : []));
  const up = dseeds.map((d, k) => d.p ? [k, ...lay.tree.ancestors(d.p.id).flatMap((a) => indexOf.get(a) ?? [])] : [0]);
  const depthOf = up.map((chain_) => chain_.length - 1), base = (k: number) => up[k][1] ?? -1;
  // the split and the noise of a top-level district do not depend on the districts inside others, so these cannot change it
  const top = dseeds.flatMap((_, k) => depthOf[k] ? [] : [k]), salt = (k: number) => depthOf[k] ? k : top.indexOf(k);
  const plain = new Int16Array(n).fill(-1), region_ = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (inside[i]) {
    let b = 0, bd = Infinity;
    for (const k of top) {
      const d = dseeds[k], dd = Math.hypot(pts[i][0] - d.x, pts[i][1] - d.y) * (1 + (fbm(pts[i][0] / 60 + salt(k) * 7, pts[i][1] / 60, S + 50) - 0.5) * 0.6);
      if (dd < bd) { bd = dd; b = k; }
    }
    plain[i] = b;
  }
  // Districts are solved one level of nesting at a time, the outermost first. A district takes ground only inside its frame: the city for a top-level one, the ground its parent holds (once the parent's level is solved) for one inside another. So a parent is decided by itself, and what lies inside it never changes it.
  // Every district claims ground first: the places placed in it (their cells and a corridor to the seed), then its own reach and blobs. A cell two claim at the same rank goes to the nearer seed.
  const frames: Uint8Array[] = dseeds.map(() => inside), zones = new Map<number, ReturnType<typeof region>>();
  const rank = new Uint8Array(n).fill(9), keep: number[][] = dseeds.map(() => []), held: string[][] = dseeds.map(() => []);
  const seedAway = (i: number, k: number) => Math.hypot(pts[i][0] - dseeds[k].x, pts[i][1] - dseeds[k].y);
  const take = (i: number, k: number, by: number) => {
    if (!frames[k][i] || by > rank[i] || (by === rank[i] && region_[i] !== k && seedAway(i, k) >= seedAway(i, region_[i]))) return;
    rank[i] = by; region_[i] = k;
  };
  /** Ground a district can still grow into: what its parent (or the city) holds that nothing has claimed. */
  const free = (i: number, k: number) => region_[i] === base(k) && rank[i] === 9;
  const nearestDistrict = (id: string) => lay.tree.ancestors(id).map((a) => indexOf.get(a)).find((k) => k !== undefined);
  const mine: { id: string; at: Pt; r: number }[][] = dseeds.map(() => []);
  const mineOf = (k: number) => kids.flatMap((kid) => {
    if (kid.type === "room" || kid.type === "district" || !lay.byId.has(kid.id) || !stable.has(kid.id) || nearestDistrict(kid.id) !== k) return [];
    const plan = plans.find((q) => q.id === kid.id), at: Pt = plan ? [plan.x, plan.y] : stable.get(kid.id)!;
    return [{ id: kid.id, at, r: Math.max(14, plan?.r ?? 0) }];
  });
  /** What a district holds that lies inside its own outline: the ground its sub-districts must stay in. */
  const frameOf = (q: number) => {
    const f = new Uint8Array(n), zone = zones.get(q);
    if (zone) { for (let i = 0; i < n; i++) if (region_[i] === q && zone.has(...pts[i])) f[i] = 1; }
    else for (const run of largest(m, cellsWhere(n, (i) => region_[i] === q), keep[q])) for (const i of run) f[i] = 1;
    return f;
  };
  /** The nearest cell of a frame, on dry ground if it has any. */
  const nearestIn = (frame: Uint8Array, at: Pt): Pt | undefined => {
    for (const dryOnly of [true, false]) {
      let best = -1, off = Infinity;
      for (let i = 0; i < n; i++) if (frame[i] && (!dryOnly || e[i] >= 0)) { const away = Math.hypot(pts[i][0] - at[0], pts[i][1] - at[1]); if (away < off) { off = away; best = i; } }
      if (best >= 0) return pts[best];
    }
  };
  /** What stands outside the ground of the district that must hold it, by that district. */
  const pulledIn = new Map<string, string[]>();
  // The rest of each district grows from its seed to the area it is meant to have: a circle of its Size, or a share of the city (or of the district round it) held to what the old split gave it. Cells no district reaches stay common ground, region 0.
  const cellA = (i: number) => Math.abs(polygonArea(m.poly[i]));
  const sizePx = (k: number) => (lay.byId.get(dseeds[k].p!.id)?.blobs[0]?.r ?? 0) * Z;
  let insideArea = 0;
  const splitArea = new Float64Array(dseeds.length);
  for (let i = 0; i < n; i++) if (inside[i]) { insideArea += cellA(i); splitArea[plain[i]] += cellA(i); }
  const target = new Float64Array(dseeds.length).fill(-1);
  const targetOf = (k: number): number => {
    if (target[k] >= 0) return target[k];
    const size = sizePx(k), parent = up[k][1], level = up.filter((chain_, j) => j && chain_[1] === parent).length;
    return target[k] = size > 0 ? Math.PI * size * size : Math.min(0.55 * (parent === undefined ? insideArea : targetOf(parent)) / Math.max(1, level), parent === undefined ? splitArea[k] : Infinity);
  };
  const area = new Float64Array(dseeds.length), reached = new Uint8Array(n * dseeds.length), dist = new Float64Array(n * dseeds.length).fill(Infinity);
  const spotOf = (id: string): Pt => { const plan = plans.find((q) => q.id === id); return plan ? [plan.x, plan.y] : stable.get(id)!; };
  const pinnedKids = kids.filter((k) => isPinned(k) && lay.byId.has(k.id) && stable.has(k.id));
  const familyOf = (k: number) => new Set([k, ...dseeds.flatMap((o, j) => o.p && lay.tree.ancestors(o.p.id).includes(dseeds[k].p!.id) ? [j] : [])]);
  // places on the city's own wall: no tower stands within reach of one, and each without a footprint of its own is a bastion in the wall
  const cityPins = walled ? pinnedKids.filter((kid) => !wallOwnerId(lay.tree, kid.id)) : [];
  const shaped = new Map<number, Pt[]>(), shapeLog: string[] = [];
  const pinsOf = (k: number) => pinnedKids.filter((kid) => indexOf.get(wallOwnerId(lay.tree, kid.id) ?? "") === k);
  for (let depth = 0; depth <= Math.max(0, ...depthOf); depth++) {
    const ks = dseeds.flatMap((_, k) => k && depthOf[k] === depth ? [k] : []);
    if (!ks.length) continue;
    if (depth) {
      // the frame is what each parent holds now; ground it kept for a place of its own stays its own
      const made = new Map([...new Set(ks.map(base))].map((q) => [q, frameOf(q)] as const));
      for (const k of ks) frames[k] = made.get(base(k))!;
      for (let i = 0; i < n; i++) if (rank[i] >= 3 && ks.some((k) => frames[k][i])) rank[i] = 9;
      // a seed or place that stands outside the ground that must hold it moves to its nearest edge
      let moved = false;
      for (const k of ks) {
        const d = dseeds[k], parentId = dseeds[base(k)].p!.id;
        const pull = (id: string, at: Pt): Pt | undefined => {
          if (frames[k][del.find(...at)]) return;
          const to = nearestIn(frames[k], at);
          if (!to) return;
          if (cityAuto[id]) cityAuto[id] = { x: +districtWorldX(to[0]).toFixed(8), y: +districtWorldY(to[1]).toFixed(8) };
          else if (lay.byId.has(id)) pulledIn.set(parentId, [...pulledIn.get(parentId) ?? [], id]);
          stable.set(id, to);
          return to;
        };
        const seed = pull(d.p!.id, [d.x, d.y]);
        if (seed) { d.x = seed[0]; d.y = seed[1]; }
        for (const kid of kids) {
          if (kid.type === "district" || kid.type === "room" || !stable.has(kid.id) || nearestDistrict(kid.id) !== k) continue;
          const plan = plans.find((q) => q.id === kid.id), movable = plan && plan.kind !== "gate" && plan.kind !== "harbour";
          if (plan && !movable) continue;
          const to = pull(kid.id, plan ? [plan.x, plan.y] : stable.get(kid.id)!);
          if (!to || !plan) continue;
          plan.x = to[0]; plan.y = to[1]; plan.area = landmarkFootprint(plan); plan.zone = region(plan.area);
          landArea[plans.indexOf(plan)] = grow(plan.area, 1.06);
          moved = true;
        }
      }
      if (moved) {
        taken.fill(0); solid.fill(0);
        for (let i = 0; i < n; i++) plans.forEach((p, k) => { if (overlaps(m.poly[i], landArea[k])) { taken[i] = 1; if (p.kind !== "gate") solid[i] = 1; } });
      }
    }
    ks.forEach((k) => { mine[k] = mineOf(k); });
    // ranks, strongest first: the cell a place stands in, the corridor that joins it to its district's seed (round the places of others), the ground round the place, then the blobs
    ks.forEach((k) => mine[k].forEach((child) => {
      for (let i = 0; i < n; i++) if (Math.hypot(pts[i][0] - child.at[0], pts[i][1] - child.at[1]) < child.r) take(i, k, 2);
      take(del.find(...child.at), k, 0);
    }));
    const way = new Map(ks.flatMap((k) => {
      if (!mine[k].length) return [];
      const from = del.find(dseeds[k].x, dseeds[k].y), { D, pv } = cheapest(m, from, (i) => !!frames[k][i], (i) => (water[i] ? 8 : 1) * (rank[i] === 0 && region_[i] !== k ? 12 : 1));
      return [[k, { from, D, pv, cells: [] as number[] }] as const];
    }));
    ks.forEach((k) => {
      const w = way.get(k);
      if (!w) return;
      for (const child of mine[k]) {
        // the nearest cell of the ground the seed can reach, as the spot itself may stand between cells
        let cell = del.find(...child.at), off = Infinity;
        if (!Number.isFinite(w.D[cell])) for (let i = 0; i < n; i++) { const away = Math.hypot(pts[i][0] - child.at[0], pts[i][1] - child.at[1]); if (Number.isFinite(w.D[i]) && away < off) { off = away; cell = i; } }
        keep[k].push(cell);
        if (!depthOf[k] && plain[cell] !== k) held[k].push(child.id);
        take(cell, k, 0);
        for (let u = cell; u !== -1 && u !== w.from; u = w.pv[u]) w.cells.push(u);
      }
    });
    way.forEach((w, k) => w.cells.forEach((u) => take(u, k, 1)));
    ks.forEach((k) => {
      // a blob is a circle; the first is the district's size, which grows below instead
      (lay.byId.get(dseeds[k].p!.id)?.blobs ?? []).forEach((blob, index) => {
        if (blob.r <= 0 || !index) return;
        const [bx, by] = toV(blob.x, blob.y);
        for (let i = 0; i < n; i++) if (Math.hypot(pts[i][0] - bx, pts[i][1] - by) < blob.r * Z) take(i, k, 3);
      });
    });
    const level = new Set(ks);
    for (let i = 0; i < n; i++) if (level.has(region_[i])) area[region_[i]] += cellA(i);
    if (depth) for (const k of ks) { let room = 0; for (let i = 0; i < n; i++) if (frames[k][i]) room += cellA(i); target[k] = Math.min(targetOf(k), room); }
    const grown = new Heap();
    ks.forEach((k) => {
      const d = dseeds[k], at = del.find(d.x, d.y);
      let from = -1, off = Infinity;
      for (let i = 0; i < n; i++) if (frames[k][i] && (region_[i] === k || free(i, k))) { const away = seedAway(i, k) + (i === at ? -1e6 : 0); if (away < off) { off = away; from = i; } }
      if (from < 0) return;
      keep[k].push(from);
      dist[from * dseeds.length + k] = 0; grown.push(0, from * dseeds.length + k);
    });
    while (grown.size) {
      const code = grown.pop();
      if (reached[code]) continue;
      reached[code] = 1;
      const k = code % dseeds.length, u = (code - k) / dseeds.length;
      if (region_[u] !== k && !free(u, k)) continue;
      if (region_[u] !== k) {
        if (dist[code] > 0 && area[k] + cellA(u) / 2 > targetOf(k)) continue;
        region_[u] = k;
        area[k] += cellA(u);
      }
      for (const v of nb[u]) {
        if (!frames[k][v] || (region_[v] !== k && !free(v, k))) continue;
        const nd = dist[code] + Math.hypot(pts[v][0] - pts[u][0], pts[v][1] - pts[u][1]) * (water[v] ? 6 : 1) * (solid[v] ? 3 : 1) * (1 + (fbm(pts[v][0] / 60 + salt(k) * 7, pts[v][1] / 60, S + 50) - 0.5) * 0.6);
        if (nd < dist[v * dseeds.length + k]) { dist[v * dseeds.length + k] = nd; grown.push(nd, v * dseeds.length + k); }
      }
    }
    if (!depth) for (let i = 0; i < n; i++) if (inside[i] && region_[i] === -1) region_[i] = 0;
    // A district the author shaped, or one with a place on its wall, is given a smooth outline: its ground follows it, and its wall is drawn along it.
    for (const k of ks) {
      const d = dseeds[k], s = d.p!.wallShape ?? 0, pins = pinsOf(k);
      if (!(s > 0 || pins.length)) continue;
      const fam = familyOf(k), own = (i: number) => fam.has(region_[i]), centre: Pt = [d.x, d.y], pinned = new Set(pins.map((kid) => kid.id));
      let cellArea = 0;
      for (let i = 0; i < n; i++) if (own(i) && rank[i] >= 3) cellArea += Math.abs(polygonArea(m.poly[i]));
      const blobs = lay.byId.get(d.p!.id)?.blobs ?? [];
      // what the outline must hold: the district's own ground as a circle of the area it is meant to have, its blobs, and a circle round each place placed in it
      const held_: Circle[] = [...fam].flatMap((j) => mine[j].filter((child) => !pinned.has(child.id)).map((child): Circle => ({ x: child.at[0], y: child.at[1], r: child.r + 8 })));
      const circles: Circle[] = [{ x: d.x, y: d.y, r: Math.sqrt(Math.max(targetOf(k), cellArea) / Math.PI) || 20 }, ...held_,
        ...blobs.slice(1).filter((blob) => blob.r > 0).map((blob): Circle => { const [x, y] = toV(blob.x, blob.y); return { x, y, r: blob.r * Z }; })];
      // only the ground joined to the district counts, as in the wall traced along its cells: not the islands the noisy split leaves
      const ground = new Set(largest(m, cellsWhere(n, own), [...fam].flatMap((j) => keep[j])).flat());
      const smooth = blendRadii(polarWhere(centre, (p) => ground.has(del.find(p[0], p[1])), 460), polarOf(roundedHull(circles), centre), s);
      const hold = holdRadii(centre, held_), radii = pins.length ? bendRadii(smooth, centre, pins.map((kid) => spotOf(kid.id)), hold) : smooth.map((r, j) => Math.max(r, hold[j]));
      // a district inside another never reaches past the ground its parent holds
      const cap = depth ? polarWhere(centre, (p) => !!frames[k][del.find(p[0], p[1])], 460) : undefined;
      const outline = fromPolar(centre, cap ? radii.map((r, j) => Math.min(r, cap[j])) : radii), zone = region(outline);
      // the ground follows the outline: cells inside it join the district (unless a place of another needs them), and cells it leaves out go back to what held them
      for (let i = 0; i < n; i++) {
        if (!frames[k][i]) continue;
        if (zone.has(...pts[i])) { if (!fam.has(region_[i])) take(i, k, 3); }
        else if (region_[i] === k && rank[i] >= 3) { region_[i] = Math.max(0, base(k)); rank[i] = 9; }
      }
      shaped.set(k, outline); zones.set(k, zone);
      if (s > 0) shapeLog.push(`${d.p!.name}'s ground and wall are drawn ${s >= 100 ? "perfectly smooth" : `${s}% smooth`}.`);
      for (const kid of pins) {
        const at = spotOf(kid.id), off = Math.atan2(at[1] - centre[1], at[0] - centre[0]);
        shapeLog.push(`The wall of ${d.p!.name} bends ${Math.hypot(at[0] - centre[0], at[1] - centre[1]) > radiusAt(smooth, off) ? "out to take in" : "in to run through"} ${kid.name}.`);
      }
    }
  }
  // what each district is like, from itself, else the nearest district round it that says, else the city
  const kindOf = (id: string) => {
    let wealth: string | undefined, ruined: boolean | undefined;
    for (const at of [id, ...lay.tree.ancestors(id)]) { const q = lay.tree.byId.get(at); wealth ??= q?.quarter; ruined ??= q?.ruined; }
    wealth ??= design.quarter; ruined ??= design.ruined;
    return { wealth: (wealth === "rich" ? 2 : wealth === "poor" ? 0 : 1) as 0 | 1 | 2, ruined: !!ruined };
  };
  // a walled district closes a wall round its ground and the ground of the districts inside it
  const innerWalls: CityMap["innerWalls"] = [], wallRubble: [Pt, boolean][] = [];
  const along = (pts: Pt[], s_: number): Pt => { for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (s_ <= l || i === pts.length - 1) { const t = l ? Math.min(1, s_ / l) : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; } s_ -= l; } return pts[0]; };
  dseeds.forEach((d, k) => {
    if (!d.p?.walled) return;
    const ok = (p: Pt) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p)));
    const streets = gates.flatMap((g) => g.street ? [g.street] : []);
    const family = familyOf(k), pins = pinsOf(k), spots = pins.map((kid) => spotOf(kid.id));
    const lines: WallLine[] = shaped.has(k) ? shapedWall(shaped.get(k)!, ok, wall) : districtWall(m, cellsWhere(n, (i) => family.has(region_[i])), inside, ok, wall, [...family].flatMap((j) => keep[j]));
    // a landmark on the wall breaks it where its footprint stands
    const breaks = pins.flatMap((kid) => plans.filter((q) => q.id === kid.id && q.kind !== "gate").map((q) => q.area));
    // a ruined wall has fallen in one to three places: those stretches are dropped, and stones lie where the ends were
    const gaps: Pt[][] = [];
    if (kindOf(d.p.id).ruined) {
      const total = lines.reduce((sum, line) => sum + lengthOf(line.closed ? [...line.points, line.points[0]] : line.points), 0), count = 1 + Math.floor(hash2(idNum(d.p.id), 31, S) * 3);
      for (let g = 0; g < count && total > 40; g++) {
        let at = ((g + 0.25 + 0.5 * hash2(idNum(d.p.id), 32 + g, S)) / count) * total;
        for (const line of lines) {
          const pts = line.closed ? [...line.points, line.points[0]] : line.points, len = lengthOf(pts);
          if (at > len) { at -= len; continue; }
          const c = along(pts, at), half = 6 + 5 * hash2(idNum(d.p.id), 36 + g, S);
          gaps.push([[c[0] - half, c[1] - half], [c[0] + half, c[1] - half], [c[0] + half, c[1] + half], [c[0] - half, c[1] + half]]);
          for (let k = 0; k < 7; k++) wallRubble.push([round1([c[0] + (hash2(g * 9 + k, 41, S) - 0.5) * half * 2.6, c[1] + (hash2(g * 9 + k, 42, S) - 0.5) * half * 2.6]), k % 3 === 2]);
          break;
        }
      }
    }
    const cut = [...breaks, ...gaps];
    for (const { points, closed } of cut.length ? lines.flatMap((line) => breakWall(line, cut)) : lines) {
      const doors = wallGates(points, closed, streets), reachesWall = (p: Pt) => nearestOnOutline(points, p[0], p[1]).d < 8;
      // every other place on the wall stands in a bastion, a tower on the line at its spot
      const bastions = pins.filter((kid) => !plans.some((q) => q.id === kid.id) && reachesWall(spotOf(kid.id))).map((kid) => round1(spotOf(kid.id)));
      innerWalls.push({ id: d.p.id, points: points.map(round1), closed, gates: doors, towers: [...wallTowers(points, closed, [...doors, ...spots.map(([x, y]) => ({ x, y, angle: 0 }))]), ...bastions] });
    }
  });

  // open land outside the walls is farmed
  const fields: CityMap["fields"] = [];
  const doubled = walled && design.wall === "double", outerWall = doubled ? offsetOutline(wall, 12).map((p) => shore?.dry(p, 2) ?? p) : [];
  for (let i = 0; i < n && design.outskirts === "auto"; i++) {
    if (inside[i] || water[i] || onRiver[i] || taken[i] || fw[i] > 0.28 || e[i] > 0.55) continue;
    const d = Math.hypot(pts[i][0] - ctr[0], pts[i][1] - ctr[1]);
    if (d > 330 || hash2(i, 7, S) < 0.08) continue;
    if (doubled && nearestOnOutline(wall, pts[i][0], pts[i][1]).d < 17) continue;
    fields.push({ points: shrink(m.poly[i], 2.5).pts.map(round1), pattern: Math.floor(hash2(i, 9, S) * 3) });
  }

  // piers along water near the walls
  const piers: Spot[] = [];
  for (let i = 0; i < n && !shore; i++) {
    if (water[i] || taken[i]) continue;
    const d = Math.hypot(pts[i][0] - ctr[0], pts[i][1] - ctr[1]);
    if (!inside[i] && d > 260) continue;
    const wn = nb[i].find((j) => water[j]);
    if (wn == null || hash2(i, 11, S) < 0.35) continue;
    const [x0, y0] = pts[i], [x1, y1] = pts[wn];
    piers.push({ x: f1(x0), y: f1(y0), angle: f1((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) });
  }

  // inside the walls: the streets come first (side streets off the main ones, a lane inside the wall, a grid or rings where the author chose them), then the ground between them is cut into blocks and the blocks into plots
  const ringLines: Pt[][] = [];
  const fits = (p: Pt) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p))) && dry(p);
  // Mixed: the old core keeps its winding streets, as does any walled district; the rest is laid out on a grid.
  const core = (p: Pt, i: number) => dseeds.some((d, k) => d.p?.walled && region_[i] === k) || Math.hypot(p[0] - ctr[0], p[1] - ctr[1]) < reach(Math.atan2(p[1] - ctr[1], p[0] - ctr[0])) * 0.66;
  const settled = world.settlements[c.id]?.density ?? 10000;
  const built = Math.min(0.98, 0.3 + Math.log(settled / 250) / Math.log(200) * 0.68);
  if (design.streets === "radial") {
    // Rings run round, as far from the market as the ground allows; only the outermost band follows the real edge.
    const wide = reachFn(wall, ctr, 24), base = (t: number) => Math.min(reach(t) * 0.97, (wide(t) + 0.5 * reach(t)) * 0.7);
    const rad = (t: number, s: number) => (s <= 0.75 ? s * base(t) : 0.75 * base(t) + (s - 0.75) * 4 * (reach(t) - 0.75 * base(t)));
    const at = (t: number, s: number): Pt => { const r = rad(t, s); return [ctr[0] + Math.cos(t) * r, ctr[1] + Math.sin(t) * r]; };
    const rings = [0.4, 0.75], free = (p: Pt) => fits(p) && !plans.some((q) => q.kind !== "gate" && q.zone.has(...p));
    for (const s of rings) {
      let run: Pt[] = [];
      const flush = () => { if (run.length > 2) ringLines.push(run.map(round1)); run = []; };
      let skipped = 0;
      for (let t = 0; t <= 360; t += 3) {
        const p = at((t * Math.PI) / 180, s);
        if (free(p)) { run.push(p); skipped = 0; }
        // a ring carries on over a river, a bridge joining its two halves
        else if (run.length && skipped < 5 && mode !== "auto" && !shore?.wet(p, 2) && wallRegion.has(...p) && inRiver(p, 24)) skipped++;
        else { skipped = 0; flush(); }
      }
      flush();
    }
  }
  const maxR = Math.max(...wall.map((p) => span(p, ctr))) + 24;
  const gridLines: Pt[][] = design.streets === "grid" || mixed ? [...U.map((u) => [fromLat([u, -maxR]), fromLat([u, maxR])]), ...V.map((v) => [fromLat([-maxR, v]), fromLat([maxR, v])])] : [];
  const streetDry = (p: Pt) => !(water[nearDry(p[0], p[1])] || onRiver[nearDry(p[0], p[1])]) && !wetAt(p) && !nearRiver(p, 4);
  const gateSquares: Pt[][] = gates.flatMap((g) => {
    if (!g.street || g.street.length < 2) return [];
    let at: Pt = g.street[1];
    for (const q of g.street) if (span(q, [g.x, g.y]) >= 13) { at = q; break; }
    return [Array.from({ length: 8 }, (_, k): Pt => round1([at[0] + Math.cos((k / 8) * Math.PI * 2 + 0.4) * 8.5, at[1] + Math.sin((k / 8) * Math.PI * 2 + 0.4) * 8.5]))];
  });
  const zoneOf = (q: Plan, k: number) => ({ id: q.id, kind: q.kind, area: landArea[k], zone: region(landArea[k]) });
  const coasts = [...coastLines(chain(coastSegs(m, shownWater))), ...(shore ? [{ points: shore.line.map(round1), closed: shore.closed }] : [])];
  const inGround = (p: Pt) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p)));
  const waterLines: Pt[][] = [
    ...rivers.flatMap((r) => [1, -1].flatMap((side) => runsWhere(beside(r.points, side * (r.width / 2 + 1.5)), inGround))),
    ...coasts.flatMap((line) => runsWhere(line.closed ? [...line.points, line.points[0]] : line.points, inGround)),
  ];
  // landmarks, drawn from where they stand and the way they face
  const landmarks: Landmark[] = plans.map((p) => {
    let angle = p.angle;
    if (p.kind === "castle" || p.kind === "temple") {
      let toward = entries.get(p.id), best = 3 * p.r;
      if (!toward) for (const g of gates) for (const q of g.street ?? []) { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < best) { best = d; toward = q; } }
      toward ??= ctr;
      angle = Math.hypot(toward[0] - p.x, toward[1] - p.y) > 4 ? f1((Math.atan2(toward[1] - p.y, toward[0] - p.x) * 180) / Math.PI) : 90;
    }
    const built = buildLandmark({ id: p.id, kind: p.kind, x: p.x, y: p.y, r: p.r, angle, seed: S, ...(p.dock ? { dock: true } : {}) });
    // a temple beside the wall keeps its churchyard clear of it: what would stand on or beyond the wall is pulled back in, and graves and trees there are dropped
    if (p.kind === "temple" && walled) {
      const clear = (q: Pt) => wallRegion.has(q[0], q[1]) && polyEdgeDist(wall, q[0], q[1]) > 6;
      if (!clear([p.x, p.y]) || [0, 1, 2, 3, 4, 5, 6, 7].some((k) => !clear([p.x + Math.cos(k * Math.PI / 4) * p.r, p.y + Math.sin(k * Math.PI / 4) * p.r]))) {
        const pull = (q: Pt): Pt => { if (clear(q)) return q; for (let t = 0.05; t <= 1; t += 0.05) { const r_: Pt = [q[0] + (p.x - q[0]) * t, q[1] + (p.y - q[1]) * t]; if (clear(r_)) return round1(r_); } return [p.x, p.y]; };
        built.ground = built.ground.map((g) => g.map(pull));
        if (built.lawn) built.lawn = built.lawn.map((g) => g.map(pull));
        built.lines = built.lines.map((l) => ({ ...l, points: l.points.map(pull) }));
        if (built.graves) built.graves = built.graves.filter(clear);
        built.trees = built.trees.filter((t) => clear([t.x, t.y]));
      }
    }
    return built;
  });
  const bigTown = (world.settlements[c.id]?.population ?? 0) > 8000;
  // the squares before a temple and a castle, and where the main streets stop at each square's edge
  const forecourts = landmarks.flatMap((l) => {
    if (l.kind !== "temple" && l.kind !== "castle") return [];
    const points = l.kind === "temple" ? forecourtOf(l, 0.9, 1.5, 0.45, 0.62) : forecourtOf(l, 0.98, 1.3, 0.3, 0.42);
    return [{ points, of: l.id, from: round1([(points[1][0] + points[2][0]) / 2, (points[1][1] + points[2][1]) / 2]) as Pt }];
  });
  const plazaPoly = routed.plaza ?? (custom && !marketGround ? marketShape(S + idNum(c.id), ctr, wallMean, gates.map((g) => Math.atan2(g.y - ctr[1], g.x - ctr[0]))) : null);
  const stops = [...(plazaPoly ? [plazaPoly] : []), ...forecourts.map((f) => f.points)];
  const mains = mainOwn.map((line) => (line.length > 1 ? clipAtSquares(line, stops) : line));
  const net = buildNet({
    seed: S + idNum(c.id), ctr, ground: wall, walled, wallWidth: design.wall === "palisade" ? 4 : 8,
    inGround: (p) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p))), wet: (p) => !streetDry(p),
    inner: innerWalls.map((w) => ({ points: w.points, closed: w.closed })), water: waterLines,
    zones: plans.flatMap((q, k) => q.kind === "gate" ? [] : [zoneOf(q, k)]), gateZones: plans.flatMap((q, k) => q.kind === "gate" ? [zoneOf(q, k)] : []),
    mains, plaza: plazaPoly, forecourts, ...(marketGround ? { marketZone: marketGround } : {}), gateSquares,
    pattern: design.streets, lines: design.streets === "radial" ? ringLines : gridLines, core: (p) => core(p, del.find(p[0], p[1])),
    density: built,
    // poor quarters are cut by lanes into smaller blocks
    split: (p) => { const k = region_[del.find(p[0], p[1])], id = k >= 0 ? dseeds[k]?.p?.id : undefined, wealth = id ? kindOf(id).wealth : design.quarter === "poor" ? 0 : design.quarter === "rich" ? 2 : 1; return wealth === 0 ? 0.7 : 1; },
  });
  const blocks: Pt[][] = net.faces.map((f) => f.poly);

  // The author's water: bridges where streets cross rivers, quays along the banks and the shore, and a small harbour where none was placed.
  const quays: Pt[][] = [];
  const onSheet = (p: Pt) => p[0] > 3 && p[0] < W - 3 && p[1] > 3 && p[1] < H - 3;
  const clear = (p: Pt) => wallRegion.has(...p) && !plans.some((q) => q.kind !== "gate" && q.zone.has(...p));
  if (mode !== "auto" && mode !== "none") {
    if (rivers.length) {
      const lattice = custom && design.streets === "grid" || mixed ? [...U.map((u) => [fromLat([u, -700]), fromLat([u, 700])]), ...V.map((v) => [fromLat([-700, v]), fromLat([700, v])])] : [];
      bridges.splice(0, bridges.length, ...bridgeSpots(rivers, [
        ...gates.flatMap((g) => g.street ? [{ line: g.street, merge: 24, keep: onSheet }] : []),
        ...ringLines.map((line) => ({ line, merge: 24, keep: onSheet })),
        ...roads.map((r) => ({ line: r.points, merge: 24, keep: (p: Pt) => onSheet(p) && !wallRegion.has(...p) })),
        ...lattice.map((line) => ({ line, merge: 56, keep: (p: Pt) => clear(p) && (!mixed || !core(p, del.find(p[0], p[1]))) })),
      ]));
    }
    if (mode === "river") for (const r of rivers) for (const side of [1, -1]) for (const run of runsWhere(beside(r.points, side * (r.width / 2 + 1.5)), clear)) quays.push(run.map(round1));
    if (shore) {
      for (const run of runsWhere(shore.line, (p) => wallRegion.has(...shore.dry(p, bank + 3)))) {
        quays.push(run.map((p) => round1(shore.dry(p, 3))));
        // piers stand out from the quay at uneven spacing
        run.forEach((p, k) => {
          if (k % 4 !== 2 || hash2(Math.round(p[0]), Math.round(p[1]), S + 9) < 0.4) return;
          const q = shore.dry(p, 1);
          piers.push({ x: f1(q[0]), y: f1(q[1]), angle: f1((shore.nearest(p).toward * 180) / Math.PI), scale: Math.round((0.8 + hash2(k, Math.round(p[0]), S + 10) * 0.5) * 100) / 100 });
        });
      }
      if (!plans.some((p) => p.kind === "harbour")) {
        // a small quay with a pier or two where the shore comes nearest the market square
        const k = shore.line.indexOf(shore.nearest(ctr).at), len = shore.line.length, at = (o: number) => shore.line[Math.max(0, Math.min(len - 1, shore.closed ? (k + o + len) % len : k + o))];
        quays.push([-3, -2, -1, 0, 1, 2, 3].map((o) => round1(shore.dry(at(o), 9))));
        for (const o of [-2, 2]) piers.push({ x: f1(shore.dry(at(o), 1)[0]), y: f1(shore.dry(at(o), 1)[1]), angle: f1((shore.nearest(at(o)).toward * 180) / Math.PI), scale: 1.3 });
        harbourDock = true;
      }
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
    const nearRoad = design.outskirts === "auto" && !footprint && roadBox.some((rb) => x >= rb.x0 && x <= rb.x1 && y >= rb.y0 && y <= rb.y1 && rb.r.some((p, k) => k && segDist(x, y, ...rb.r[k - 1], ...p) < 16));
    if (nearRoad) for (let t = 0; t < 3; t++) {
      const a = hash2(i, 40 + t, S), b = hash2(i, 50 + t, S), hx = x + (a - 0.5) * 14, hy = y + (b - 0.5) * 14;
      gl.push({ x: hx, y: hy, icon: "g-house", scale: 1.7, angle: Math.round(hash2(Math.round(hx), Math.round(hy), S) * 40 - 20) });
    }
  }
  // The author asked for more or fewer outskirts: strips of field that lie along the roads, and houses strung out along them.
  const spill = design.outskirts === "some" || design.outskirts === "many", many = design.outskirts === "many";
  if (spill) {
    const mine = roads.filter((r) => r.fromId === c.id || r.toId === c.id).map((r) => r.points);
    const wallGap = (x: number, y: number) => nearestOnOutline(wall, x, y).d, gap = doubled ? 17 : 6;
    const roadNear = (x: number, y: number) => { let best = Infinity, dir = NaN; for (const l of mine) for (let k = 1; k < l.length; k++) { const d = segDist(x, y, ...l[k - 1], ...l[k]); if (d < best) { best = d; dir = axisOf(l[k - 1], l[k]); } } return { d: best, dir }; };
    const free = (i: number) => !(inside[i] || water[i] || onRiver[i] || taken[i]);
    const sheet = (p: Pt) => p[0] > 8 && p[0] < W - 8 && p[1] > 8 && p[1] < H - 8;
    const ok = (p: Pt) => sheet(p) && !wallRegion.has(...p) && dry(p) && !plans.some((q) => q.zone.has(...p));
    // fields keep clear of the houses nearest the wall
    const rim = many ? 78 : 54, farthest = many ? 400 : 320, kept: { x: number; y: number; cs: number; sn: number }[] = [];
    for (let i = 0; i < n; i++) {
      if (!free(i) || fw[i] > 0.28 || e[i] > 0.55) continue;
      const [x, y] = pts[i], d = Math.hypot(x - ctr[0], y - ctr[1]);
      if (d > farthest || wallGap(x, y) < rim || hash2(i, 7, S) < (many ? 0.1 : 0.45)) continue;
      const road = roadNear(x, y), tangent = nearestOnOutline(wall, x, y).at, wallDir = ((Math.atan2(x - tangent[0], -(y - tangent[1])) * 180) / Math.PI + 180) % 180;
      const dir = ((road.d < 120 ? road.dir : wallDir) + (hash2(i, 8, S) - 0.5) * 12 + 180) % 180, t = (dir * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t), L = 15, Wd = 7;
      const cx_ = x + (hash2(i, 12, S) - 0.5) * 8, cy_ = y + (hash2(i, 14, S) - 0.5) * 8;
      const strip = ([[-L, -Wd], [L, -Wd], [L, Wd], [-L, Wd]] as Pt[]).map(([a, b]): Pt => [cx_ + a * cs - b * sn, cy_ + a * sn + b * cs]);
      const crowded = kept.some((q) => { const dx = q.x - cx_, dy = q.y - cy_; return (Math.abs(dx * cs + dy * sn) < L * 1.8 && Math.abs(-dx * sn + dy * cs) < Wd * 1.9) || (Math.abs(dx * q.cs + dy * q.sn) < L * 1.8 && Math.abs(-dx * q.sn + dy * q.cs) < Wd * 1.9); });
      if (!strip.every(ok) || crowded) continue;
      kept.push({ x: cx_, y: cy_, cs, sn });
      fields.push({ points: strip.map(round1), pattern: [20, 130, 80].reduce((best, turn_, k, all) => Math.min(Math.abs(dir - turn_), 180 - Math.abs(dir - turn_)) < Math.min(Math.abs(dir - all[best]), 180 - Math.abs(dir - all[best])) ? k : best, 0) });
    }
    const houseAt = (x: number, y: number, k: number) => gl.push({ x, y, icon: "g-house", scale: 1.7, angle: Math.round(hash2(Math.round(x), Math.round(y), S + k) * 40 - 20) });
    // ribbons of houses along every road out of a gate
    const reachOut = many ? 215 : 95, step = many ? 13 : 21;
    mine.forEach((l, index) => {
      let carried = 0, flip = index;
      for (let k = 1; k < l.length; k++) {
        const a = l[k - 1], b = l[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
        for (let at = step - carried; at <= len; at += step) {
          const x = a[0] + ((b[0] - a[0]) * at) / len, y = a[1] + ((b[1] - a[1]) * at) / len, away = wallGap(x, y);
          flip++;
          if (wallRegion.has(x, y) || away < gap || away > reachOut) continue;
          const side = flip % 2 ? 1 : -1, off = 11 + hash2(index * 97 + k, Math.round(at), S) * 4, p: Pt = [x + nx * off * side, y + ny * off * side];
          if (ok(p) && wallGap(...p) >= gap) houseAt(p[0], p[1], 1);
          if (many && hash2(Math.round(x), Math.round(y), S + 5) < 0.55) { const q: Pt = [x - nx * off * side * 1.9, y - ny * off * side * 1.9]; if (ok(q) && wallGap(...q) >= gap) houseAt(q[0], q[1], 2); }
        }
        carried = (carried + len) % step;
      }
    });
    // and scattered round the wall, thicker where a road comes in
    for (let i = 0; i < n; i++) {
      if (!free(i) || fw[i] > 0.28 || e[i] > 0.68) continue;
      const [x, y] = pts[i], away = wallGap(x, y), near = roadNear(x, y).d;
      if (away < gap + 4 || away > (many ? 95 : 62)) continue;
      if (hash2(i, 3, S) >= (near < 40 ? (many ? 0.7 : 0.4) : many ? 0.4 : 0)) continue;
      for (let t = 0; t < (many ? 3 : 2); t++) {
        const p: Pt = [x + (hash2(i, 40 + t, S) - 0.5) * 14, y + (hash2(i, 50 + t, S) - 0.5) * 14];
        if (ok(p) && wallGap(...p) >= gap) houseAt(p[0], p[1], 3 + t);
      }
    }
  }
  gl.sort((a, b) => a.y - b.y);
  for (const g of gl) { g.x = f1(g.x); g.y = f1(g.y); g.scale = Math.round(g.scale * 100) / 100; }

  const stands = new Map(landmarks.map((l) => [l.id, l]));
  const markers: Marker[] = [stands.has(c.id) ? { id: c.id, x: ctr[0], y: ctr[1], icon: "", scale: 1, box: stands.get(c.id)!.r } : { id: c.id, x: ctr[0], y: ctr[1], icon: icons[c.type], scale: 2 }];
  const labels: Label[] = [];
  // A district's name goes where its ground is widest, sized to fit it; with no ground of its own it stays at its seed. Only the main area counts: the ground joined to the seed, not the cells held for places in it or the corridors to them, which can run far off.
  dseeds.forEach((d, k) => {
    if (!k) return;
    const own = (i: number) => region_[i] === k, at0 = del.find(d.x, d.y);
    let start: number | undefined = own(at0) ? at0 : undefined, off = Infinity;
    if (start === undefined) for (let i = 0; i < n; i++) if (own(i) && rank[i] >= 3) { const away = seedAway(i, k); if (away < off) { off = away; start = i; } }
    let run = start === undefined ? undefined : component(m, start, (i) => own(i) && rank[i] >= 3);
    if (start !== undefined && run!.size < 3) run = component(m, start, own);
    const rings = run ? chain(edgeSegs(m, (p, q) => run!.has(p) !== run!.has(q)).map(({ seg }) => seg)).map((line) => line.pts) : [];
    const spots = rings.length ? poles(rings, 4) : [];
    const best = spots[0]?.room ? spots[0] : undefined, size = districtSize(d.p!.name, best?.room);
    const at = (p: { x: number; y: number }): Pt => [f1(p.x), f1(p.y + size * 0.3)];
    const [x, y] = best ? at(best) : [f1(d.x), f1(d.y)], alt = spots.slice(1).map(at);
    labels.push({ id: d.p!.id, text: d.p!.name, x, y, kind: "district", size, room: f1(best?.room ?? 0), ...(alt.length ? { alt } : {}) });
  });
  for (const k of kids) if (k.type !== "district" && k.type !== "room" && stable.has(k.id)) {
    const point = stable.get(k.id) ?? (k.x !== undefined && k.y !== undefined ? toV(k.x, k.y) : ctr);
    const [x, y] = point, l = stands.get(k.id);
    if (l) {
      // No icon: the name is centred on the footprint, with spots round it to try, and never leaves it.
      const low = (dx: number, dy: number): Pt => [f1(l.x + dx), f1(l.y + dy)], s = l.r * 0.3;
      markers.push({ id: k.id, x: l.x, y: l.y, icon: "", scale: 1, box: l.r, ...(cityAuto[k.id] ? { auto: true } : {}) });
      labels.push({ id: k.id, text: k.name, x: low(0, 0)[0], y: low(0, 0)[1], kind: "inner", size: 15, mid: true, room: f1(l.r), alt: [low(0, -s), low(0, s), low(-s, 0), low(s, 0)] });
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
  const gn = roadGn, other = kids.filter((k) => k.type !== "district");
  if (c.blobs.length > 1) rule(`${c.name} is shaped from ${c.blobs.length} blobs, so its ${walled ? "wall" : "outline"} and blocks cover all of them.`);
  if (!walled && !isCastle && design.wall !== "none") rule(`${c.name} has no walls: a ${c.type} gets them once a district, inn or temple is placed inside it.`);
  rule(gn ? `${gn} road${gn > 1 ? "s reach" : " reaches"} ${c.name}, so ${walled ? `the wall has ${gn} gate${gn > 1 ? "s" : ""}, and ` : ""}a main street runs from ${gn > 1 ? "each" : "it"} to the market square.` : `No roads reach ${c.name} yet, so the wall has no gates. Add a settlement on the world map to connect it.`);
  const extra = gates.length - roadGn;
  if (extra > 0) rule(`${extra} more main street${extra > 1 ? "s" : ""} ${extra > 1 ? "were" : "was"} cut through where no road comes, each with a short road outward${walled ? ` and a gate in the wall, to reach ${gates.length} in all` : ""}.`);
  else if (design.mainStreets !== undefined || (walled && design.gates)) rule(`${c.name} has ${gates.length} main street${gates.length > 1 ? "s" : ""}: the roads in ${gates.length >= (design.mainStreets ?? 0) && gates.length >= (walled ? design.gates : 0) ? "already give as many as were asked for" : "leave no open ground for more"}.`);
  if (design.streets === "grid") rule(`${c.name} is laid out on a grid, turned ${Math.round(((deg(theta) % 90) + 90) % 90)}° so its main avenue runs along ${longest ? "the longest road in" : "an axis of its own"}; the avenues cross at the market square.`);
  if (design.streets === "radial") rule(`${c.name} is laid out round its market square: ${gates.length} main streets run out like spokes, joined by ${ringLines.length ? "ring streets" : "no ring streets (water or ground in the way)"}, and blocks lie between them.`);
  if (mixed) rule(`${c.name} keeps winding streets in its old core and walled districts, and is laid out on a grid beyond them.`);
  if (design.wall === "none") rule(`${c.name} has no wall: gates and towers are left out, and houses thin out toward the edge.`);
  else if (design.wall === "palisade") rule(`${c.name} is ringed by a timber palisade.`);
  else if (design.wall === "double") rule(`${c.name} has two walls: the city wall, and a lower outer wall 12 px beyond it with gates in line.`);
  else if (design.wall === "stone") rule(`${c.name} is ringed by a stone wall with towers.`);
  if (design.outskirts === "none") rule(`${c.name} has no outskirts: no fields and no houses outside the wall.`);
  else if (spill) rule(`${c.name} spills out beyond its wall: ${many ? "ribbons of houses reach far along the roads, with fields in strips between them" : "a few houses string out along the roads, with fields in strips beyond"}.`);
  const nd = dseeds.length - 1;
  let covered = 0;
  for (let i = 0; i < n; i++) if (inside[i] && region_[i] > 0) covered += cellA(i);
  rule(nd ? `${nd} district${nd > 1 ? "s" : ""} stand${nd > 1 ? "" : "s"} inside the walls; wider streets mark where they meet. Districts cover ${Math.round(100 * covered / Math.max(1, insideArea))}% of ${c.name}; the rest is common ground.` : `No districts yet. Add one here and ${c.name} splits along it.`);
  dseeds.forEach((d, k) => {
    const far = d.p && sizePx(k) > 0 ? mine[k].filter((child) => Math.hypot(child.at[0] - d.x, child.at[1] - d.y) > sizePx(k)) : [];
    if (far.length) rule(`${d.p!.name} is larger than its size to hold ${far.length > 2 ? `${lay.tree.byId.get(far[0].id)!.name} and ${far.length - 1} more` : far.map((child) => lay.tree.byId.get(child.id)!.name).join(" and ")}.`);
  });
  dseeds.forEach((d, k) => {
    if (d.p && held[k].length) rule(`${d.p.name} reaches out to hold ${held[k].length > 2 ? `${lay.tree.byId.get(held[k][0])!.name} and ${held[k].length - 1} more` : held[k].map((id) => lay.tree.byId.get(id)!.name).join(" and ")}, so its ground${d.p.walled ? " and wall wrap" : " wraps"} ${held[k].length > 1 ? "them" : "it"}.`);
  });
  for (const text of shapeLog) rule(text);
  if (innerWalls.length) rule(`${[...new Set(innerWalls.map((w) => lay.tree.byId.get(w.id)!.name))].join(", ")} ${new Set(innerWalls.map((w) => w.id)).size > 1 ? "have their own walls" : "has its own wall"} inside the city, with a gate where a main street crosses.`);
  if (mode === "river") rule(madeRiver ? `A river was cut across ${c.name}: ${rivers.at(-1)!.width} px wide, winding through the footprint, with quays along its banks and the market square on one side.` : `${c.name} stands on a world river, drawn wider and walled in with quays.`);
  if (shore) rule(`${c.name} lies on a ${shore.kind === "coast" ? "sea coast" : "lake shore"} to the ${["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"][Math.round((((bearing * 180) / Math.PI + 360) % 360) / 45) % 8]}${design.waterSide ? "" : " (toward the nearest water)"}: the wall runs along the shore, quays and piers line it, and a road that meets the water ends at the quay.`);
  if (harbourDock) rule(`No harbour was placed, so a small quay with two piers stands on the shore nearest the market square.`);
  if (mode === "none") rule(`${c.name} is drawn without water: seas, lakes and rivers of the world are left out of its view.`);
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
  for (const [parentId, ids] of pulledIn) rule(`${ids.map(named).join(", ")} ${ids.length > 1 ? "lie" : "lies"} outside ${named(dseeds[indexOf.get(parentId)!].p!.id)}, the district that holds ${ids.length > 1 ? "them" : "it"}, so ${ids.length > 1 ? "they stand" : "it stands"} at its nearest edge inside; drag ${ids.length > 1 ? "them" : "it"} to where you want ${ids.length > 1 ? "them" : "it"}.`);
  if (stranded.length) rule(`${stranded.map(named).join(", ")} ${stranded.length > 1 ? "lie" : "lies"} out beyond the ground of ${c.name} on the world map, so ${stranded.length > 1 ? "they stand" : "it stands"} at its nearest edge; drag ${stranded.length > 1 ? "them" : "it"} to where you want ${stranded.length > 1 ? "them" : "it"}.`);
  if (other.length) rule(`${other.map((k) => k.name).join(", ")} ${other.length > 1 ? "stand where you placed them" : "stands where you placed it"}; move them here or on the world map.`);

  // each district's outline, for its border and tint: its wall shape's own outline, else the cell boundary of its ground and of the districts inside it
  const within = (p: Pt) => wallRegion.has(...p) && (!footprint || footprint.has(...toWd(...p)));
  // a parent's outline is drawn first: what lies inside it is held inside its rings
  const ringsOf = new Map<number, Pt[][]>();
  for (const k of dseeds.flatMap((d, j) => d.p ? [j] : []).sort((a, b) => depthOf[a] - depthOf[b] || a - b)) {
    const fam = familyOf(k), parentRings = ringsOf.get(base(k));
    const ok = parentRings ? (p: Pt) => within(p) && parentRings.filter((ring) => polygonContains(ring, p)).length % 2 === 1 : within;
    const rings = shaped.has(k) ? [outlineRing(shaped.get(k)!, ok)] : groundRings(m, cellsWhere(n, (i) => fam.has(region_[i])), [...fam].flatMap((j) => keep[j]), ok);
    if (rings.length) ringsOf.set(k, rings);
  }
  const areas = dseeds.flatMap((d, k) => ringsOf.has(k) ? [{ k, d, rings: ringsOf.get(k)! }] : []);
  const touching = areas.map(() => new Set<number>());
  const slot = new Map(areas.map(({ k }, a) => [k, a]));
  for (let i = 0; i < n; i++) for (const j of nb[i]) {
    const a = slot.get(region_[i]), b = slot.get(region_[j]);
    if (a !== undefined && b !== undefined && a !== b) { touching[a].add(b); touching[b].add(a); }
  }
  // a district inside another is next to it
  areas.forEach(({ d }, a) => lay.tree.ancestors(d.p!.id).forEach((id) => { const b = areas.findIndex(({ d: o }) => o.p!.id === id); if (b >= 0) { touching[a].add(b); touching[b].add(a); } }));
  const tinted = colourDistricts(areas.map(({ d }) => d.p!.id), areas.map(({ d }) => d.p!.tint), touching, idNum);
  const districtAreas: CityMap["districts"] = areas.map(({ d, rings }, a) => ({
    id: d.p!.id, rings, inner: rings.map((ring) => inset(ring, d.p!.walled ? 9 : 3)), tint: tinted[a],
    ...(d.p!.tint ? {} : { auto: true as const }), ...(d.p!.walled ? { walled: true as const } : {}),
    quarter: ((["poor", "common", "rich"] as const)[kindOf(d.p!.id).wealth]), ...(kindOf(d.p!.id).ruined ? { ruined: true as const } : {}),
  })).sort((x, y) => lay.tree.ancestors(x.id).length - lay.tree.ancestors(y.id).length);

  // the houses of every block; each quarter has its own roofs (the deepest district a block stands in, else the ground's own patches)
  const buildings: House[] = [], courtyards: Pt[][] = [];
  const quarters = districtAreas.map(({ id, rings }) => ({ tone: (idNum(id) + S) % ROOF_TONES, ...kindOf(id), rings: rings.map((ring) => region(ring)) }));
  const characterAt = (p: Pt) => {
    for (let q = quarters.length - 1; q >= 0; q--) if (quarters[q].rings.filter((ring) => ring.has(p[0], p[1])).length % 2 === 1) return { wealth: quarters[q].wealth, ruined: quarters[q].ruined };
    return { wealth: (design.quarter === "rich" ? 2 : design.quarter === "poor" ? 0 : 1) as 0 | 1 | 2, ruined: design.ruined };
  };
  const roofAt = (p: Pt) => {
    for (let q = quarters.length - 1; q >= 0; q--) if (quarters[q].rings.filter((ring) => ring.has(p[0], p[1])).length % 2 === 1) return quarters[q].tone;
    return Math.min(ROOF_TONES - 1, Math.floor(Math.max(0, Math.min(0.999, (fbm(p[0] / 120, p[1] / 120, S + 31) - 0.25) / 0.5)) * ROOF_TONES));
  };
  // the plots along every street, and what is left of each block is its yard
  // the market square (a funnel of the town's own, or the market landmark) is furnished: a cross or well, stalls in loose rows, a hall in a big town
  const gardens_extra: Pt[][] = [];
  const entriesAt = (ring: Pt[]) => mains.flatMap((line) => [line[0], line[line.length - 1]]).filter((p) => polyEdgeDist(ring, p[0], p[1]) < 4);
  const squares: Square[] = net.squares.map((q) => {
    if (q.kind !== "market") return q;
    const fit = fitMarket(q.points, entriesAt(q.points), S + idNum(c.id) + 7, bigTown);
    return { ...q, stalls: fit.stalls, ...(fit.hall ? { hall: fit.hall, pillars: fit.pillars } : {}), centre: fit.centre };
  });
  for (const l of landmarks) {
    if (l.kind !== "market" || !l.ground[0]) continue;
    const fit = fitMarket(l.ground[0], entriesAt(l.ground[0]), S + idNum(l.id) + 7, bigTown);
    l.buildings = [...l.buildings.filter(({ kind }) => kind !== "stall"), ...fit.stalls.map((points) => ({ kind: "stall" as const, points })), ...(fit.hall ? [{ kind: "hall" as const, points: fit.hall }] : [])];
    l.lines = l.lines.filter(({ kind }) => kind !== "kerb");
    l.dots = l.dots.filter(({ kind }) => kind !== "well");
    if (fit.centre.kind === "well") l.dots.push({ kind: "well", x: fit.centre.x, y: fit.centre.y, r: fit.centre.r });
    else { const { x, y } = fit.centre; l.lines.push({ kind: "cross", points: [[x - 2.4, y], [x + 2.4, y]] }, { kind: "cross", points: [[x, y - 2.4], [x, y + 3]] }); }
  }
  // the nooks: a face too small to build on is a tiny garden with a tree, or a well in a paved corner
  for (const pocket of net.pockets) {
    if (pocket.kind === "well") squares.push({ kind: "junction", points: pocket.poly, centre: { kind: "well", x: pocket.at[0], y: pocket.at[1], r: 1.8 } });
    else { gardens_extra.push(pocket.poly); gl.push({ x: pocket.at[0], y: pocket.at[1], icon: "g-tree2", scale: 0.9 }); }
  }
  for (const q of squares) if (q.kind === "junction" && q.centre?.kind === "tree") gl.push({ x: q.centre.x, y: q.centre.y, icon: "g-tree2", scale: 1.1 });
  const squareZones = squares.map((q) => region(q.points));
  const landBoxes = landArea.map((area) => region(area));
  const boxOfRegion = (r: ReturnType<typeof region>) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of r.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { r, x0, y0, x1, y1 }; };
  const zoneBoxes = [...squareZones, ...landBoxes].map(boxOfRegion);
  const openGround = (p: Pt) => !water[nearDry(p[0], p[1])] && !shore?.wet(p, 1) && !nearRiver(p, 1.4);
  const lots = buildLots(net.faces, {
    seed: S, tone: roofAt, character: characterAt, density: built, fade: design.wall === "none" ? 0.3 : 0.12,
    free: (poly) => {
      for (const p of poly) if (!openGround(p) || !wallRegion.has(...p)) return false;
      const cx = poly.reduce((s_, p) => s_ + p[0], 0) / poly.length, cy = poly.reduce((s_, p) => s_ + p[1], 0) / poly.length;
      if (!openGround([cx, cy])) return false;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      for (const z of zoneBoxes) {
        // a ground whose box the house does not touch cannot hold it or be held by it
        if (z.x1 < x0 || z.x0 > x1 || z.y1 < y0 || z.y0 > y1) continue;
        if (z.r.has(cx, cy) || poly.some((p) => z.r.has(p[0], p[1])) || z.r.points.some((p) => polygonContains(poly, p))) return false;
      }
      return true;
    },
  });
  buildings.push(...lots.buildings);
  courtyards.push(...lots.courtyards);
  const gardens = [...lots.gardens, ...gardens_extra];
  gl.push(...lots.glyphs);
  const rubble = { stones: [...lots.rubble.stones, ...wallRubble.filter(([, weed]) => !weed).map(([p]) => p)], weeds: [...lots.rubble.weeds, ...wallRubble.filter(([, weed]) => weed).map(([p]) => p)] };
  gl.sort((a, b) => a.y - b.y);

  const nearWet = finder(m);
  const inkedWater = cityShore(coasts, rivers.map((r) => ({ points: r.points.map(round1), width: f1(r.width) })), (p) => !!shore?.wet(p, 0) || !!shownWater[nearWet(p[0], p[1])], S + idNum(c.id));

  const idx = (f: (i: number) => boolean) => cellsPath(m, cellsWhere(n, f));
  const fillPath = (points: Pt[]) => `M${points.map(([x, y]) => `${f1(x)},${f1(y)}`).join("L")}Z`;
  const outerGates = doubled ? gates.map((g): Spot => { const a = outward([g.x, g.y]); return { x: f1(g.x + Math.cos((a * Math.PI) / 180) * 12), y: f1(g.y + Math.sin((a * Math.PI) / 180) * 12), angle: a }; }) : [];
  const drawn: NonNullable<CityMap["plan"]> = {
    ...(design.streets !== "organic" ? { streets: design.streets } : {}),
    ...(custom || mixed ? { angle: f1(deg(theta)) } : {}),
    ...(ringLines.length ? { rings: ringLines } : {}),
    ...(walled && design.wall === "palisade" ? { wall: "palisade" as const } : {}),
    ...(doubled ? { wall: "double" as const, outer: { points: outerWall, towers: outerWall.filter((_, k) => k % Math.max(1, Math.floor(outerWall.length / 20)) === 0), gates: outerGates } } : {}),
  };
  return {
    width: W, height: H,
    center: { x: c.x / 10, y: (c.y * 100) / lay.H }, zoom: Z, ky: lay.H / H,
    areas: { hill: [0.45, 0.62].map((t) => idx((i) => !water[i] && e[i] > t)), water: idx((i) => !!shownWater[i]) + (shore?.kind === "coast" ? fillPath(shore.fill) : ""), ...(shore?.kind === "lake" ? { lake: fillPath(shore.fill) } : {}) },
    fields,
    coast: coasts,
    rivers: rivers.map((r) => ({ points: r.points.map(round1), width: f1(r.width) })),
    shore: inkedWater,
    roads: roads.map((r) => ({ ...r, points: r.points.map(round1) })),
    piers,
    ...(mode === "river" || shore ? { water: { mode: mode as "river" | "coast" | "lake", quays } } : {}),
    wall: wall.map(round1), holes: (footprint?.holes ?? []).map((hole) => hole.map((p) => toV(...p))), walled,
    towers: walled && design.wall !== "palisade" ? [...wall.filter((p, k) => k % Math.max(1, Math.floor(wall.length / 14)) === 0 && !cityPins.some((kid) => Math.hypot(spotOf(kid.id)[0] - p[0], spotOf(kid.id)[1] - p[1]) < 14)).map(round1),
      ...cityPins.filter((kid) => !plans.some((q) => q.id === kid.id) && nearestOnOutline(wall, ...spotOf(kid.id)).d < 8).map((kid) => round1(spotOf(kid.id)))] : [],
    ...(Object.keys(drawn).length ? { plan: drawn } : {}),
    gardens, blocks, streets: net.streets, squares, buildings, courtyards, gates, landmarks, bridges, innerWalls, districts: districtAreas, ...(design.quarter !== "common" || design.ruined ? { character: { quarter: design.quarter, ruined: design.ruined } } : {}), ...(rubble.stones.length || rubble.weeds.length ? { rubble } : {}), ...(lots.hedges.length ? { hedges: lots.hedges } : {}), glyphs: gl, markers, labels: keepOnSheet(labels), autoPlaced: cityAuto, ranks: { ...ranksOf(input.places, "city"), [c.id]: 0 }, log,
  };
}
