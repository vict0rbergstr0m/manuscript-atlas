import { polygonContains } from "d3-polygon";
import { describe, expect, it } from "vitest";
import { buildWorld, type MapInput, type Pt } from "../lib/map-gen";
import { buildFields } from "../lib/map-gen/fields";
import { ashore, circleRing, houseCount, kindOf, minRadius, ringOf, vignette } from "../lib/map-gen/vignette";
import { gatesOf, wallRuns, wallTowers } from "../lib/map-gen/walls";
import { HOUSE_VARIANTS, HOVELS, LANDMARKS, PROPS, hovel, hovelIcon, prop, buildingOf, house, houseIcon, landmark, landmarkIcon, type LandmarkKind } from "../lib/map-style/houses";
import { furrows } from "../lib/map-style/fields";
import { roadLines } from "../lib/map-style/roads";

describe("building shapes", () => {
  it("are the same every time, differ from one another and stand on y = 0", () => {
    const all = [...Array.from({ length: HOUSE_VARIANTS }, (_, n) => house(n)), ...(Object.keys(LANDMARKS) as LandmarkKind[]).flatMap((kind) => Array.from({ length: LANDMARKS[kind] }, (_, n) => landmark(kind, n)))];
    for (let n = 0; n < HOUSE_VARIANTS; n++) expect(house(n)).toEqual(house(n));
    expect(new Set(Array.from({ length: 6 }, (_, n) => JSON.stringify(house(n)))).size).toBe(6);
    for (const { pieces, reach } of all) {
      const ys = pieces.flatMap(({ points }) => points.map((p) => p[1]));
      // a mound or a shadow may sit a little below the foot
      expect(Math.max(...ys)).toBeLessThanOrEqual(4);
      for (const { points } of pieces) for (const [x, y] of points) expect(Math.hypot(x, y)).toBeLessThanOrEqual(reach);
      expect(pieces.length).toBeGreaterThan(2);
    }
  });

  it("has hovels and props that are small, stand on y = 0 and differ from one another", () => {
    expect(new Set(Array.from({ length: HOVELS }, (_, n) => JSON.stringify(hovel(n)))).size).toBe(HOVELS);
    expect(new Set(Array.from({ length: PROPS }, (_, n) => JSON.stringify(prop(n)))).size).toBe(PROPS);
    for (let n = 0; n < HOVELS; n++) {
      expect(hovel(n)).toEqual(hovel(n));
      const { pieces, foot } = hovel(n), ys = pieces.flatMap(({ points }) => points.map((p) => p[1]));
      expect(Math.max(...ys)).toBeLessThanOrEqual(2);
      expect(Math.min(...ys)).toBeGreaterThan(-6);
      expect(foot[0]).toBeLessThan(5);
    }
    expect(buildingOf(hovelIcon(3))).toEqual({ kind: "hovel", n: 3 });
  });

  it("name their icons", () => {
    expect(buildingOf(houseIcon(7))).toEqual({ kind: "house", n: 7 });
    expect(buildingOf(landmarkIcon("castle", 2))).toEqual({ kind: "castle", n: 2 });
    expect(buildingOf("g-crown-v1")).toBeNull();
  });
});

