import { describe, expect, it, vi } from "vitest";
import { buildCity, type CityMap, type MapInput } from "../lib/map-gen";
import { CITY_UNIT, cityLife, cityLifeOf, clipRuns, sliceOf } from "../lib/map-gen/city-life";
import { countsOf, K, M, newPose, poseAt, type Life } from "../lib/map-gen/life";
import { cityInput } from "../app/map/lab/scenes";
import { townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 60_000 });

const planned = (input: MapInput, plan: Record<string, unknown>): MapInput => {
  const copy = structuredClone(input);
  Object.assign(copy.places.find((place) => place.id === "city")!, plan);
  return copy;
};
const bazaar = { id: "bazaar", name: "Bazaar", type: "market", parentId: "city", x: 50, y: 56 } as const;
const quay = { id: "dock", name: "The Dock", type: "harbour", parentId: "city", x: 50, y: 60 } as const;
const chapel = { id: "temple", name: "Chapel", type: "temple", parentId: "city", x: 46, y: 47 } as const;
const withPlaces = (plan: Record<string, unknown>, ...places: MapInput["places"]) => buildCity(planned({ ...townInput(3), places: [...townInput(3).places, ...places] }, plan), "city")!;

const lab = buildCity(cityInput, "collis-regis")!;
const river = withPlaces({ water: "river" }, bazaar, quay, chapel);
const coast = withPlaces({ water: "coast", waterSide: "s" }, bazaar, quay, chapel);
const radial = withPlaces({ streets: "radial", mainStreets: 5, wall: "double" }, bazaar, chapel);
const cities: [string, CityMap][] = [["lab", lab], ["river", river], ["coast", coast], ["radial", radial]];

