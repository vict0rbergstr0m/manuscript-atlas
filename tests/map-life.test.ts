import { describe, expect, it } from "vitest";
import { buildWorld, seaLife } from "../lib/map-gen";
import { along, countsOf, creaturesIn, cycleOf, FADE_RANGE, frameAt, K, KINDS, LifeBuilder, lengthOf, newPose, poseAt, REST, ROAD_CAP, worldLife, zoomAlpha } from "../lib/map-gen/life";
import { STILL_TIME } from "../app/map/life-canvas";
import { coastInput, countryInput } from "../app/map/lab/scenes";

const coast = buildWorld(coastInput), country = buildWorld(countryInput);
const out = { x: 0, y: 0, dx: 0, dy: 0 };

describe("along", () => {
  const b = new LifeBuilder();
  b.path([[0, 0], [10, 0], [10, 20]]);
  const { paths } = b.build();
  it("measures the path and finds a point by a search over its cumulative lengths", () => {
    expect(paths.length[0]).toBeCloseTo(30, 5);
    expect(Array.from(paths.cum)).toEqual([0, 10, 30]);
    along(paths, 0, 5, out); expect([out.x, out.y, out.dx, out.dy]).toEqual([5, 0, 1, 0]);
    along(paths, 0, 20, out); expect([out.x, out.y, out.dx, out.dy]).toEqual([10, 10, 0, 1]);
    along(paths, 0, 10, out); expect(out.x).toBeCloseTo(10, 5);
  });
  it("clamps to the ends and drops repeated points", () => {
    along(paths, 0, -4, out); expect([out.x, out.y]).toEqual([0, 0]);
    along(paths, 0, 999, out); expect([out.x, out.y]).toEqual([10, 20]);
    const c = new LifeBuilder();
    expect(c.path([[1, 1], [1, 1]])).toBe(-1);
    c.path([[0, 0], [0, 0], [3, 4]]);
    expect(c.build().paths.length[0]).toBeCloseTo(5, 5);
    expect(lengthOf([[0, 0], [3, 4]])).toBe(5);
  });
  it("closes a loop by returning to its first point", () => {
    const c = new LifeBuilder();
    c.path([[0, 0], [10, 0], [10, 10]], true);
    expect(c.build().paths.length[0]).toBeCloseTo(10 + 10 + Math.hypot(10, 10), 4);
  });
});

describe("poseAt", () => {
  const speed = 4, length = 40;
  const make = () => { const b = new LifeBuilder(), p = b.path([[0, 0], [length, 0]]); b.walker(K.WALKER, p, speed, 0); b.wanderer(K.DEER, [50, 50], 6, 4, 0.2, 1); b.orbiter(K.GULL, [20, 20], 10, 5, 0.5, 0); b.flyer(K.FLOCK5, [100, 100], 80, 40, 0.02, 0); return b.build(); };
  const life = make(), pose = newPose();
  it("is a pure function of time: the same instant gives the same place, in any order", () => {
    for (let i = 0; i < life.count; i++) {
      const a = { ...poseAt(life, i, 123.4, pose) };
      poseAt(life, i, 7, pose);
      expect({ ...poseAt(life, i, 123.4, pose) }).toEqual(a);
    }
  });
  it("walks to the end and back, resting out of sight in the settlement at each end", () => {
    poseAt(life, 0, 2, pose); expect(pose.x).toBeCloseTo(8, 4); expect(pose.dx).toBe(1);
    poseAt(life, 0, length / speed + REST / 2, pose); expect(pose.alpha).toBe(0);
    poseAt(life, 0, length / speed + REST + 2, pose); expect(pose.x).toBeCloseTo(length - 8, 3); expect(pose.dx).toBe(-1);
    poseAt(life, 0, cycleOf(length, speed) / speed + 2, pose); expect(pose.x).toBeCloseTo(8, 3);
    // It fades in as it leaves the end of the road.
    poseAt(life, 0, 1, pose); expect(pose.alpha).toBeGreaterThan(0); expect(pose.alpha).toBeLessThan(1);
  });
  it("keeps a wanderer near home, an orbit on its ellipse, and a flight within its range", () => {
    for (let t = 0; t < 600; t += 7.3) {
      poseAt(life, 1, t, pose); expect(Math.abs(pose.x - 50)).toBeLessThanOrEqual(6.01); expect(Math.abs(pose.y - 50)).toBeLessThanOrEqual(4.01);
      poseAt(life, 2, t, pose); expect(((pose.x - 20) / 10) ** 2 + ((pose.y - 20) / 5) ** 2).toBeCloseTo(1, 4);
      poseAt(life, 3, t, pose); expect(Math.abs(pose.x - 100)).toBeLessThanOrEqual(80.01); expect(Math.abs(pose.y - 100)).toBeLessThanOrEqual(40.01);
    }
  });
  it("faces the way it goes, and the still frame of reduced motion is one fixed time", () => {
    poseAt(life, 2, 0, pose); expect(pose.dy).toBeGreaterThan(0.99);
    const a = { ...poseAt(life, 3, STILL_TIME, pose) };
    expect({ ...poseAt(life, 3, STILL_TIME, pose) }).toEqual(a);
    expect(frameAt(KINDS[K.CART], 3, STILL_TIME, 3)).toBe(frameAt(KINDS[K.CART], 3, STILL_TIME, 3));
    expect(frameAt(KINDS[K.SHIP1], 3, 50, 2)).toBe(0);
  });
});