describe("a settlement drawn as a town", () => {
  const ring = circleRing([100, 100], 20, 36), dry = () => true;
  const make = (over: Partial<Parameters<typeof vignette>[0]> = {}) => vignette({ id: "t", kind: "town", population: 5000, seed: 3, ring, rMin: 20, at: [100, 100], ok: dry, ...over });

  it("is the same for the same place and differs between places", () => {
    expect(make()).toEqual(make());
    expect(make({ id: "u" })).not.toEqual(make());
  });

  it("keeps its houses inside the ring, off each other and in order from back to front", () => {
    const spots = make({ kind: "city", population: 30000 }), houses = spots.filter(({ icon }) => icon?.startsWith("g-hut"));
    expect(houses.length).toBeGreaterThan(20);
    for (const { x, y } of spots) expect(polygonContains(ring, [x, y])).toBe(true);
    for (let i = 1; i < spots.length; i++) expect(spots[i].y).toBeGreaterThanOrEqual(spots[i - 1].y);
    for (const a of houses) for (const b of houses) if (a !== b) expect(Math.abs(a.x - b.x) > 1.5 || Math.abs(a.y - b.y) > 1.2).toBe(true);
    expect(spots.some(({ icon }) => icon?.startsWith("g-minster"))).toBe(true);
  });

  it("grows with the people in it, from a hamlet's well to a city's cathedral", () => {
    expect(kindOf("village", 120)).toBe("hamlet");
    expect(kindOf("village", 500)).toBe("village");
    expect(kindOf("city", 90)).toBe("city");
    const count = (kind: Parameters<typeof houseCount>[0], population: number) => houseCount(kind, population);
    expect(count("hamlet", 100)).toBeLessThan(count("village", 500));
    expect(count("village", 500)).toBeLessThan(count("town", 5000));
    expect(count("town", 5000)).toBeLessThan(count("city", 30000));
    expect(minRadius("hamlet", 100)).toBeLessThan(minRadius("village", 500));
    expect(minRadius("town", 5000)).toBeLessThan(minRadius("city", 30000));
    expect(make({ kind: "hamlet", population: 100 }).some(({ icon }) => icon?.startsWith("g-well"))).toBe(true);
    expect(make({ kind: "village", population: 500 }).some(({ icon }) => icon?.startsWith("g-chapel"))).toBe(true);
  });

  it("draws hamlets and villages with hovels only, a few props and a small chapel", () => {
    for (const [kind, population] of [["hamlet", 100], ["village", 500]] as const) {
      const spots = make({ kind, population, id: `h-${kind}`, ring: circleRing([100, 100], 14, 24), rMin: 14 });
      const homes = spots.filter(({ icon }) => icon?.match(/^g-(hut|hovel)/));
      expect(homes.length).toBeGreaterThanOrEqual(3);
      for (const { icon } of homes) expect(icon).toMatch(/^g-hovel-v\d$/);
      expect(spots.filter(({ icon }) => icon?.startsWith("g-prop")).length).toBeGreaterThan(0);
    }
    const chapel = make({ kind: "village", population: 500 }).find(({ icon }) => icon?.startsWith("g-chapel"));
    expect(Number(chapel?.icon?.slice(-1))).toBeGreaterThanOrEqual(2);
  });

  it("mixes hovels into the outskirts of a town and a city, and none into their middle", () => {
    for (const [kind, population, from] of [["town", 5000, 0.75], ["city", 30000, 0.85]] as const) {
      let hovels = 0, middle = 0;
      for (let k = 0; k < 12; k++) for (const { x, y, icon } of make({ kind, population, id: `o${k}` })) {
        if (!icon?.startsWith("g-hovel")) continue;
        hovels++;
        if (Math.hypot(x - 100, y - 100) / 20 < from * 0.8) middle++;
      }
      expect(hovels).toBeGreaterThan(0);
      expect(middle).toBe(0);
    }
  });

  it("draws a castle as one building, and a port with a quay and a boat in the water", () => {
    expect(make({ kind: "castle" })).toHaveLength(1);
    const sea = (x: number) => x > 118, port = make({ port: true, water: (x) => sea(x), ok: (x) => !sea(x) });
    const pier = port.find(({ icon }) => icon?.startsWith("g-pier")), boat = port.find(({ icon }) => icon?.startsWith("g-boat"));
    expect(pier).toBeDefined();
    expect(sea(pier!.x + 12 * Math.cos((pier!.angle * Math.PI) / 180))).toBe(true);
    expect(sea(boat!.x)).toBe(true);
    for (const { x, icon } of port) if (icon?.startsWith("g-hut")) expect(sea(x)).toBe(false);
  });

  it("draws a speck of an outline as big as a symbol needs, and keeps a ring off the sea", () => {
    const speck = circleRing([50, 50], 2, 20), big = ringOf(speck, 16);
    const radius = (poly: Pt[]) => Math.max(...poly.map(([x, y]) => Math.hypot(x - 50, y - 50)));
    expect(radius(big)).toBeGreaterThan(14);
    expect(ringOf(big, 16)).toEqual(big);
    const wet = (x: number) => x > 60, dry = ashore(big, [50, 50], (x) => wet(x));
    expect(Math.max(...dry.map(([x]) => x))).toBeLessThanOrEqual(60.5);
    expect(Math.min(...dry.map(([x]) => x))).toBeCloseTo(Math.min(...big.map(([x]) => x)), 5);
  });
});

describe("a town wall", () => {
  const ring = circleRing([100, 100], 25, 48), road: Pt[] = [[100, 100], [130, 98], [170, 95]], west: Pt[] = [[100, 100], [60, 104], [20, 110]];
  it("has a gate where each road leaves, a gap in the wall there and towers either side", () => {
    const gates = gatesOf(ring, [road, west]);
    expect(gates).toHaveLength(2);
    for (const [x, y] of gates) expect(Math.hypot(x - 100, y - 100)).toBeCloseTo(25, 0);
    const runs = wallRuns(ring, gates, 5);
    expect(runs).toHaveLength(2);
    for (const run of runs) for (const [x, y] of run) for (const [gx, gy] of gates) expect(Math.hypot(x - gx, y - gy)).toBeGreaterThan(2.3);
    expect(wallRuns(ring, [], 5)).toHaveLength(1);
    const towers = wallTowers(ring, gates, 5);
    for (const [gx, gy] of gates) expect(towers.filter(([x, y]) => Math.hypot(x - gx, y - gy) < 3.5).length).toBeGreaterThanOrEqual(2);
    expect(towers.length).toBeGreaterThanOrEqual(6);
  });
});