const inside = (poly: readonly (readonly number[])[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > y) !== (poly[j][1] > y) && x < ((poly[j][0] - poly[i][0]) * (y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
  return c;
};
/** Every creature's place at a few instants. */
const placesOf = (life: Life, kinds: number[], times = [3, 17, 41, 90, 133]) => {
  const pose = newPose(), out: { i: number; x: number; y: number; alpha: number }[] = [];
  for (let i = 0; i < life.count; i++) if (kinds.includes(life.kind[i])) for (const t of times) { poseAt(life, i, t, pose); out.push({ i, x: pose.x, y: pose.y, alpha: pose.alpha }); }
  return out;
};
const TOWN = [K.TOWN1, K.TOWN2, K.TOWN3];

describe("clipRuns and sliceOf", () => {
  it("cuts a polyline at the edge of a box and keeps what is inside", () => {
    const runs = clipRuns([[-10, 5], [20, 5], [20, 50]], 0, 0, 15, 40);
    expect(runs).toHaveLength(1);
    expect(runs[0][0]).toEqual([0, 5]);
    expect(runs[0].at(-1)).toEqual([15, 5]);
    expect(clipRuns([[-5, -5], [-1, -1]], 0, 0, 10, 10)).toEqual([]);
  });
  it("takes the part of a line between two distances", () => {
    expect(sliceOf([[0, 0], [10, 0], [10, 10]], 5, 15)).toEqual([[5, 0], [10, 0], [10, 5]]);
  });
});

describe("a city's life", () => {
  it("is deterministic: the same city and seed give the same life, and another seed another", () => {
    for (const [name, city] of cities) {
      const a = cityLife(city, 4), b = cityLife(city, 4), c = cityLife(city, 5);
      expect(JSON.stringify(a, (_k, v) => ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v), name).toBe(JSON.stringify(b, (_k, v) => ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));
      expect(Array.from(a.phase), name).not.toEqual(Array.from(c.phase));
    }
  });
  it("is made once for a city and sized for the city sheet", () => {
    expect(cityLifeOf(lab)).toBe(cityLifeOf(lab));
    expect(cityLifeOf(lab).unit).toBe(CITY_UNIT);
  });
  it("stays calm: never a couple of hundred or more, and more of it in a bigger city", () => {
    for (const [name, city] of cities) { const n = cityLife(city, 1).count; expect(n, name).toBeGreaterThan(40); expect(n, name).toBeLessThanOrEqual(250); }
    const small = { ...lab, buildings: lab.buildings.slice(0, 120), courtyards: lab.courtyards.slice(0, 6), blocks: lab.blocks.slice(0, 12) };
    expect(cityLife(small, 1).count).toBeLessThan(cityLife(lab, 1).count);
  });
  it("puts walkers on the streets and lanes, never inside a house", () => {
    for (const [name, city] of cities) {
      const life = cityLife(city, 1), houses = city.buildings.map((h) => h.points);
      const walkers = placesOf(life, [...TOWN, K.CART, K.RIDER, K.DOG, K.CAT]).filter(({ i, alpha }) => alpha > 0.5 && (life.motion[i] === M.PING || life.motion[i] === M.LOOP || life.motion[i] === M.PACE));
      expect(walkers.length, name).toBeGreaterThan(20);
      const bad = walkers.filter(({ x, y }) => houses.some((poly) => inside(poly, x, y)));
      expect(bad.length, name).toBe(0);
      for (const { x, y } of walkers) { expect(x, name).toBeGreaterThan(0); expect(x, name).toBeLessThan(city.width); expect(y, name).toBeGreaterThan(0); expect(y, name).toBeLessThan(city.height); }
    }
  });
  it("walks the streets both ways and out through the gates", () => {
    const life = cityLife(lab, 1), pose = newPose();
    let forward = 0, back = 0, far = 0;
    for (let i = 0; i < life.count; i++) {
      if (life.motion[i] !== M.PING || !TOWN.includes(life.kind[i] as 20)) continue;
      for (const t of [5, 25, 55]) { poseAt(life, i, t, pose); if (pose.alpha > 0.5) { const p = life.path[i]; if (life.paths.length[p] > 100) far++; (pose.dx * (life.paths.xy[2 * life.paths.start[p] + 2] - life.paths.xy[2 * life.paths.start[p]]) + pose.dy * (life.paths.xy[2 * life.paths.start[p] + 3] - life.paths.xy[2 * life.paths.start[p] + 1]) > 0 ? forward++ : back++); } }
    }
    expect(forward).toBeGreaterThan(0); expect(back).toBeGreaterThan(0); expect(far).toBeGreaterThan(0);
    // The gate streets are among the paths: one of them starts at (or near) a gate of the wall.
    const g = lab.gates[0], { paths } = life;
    let near = false;
    for (let p = 0; p < paths.count && !near; p++) for (const end of [0, paths.points[p] - 1]) { const k = paths.start[p] + end; if (Math.hypot(paths.xy[2 * k] - g.x, paths.xy[2 * k + 1] - g.y) < 30) near = true; }
    expect(near || Array.from({ length: paths.count }).some((_, p) => paths.box[4 * p] < g.x && g.x < paths.box[4 * p + 2])).toBe(true);
  });
  it("mills a crowd in the market square, with the people inside the square", () => {
    for (const city of [lab, river, coast, radial]) {
      const market = city.landmarks.find(({ kind }) => kind === "market")!, life = cityLife(city, 1), ground = market.ground[0];
      const crowd = Array.from({ length: life.count }, (_, i) => i).filter((i) => TOWN.includes(life.kind[i] as 20) && life.motion[i] === M.WANDER && inside(ground, life.hx[i], life.hy[i]));
      expect(crowd.length).toBeGreaterThanOrEqual(8);
      expect(crowd.length).toBeLessThanOrEqual(20);
      for (const i of crowd) expect(life.ra[i]).toBeLessThanOrEqual(4.5);
    }
  });
  it("sets people at the temple, guards at the castle gate and the city's gates", () => {
    const life = cityLife(lab, 1), temple = lab.landmarks.find(({ kind }) => kind === "temple")!, castle = lab.landmarks.find(({ kind }) => kind === "castle")!;
    const at = (x: number, y: number, r: number) => Array.from({ length: life.count }, (_, i) => i).filter((i) => Math.hypot((life.motion[i] === M.PACE ? life.paths.box[4 * life.path[i]] : life.hx[i]) - x, (life.motion[i] === M.PACE ? life.paths.box[4 * life.path[i] + 1] : life.hy[i]) - y) < r);
    expect(at(temple.x, temple.y, temple.r).filter((i) => TOWN.includes(life.kind[i] as 20)).length).toBeGreaterThanOrEqual(3);
    expect(at(castle.x, castle.y, castle.r + 20).filter((i) => life.kind[i] === K.GUARD).length).toBeGreaterThanOrEqual(2);
    for (const g of lab.gates) expect(at(g.x, g.y, 30).filter((i) => life.kind[i] === K.GUARD).length).toBeGreaterThanOrEqual(2);
    // Guards stay in sight: they pace and rest, and are never faded out.
    const guards = placesOf(life, [K.GUARD], [1, 9, 33, 70, 111]);
    expect(guards.length).toBeGreaterThan(0);
    expect(guards.every(({ alpha }) => alpha === 1)).toBe(true);
  });
  it("keeps boats on the water: moored by the piers and the quay, rowing on the river and the coast", () => {
    const life = cityLife(coast, 1), houses = coast.buildings.map((h) => h.points), ids = Array.from({ length: life.count }, (_, i) => i);
    const moored = ids.filter((i) => life.kind[i] === K.MOORED);
    expect(moored.length).toBeGreaterThan(3);
    for (const i of moored) {
      expect(life.motion[i]).toBe(M.BOB); expect(life.ra[i]).toBeLessThan(1);
      expect(houses.some((poly) => inside(poly, life.hx[i], life.hy[i]))).toBe(false);
      // A boat lies close to a pier or the quay, and beyond the quay line (the water side of it).
      const near = Math.min(...coast.piers.map((p) => Math.hypot(p.x - life.hx[i], p.y - life.hy[i])), ...coast.landmarks.flatMap(({ buildings }) => buildings.filter(({ kind }) => kind === "pier").map(({ points }) => Math.min(...points.map(([x, y]) => Math.hypot(x - life.hx[i], y - life.hy[i]))))));
      expect(near).toBeLessThan(45);
      expect(life.hy[i]).toBeGreaterThan(470 - 1);
    }
    // A dry harbour (the river city's lies away from its river) gets no boats.
    const dry = cityLife(river, 1);
    expect(Array.from({ length: dry.count }, (_, i) => i).filter((i) => dry.kind[i] === K.MOORED)).toHaveLength(0);
    // Rowing boats follow the river's line.
    const rowing = Array.from({ length: dry.count }, (_, i) => i).filter((i) => dry.kind[i] === K.ROWBOAT);
    expect(rowing.length).toBeGreaterThan(0);
    const line = river.shore.rivers[0].points;
    for (const i of rowing) {
      const p = dry.path[i], o = dry.paths.start[p];
      for (let k = 0; k < dry.paths.points[p]; k++) expect(Math.min(...line.map(([x, y]) => Math.hypot(x - dry.paths.xy[2 * (o + k)], y - dry.paths.xy[2 * (o + k) + 1])))).toBeLessThan(6);
    }
  });
  it("makes pigeons rise and settle on a slow cycle, and hens, cats and dogs that stay where they are", () => {
    const life = cityLife(lab, 1), pose = newPose();
    const pigeon = Array.from({ length: life.count }, (_, i) => i).find((i) => life.kind[i] === K.PIGEON)!;
    expect(life.motion[pigeon]).toBe(M.HOP);
    let up = 0, down = 0, home = true;
    for (let t = 0; t < life.speed[pigeon] * 2; t += 0.5) { poseAt(life, pigeon, t, pose); if (pose.air) up++; else down++; if (!pose.air && (pose.x !== life.hx[pigeon] || pose.y !== life.hy[pigeon])) home = false; }
    expect(up).toBeGreaterThan(5); expect(down).toBeGreaterThan(up); expect(home).toBe(true);
    // A pigeon that took off settles back where it began.
    const period = life.speed[pigeon]; poseAt(life, pigeon, 3, pose); const x0 = pose.x, y0 = pose.y;
    poseAt(life, pigeon, 3 + period, pose); expect(pose.x).toBeCloseTo(x0, 3); expect(pose.y).toBeCloseTo(y0, 3);
    // Cats sit still on roofs and in yards; hens only jitter.
    for (let i = 0; i < life.count; i++) {
      if (life.kind[i] === K.CATSIT) { poseAt(life, i, 5, pose); const x = pose.x, y = pose.y; poseAt(life, i, 77, pose); expect([pose.x, pose.y]).toEqual([x, y]); expect(pose.pace).toBe(0); }
      if (life.kind[i] === K.CHICKEN) { poseAt(life, i, 5, pose); expect(Math.abs(pose.x - life.hx[i])).toBeLessThanOrEqual(1.01); }
    }
    expect(countsOf(life)[K.CATSIT]).toBeGreaterThan(0); expect(countsOf(life)[K.CHICKEN]).toBeGreaterThan(0); expect(countsOf(life)[K.DOG]).toBeGreaterThan(0);
  });
  it("pauses a pacer at the ends of its beat, in sight", () => {
    const life = cityLife(lab, 1), pose = newPose(), dog = Array.from({ length: life.count }, (_, i) => i).find((i) => life.kind[i] === K.DOG)!;
    let still = 0, moving = 0;
    for (let t = 0; t < 120; t += 0.5) { poseAt(life, dog, t, pose); expect(pose.alpha).toBe(1); if (pose.pace === 0) still++; else moving++; }
    expect(still).toBeGreaterThan(0); expect(moving).toBeGreaterThan(0);
  });
  it("lets sheep and cattle graze in the fields", () => {
    const counts = countsOf(cityLife(lab, 1));
    expect(counts[K.SHEEP] + counts[K.COW]).toBeGreaterThan(5);
  });
});