describe("zoom and culling", () => {
  it("shows only birds and ships from far out, and fades the rest in as the camera closes", () => {
    expect(zoomAlpha(KINDS[K.FLOCK7], 0.5)).toBe(1);
    expect(zoomAlpha(KINDS[K.SHIP2], 0.5)).toBe(1);
    expect(zoomAlpha(KINDS[K.WALKER], 0.5)).toBe(0);
    expect(zoomAlpha(KINDS[K.WALKER], KINDS[K.WALKER].full)).toBe(1);
    const half = zoomAlpha(KINDS[K.WALKER], KINDS[K.WALKER].full - FADE_RANGE / 2);
    expect(half).toBeGreaterThan(0.4); expect(half).toBeLessThan(0.6);
  });
  it("lists only the creatures whose range meets the view", () => {
    const life = worldLife(coast, seaLife(coast, []));
    const all = creaturesIn(life, { x0: 0, y0: 0, x1: coast.width, y1: coast.height });
    expect(all.length).toBe(life.count);
    const corner = creaturesIn(life, { x0: 0, y0: 0, x1: 60, y1: 60 });
    expect(corner.length).toBeLessThan(life.count);
    for (const i of corner) expect(life.box[4 * i] < 60 && life.box[4 * i + 1] < 60).toBe(true);
    expect(creaturesIn(life, { x0: -500, y0: -500, x1: -400, y1: -400 }).length).toBeLessThanOrEqual(life.count - corner.length + 3);
  });
});

describe("worldLife", () => {
  const ships = seaLife(coast, []);
  it("is the same every time for one world and changes with the seed", () => {
    const a = worldLife(coast, ships), b = worldLife(buildWorld(coastInput), ships);
    expect(Array.from(b.phase)).toEqual(Array.from(a.phase));
    expect(Array.from(b.kind)).toEqual(Array.from(a.kind));
    expect(Array.from(worldLife(buildWorld({ ...coastInput, seed: 77 }), ships).phase)).not.toEqual(Array.from(a.phase));
  });
  it("keeps the traffic of a road within what its class carries", () => {
    const life = worldLife(country), onRoads = (i: number) => life.path[i] >= 0 && life.motion[i] === 0 && life.kind[i] <= K.SHEPHERD;
    let travellers = 0;
    for (let i = 0; i < life.count; i++) if (onRoads(i)) travellers++;
    // At most the class's cap per hundred px (and one at least on a road of any length), plus a caravan's extra wagons.
    const allowed = country.roads.reduce((n, road) => n + Math.ceil(ROAD_CAP[road.class] * lengthOf(road.points) / 100) + 3, 0);
    expect(travellers).toBeGreaterThan(0);
    expect(travellers).toBeLessThanOrEqual(allowed);
  });
  it("counts more on a busy road than on a quiet one of the same length", () => {
    const quiet = { ...country, roads: [{ ...country.roads[0], class: "path" as const, flow: 1, points: [[100, 100], [400, 100]] as [number, number][] }] };
    const busy = { ...country, roads: [{ ...country.roads[0], class: "king" as const, flow: 1, points: [[100, 100], [400, 100]] as [number, number][] }] };
    const walkers = (w: typeof country) => { const l = worldLife(w); let n = 0; for (let i = 0; i < l.count; i++) if (l.path[i] >= 0 && l.motion[i] === 0 && l.kind[i] <= K.SHEEP) n++; return n; };
    expect(walkers(busy)).toBeGreaterThan(walkers(quiet));
    const l = worldLife(busy);
    for (let i = 0; i < l.count; i++) if (l.path[i] >= 0 && l.motion[i] === 0 && l.kind[i] <= K.SHEEP) expect([K.WAGON, K.RIDER, K.WALKER, K.CART]).toContain(l.kind[i]);
    const q = worldLife(quiet);
    for (let i = 0; i < q.count; i++) if (q.path[i] >= 0 && q.motion[i] === 0 && q.kind[i] <= K.SHEEP) expect(q.kind[i]).toBe(K.WALKER);
  });
  it("sails each ship about its place and has flocks over a coast", () => {
    const life = worldLife(coast, ships, ships.map(({ x, y }) => ({ x0: x - 5, y0: y - 5, x1: x + 5, y1: y + 5 })));
    const pose = newPose(), c = countsOf(life);
    expect(c[K.SHIP1] + c[K.SHIP2] + c[K.SHIP3]).toBe(ships.filter(({ icon }) => icon.startsWith("g-ship")).length);
    expect(c[K.FLOCK5] + c[K.FLOCK7] + c[K.FLOCK9]).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < life.count; i++) {
      if (life.kind[i] < K.SHIP1 || life.kind[i] > K.SHIP3) continue;
      for (let t = 0; t < 400; t += 9) { poseAt(life, i, t, pose); expect(pose.x).toBeGreaterThan(0); expect(pose.x).toBeLessThan(coast.width); expect(pose.y).toBeLessThan(coast.height); }
    }
  });
  it("makes a life without ships for a map with no sea, quickly", () => {
    const start = performance.now();
    const life = worldLife(country);
    expect(performance.now() - start).toBeLessThan(200);
    expect(countsOf(life)[K.SHIP1]).toBe(0);
    expect(life.count).toBeGreaterThan(0);
  });
});