describe("farmland", () => {
  const places = [{ id: "v", kind: "village" as const, ring: circleRing([200, 200], 10.5) }, { id: "t", kind: "town" as const, ring: circleRing([300, 200], 16) }, { id: "k", kind: "castle" as const, ring: circleRing([400, 200], 10) }];
  const open = () => true, none = () => false;
  it("rings the places that farm, in patches that keep to open ground and off roads and other places", () => {
    const fields = buildFields(places, 5, open, none);
    expect(fields.length).toBeGreaterThan(12);
    for (const { points, tone } of fields) {
      expect(tone).toBeGreaterThanOrEqual(0); expect(tone).toBeLessThan(4);
      for (const place of places) for (const p of points) expect(polygonContains(place.ring, p), place.id).toBe(false);
    }
    expect(fields.every(({ points: [p] }) => Math.hypot(p[0] - 400, p[1] - 200) > 12)).toBe(true);
    expect(buildFields(places, 5, open, none)).toEqual(fields);
    expect(buildFields(places, 5, (x) => x > 205, none).every(({ points }) => points.every(([x]) => x > 200))).toBe(true);
    expect(buildFields(places, 5, open, () => true)).toEqual([]);
    expect(buildFields(places, 5, none, none)).toEqual([]);
  });

  it("have furrows that stay inside them", () => {
    const quad: Pt[] = [[0, 0], [10, 2], [9, 9], [-1, 8]], lines = furrows(quad, 30, 2);
    expect(lines.length).toBeGreaterThan(3);
    for (const [a, b] of lines) for (const p of [a, b]) {
      const inside = polygonContains(quad, [p[0] + (a === p ? 1 : -1) * 0.01 * (b[0] - a[0]), p[1] + (a === p ? 1 : -1) * 0.01 * (b[1] - a[1])]);
      expect(inside).toBe(true);
    }
  });
});

describe("roads drawn by hand", () => {
  const points: Pt[] = [[0, 0], [30, 12], [60, 0], [90, 20]];
  it("wander the same way each time, keep their ends and break at a junction", () => {
    const a = roadLines(points, undefined, "road", 7), b = roadLines(points, undefined, "road", 7), c = roadLines(points, 2, "road", 7);
    expect(a).toEqual(b);
    expect(a[0][0]).toEqual([0, 0]);
    expect(a[0][a[0].length - 1]).toEqual([90, 20]);
    expect(c).toHaveLength(2);
    expect(c[0][c[0].length - 1]).toEqual([60, 0]);
    expect(roadLines(points, undefined, "road", 8)).not.toEqual(a);
  });
});

describe("the world's towns", () => {
  const input: MapInput = {
    seed: 7, widthKm: 400, places: [
      { id: "land", name: "Heartland", type: "land", x: 50, y: 50, reach: 42 }, { id: "sea", name: "Grey Sea", type: "sea", x: 8, y: 55, reach: 22 },
      { id: "a", name: "Vell", type: "city", x: 42, y: 48, population: 30000 }, { id: "ac", name: "Vell Keep", type: "castle", x: 41.5, y: 47.5 },
      { id: "b", name: "Harrow", type: "town", x: 62, y: 38, population: 5000 }, { id: "c", name: "Sedge", type: "village", x: 55, y: 66, population: 500 },
      { id: "e", name: "Saltreach", type: "port", x: 22, y: 52, population: 3000 },
    ],
  };
  const world = buildWorld(input);
  it("fills each ring with roofs and puts the castle of a city in the city", () => {
    for (const id of ["a", "b", "c", "e"]) {
      const { ring } = world.settlements[id];
      expect(ring && ring.length).toBeGreaterThan(8);
      const mine = world.houses.filter(({ x, y }) => polygonContains(ring!, [x, y]));
      expect(mine.length, id).toBeGreaterThan(3);
    }
    const castles = world.houses.filter(({ icon }) => icon?.startsWith("g-castle"));
    expect(castles).toHaveLength(1);
    expect(world.houses.filter(({ icon }) => icon?.startsWith("g-minster"))).toHaveLength(1);
    expect(world.houses.some(({ icon }) => icon?.startsWith("g-pier"))).toBe(true);
    for (let i = 1; i < world.houses.length; i++) expect(world.houses[i].y).toBeGreaterThanOrEqual(world.houses[i - 1].y);
  });

  it("marks each place with a small ring and keeps trees and marks off the farmland", () => {
    for (const id of ["a", "b", "c", "e", "ac"]) expect(world.markers.find((m) => m.id === id)!.icon).toMatch(/^g-mark-/);
    expect(world.fields.length).toBeGreaterThan(10);
    const marks = world.glyphs.filter(({ icon }) => /^g-(crown|fir|shrub|snag|grass)-v/.test(icon));
    expect(marks.length).toBeGreaterThan(20);
    for (const { points } of world.fields) for (const { x, y } of marks) expect(polygonContains(points, [x, y])).toBe(false);
    for (const { points } of world.fields) for (const id of Object.keys(world.settlements)) expect(polygonContains(world.settlements[id].ring!, points[0])).toBe(false);
  });

  it("is built the same way each time", () => {
    const again = buildWorld({ ...input, places: [...input.places] });
    expect(again.houses).toEqual(world.houses);
    expect(again.fields).toEqual(world.fields);
  });
});
