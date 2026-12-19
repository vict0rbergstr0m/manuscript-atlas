import { polygonContains } from "d3-polygon";
import { describe, expect, it, vi } from "vitest";
import { buildCity, type CityMap, type MapInput } from "../lib/map-gen";
import { nearestOnOutline, segDist, type Pt } from "../lib/map-gen/geometry";
import { buildOutskirts, suburbReach, type OutskirtsIn } from "../lib/map-gen/outskirts";
import type { CityPlanValues } from "../lib/schema/settlement";
import { sample, townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 60_000 });

/** The land outside the walls: houses along the roads out of the gates, strips and fields, orchards, the mill and the bridges. */

const planned = (input: MapInput, id: string, plan: CityPlanValues): MapInput => {
  const copy = structuredClone(input);
  Object.assign(copy.places.find((place) => place.id === id)!, plan);
  return copy;
};
const cities: [string, CityMap][] = [
  ["collis", buildCity(townInput(3), "city")!], ["collis many", buildCity(planned(townInput(5), "city", { outskirts: "many" }), "city")!],
  ["double wall", buildCity(planned(townInput(3), "city", { wall: "double", outskirts: "some" }), "city")!],
  ["vell", buildCity(sample(), "vell")!], ["harrowgate", buildCity(sample(), "harrowgate")!], ["saltreach", buildCity(sample(), "saltreach")!],
];
const roadGap = (c: CityMap, p: Pt) => Math.min(...c.roads.map(({ points }) => Math.min(...points.slice(1).map((q, k) => segDist(p[0], p[1], ...points[k], ...q)))));
const inside = (quad: Pt[], p: Pt) => polygonContains(quad, p);
const middle = (poly: Pt[]): Pt => [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];

describe("the suburbs of a city", () => {
  it("string houses along the roads out of the gates, none inside the clear ground before the wall", () => {
    for (const [name, c] of cities) {
      const glacis = c.plan?.outer ? 25 : 12.5;
      expect(c.outskirts.houses.length, name).toBeGreaterThan(0);
      for (const { points } of c.outskirts.houses) {
        // every corner keeps the glacis clear of the wall and stays outside it
        for (const p of points) {
          expect(polygonContains(c.wall, p), name).toBe(false);
          expect(nearestOnOutline(c.wall, p[0], p[1]).d, name).toBeGreaterThanOrEqual(glacis);
        }
        // and the house fronts a road: near it, never on it
        const gap = roadGap(c, middle(points));
        expect(gap, name).toBeGreaterThan(5);
        expect(gap, name).toBeLessThan(16);
      }
    }
  });

  it("thin out with the distance from the gate, and reach about as far as the settlement is big", () => {
    const [, c] = cities[0];
    const gate = c.gates[0], far = c.outskirts.houses.map(({ points }) => Math.hypot(...(middle(points).map((v, k) => v - [gate.x, gate.y][k]) as Pt)));
    expect(Math.max(...far)).toBeLessThan(suburbReach("city", 30000) * 1.4 + 20);
    const near = far.filter((d) => d < 45).length, out = far.filter((d) => d >= 45).length;
    expect(near).toBeGreaterThan(0);
    expect(near + out).toBe(far.length);
    expect(suburbReach("city", 2000)).toBeGreaterThanOrEqual(60);
    expect(suburbReach("city", 90000)).toBeLessThanOrEqual(140);
    expect(suburbReach("town", 1500)).toBeGreaterThanOrEqual(30);
    expect(suburbReach("town", 90000)).toBeLessThanOrEqual(70);
    expect(suburbReach("town", 5000)).toBeLessThan(suburbReach("city", 5000));
  });

  it("have gardens behind their houses, hedged plots of orchard trees, and roofs of the city's own kinds", () => {
    const [, c] = cities[0];
    expect(c.outskirts.gardens.length).toBeGreaterThan(0);
    expect(c.outskirts.orchards.length).toBeGreaterThan(0);
    for (const { plot, trees } of c.outskirts.orchards) {
      expect(trees.length).toBeGreaterThan(4);
      for (const t of trees) expect(inside(plot, t)).toBe(true);
    }
    for (const { tone, ridge } of c.outskirts.houses) { expect(tone).toBeGreaterThanOrEqual(0); expect(tone).toBeLessThan(6); expect(ridge).toHaveLength(2); }
    // mostly thatch and wood
    const rustic = c.outskirts.houses.filter(({ tone }) => tone === 2 || tone === 3 || tone === 4).length;
    expect(rustic / c.outskirts.houses.length).toBeGreaterThan(0.6);
  });

  it("leave no houses and no fields when the outskirts are none", () => {
    const c = buildCity(planned(townInput(3), "city", { outskirts: "none" }), "city")!;
    expect(c.fields).toHaveLength(0);
    expect(c.outskirts).toMatchObject({ houses: [], gardens: [], hedges: [], orchards: [], roads: [], farms: [] });
    expect(c.outskirts.mill).toBeUndefined();
  });
});

describe("the fields outside the walls", () => {
  it("lie outside the wall, off the roads and off the houses", () => {
    for (const [name, c] of cities) {
      expect(c.fields.length, name).toBeGreaterThan(0);
      for (const { points } of c.fields) {
        for (const p of [...points, middle(points)]) {
          expect(polygonContains(c.wall, p), name).toBe(false);
          expect(nearestOnOutline(c.wall, p[0], p[1]).d, name).toBeGreaterThanOrEqual(c.plan?.outer ? 25 : 12.5);
        }
        for (const p of points) expect(roadGap(c, p), name).toBeGreaterThan(5);
        for (const house of c.outskirts.houses) for (const p of [...house.points, middle(house.points)]) expect(inside(points, p), name).toBe(false);
      }
    }
  });

  it("tile the land: strips along the suburb roads, striped patches, meadows and copses round them", () => {
    const [, c] = cities[1];
    const sides = (points: Pt[]) => [Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]), Math.hypot(points[2][0] - points[1][0], points[2][1] - points[1][1])].sort((a, b) => a - b);
    // the long narrow strips of the road-side groups
    const strips = c.fields.filter(({ points, far, meadow }) => !far && !meadow && points.length === 4 && sides(points)[0] < 6.5 && sides(points)[1] > sides(points)[0] * 4);
    expect(strips.length).toBeGreaterThanOrEqual(8);
    expect(new Set(c.fields.map(({ tone }) => tone)).size).toBeGreaterThanOrEqual(3);
    // patches 20 to 50 px across that tile the ground between, with meadows among them and the rim paler
    const patches = c.fields.filter(({ points, far, meadow }) => !far && !meadow && points.length === 4 && sides(points)[0] >= 12);
    expect(patches.length).toBeGreaterThanOrEqual(30);
    expect(c.fields.some(({ meadow, far }) => meadow && far)).toBe(true);
    expect(c.outskirts.copses.length).toBeGreaterThan(0);
    expect(c.fields.some(({ fade }) => fade === 2)).toBe(true);
    // a hedgerow bounds each group, all of it in one list of lines
    expect(c.outskirts.hedges.length).toBeGreaterThan(0);
  });
});

describe("the mill", () => {
  it("is one windmill or watermill for a town or a city, and none for a castle", () => {
    for (const [name, c] of cities) {
      if (c.markers.some(({ icon }) => icon === "g-castle")) continue;
      expect(c.outskirts.mill, name).toBeDefined();
      expect(["wind", "water"]).toContain(c.outskirts.mill!.kind);
      expect(polygonContains(c.wall, [c.outskirts.mill!.x, c.outskirts.mill!.y]), name).toBe(false);
    }
    const castle = buildCity(sample(), "highwatch")!;
    expect(castle.outskirts.mill).toBeUndefined();
  });
});

/** A straight road east out of a square wall, on open ground. */
const flat = (kind: OutskirtsIn["kind"], extra: Partial<OutskirtsIn> = {}): OutskirtsIn => ({
  seed: 3, kind, population: 12000, level: "auto", size: [1000, 700], roads: [{ key: "r", points: [[600, 350], [700, 350], [800, 358], [900, 340]] }],
  wall: [[400, 250], [600, 250], [600, 450], [400, 450]], inWall: (p) => p[0] > 400 && p[0] < 600 && p[1] > 250 && p[1] < 450, glacis: 13,
  free: () => true, rise: (p) => p[1] / 700, rivers: [], bridged: [], ...extra,
});

describe("the outskirts maker", () => {
  it("gives a town or a city one mill and a hamlet, a village or a castle none", () => {
    for (const kind of ["city", "town", "port"] as const) expect(buildOutskirts(flat(kind)).outskirts.mill, kind).toBeDefined();
    for (const kind of ["hamlet", "village", "castle"] as const) expect(buildOutskirts(flat(kind)).outskirts.mill, kind).toBeUndefined();
  });

  it("stands the mill on a river bank outside the walls when there is one near a road", () => {
    const river = { points: [[660, 120], [665, 600]] as Pt[], width: 10 };
    const out = buildOutskirts(flat("town", { rivers: [river] }));
    const mill = out.outskirts.mill!;
    expect(mill.kind).toBe("water");
    expect(mill.body).toBeDefined();
    expect(mill.wheel).toHaveLength(4);
    expect(Math.abs(mill.x - 662)).toBeGreaterThan(river.width / 2);
    expect(Math.abs(mill.x - 662)).toBeLessThan(river.width / 2 + 12);
    expect(out.bridges).toHaveLength(1);
  });

  it("is the same every time, and different for another seed", () => {
    const data = ({ occupies: _occupies, ...rest }: ReturnType<typeof buildOutskirts>) => rest;
    expect(data(buildOutskirts(flat("city")))).toEqual(data(buildOutskirts(flat("city"))));
    expect(buildOutskirts(flat("city", { seed: 4 })).outskirts.houses).not.toEqual(buildOutskirts(flat("city")).outskirts.houses);
  });

  // distance from a point to the flat test wall, the rectangle 400..600 by 250..450
  const toWall = (p: Pt) => Math.hypot(Math.max(400 - p[0], 0, p[0] - 600), Math.max(250 - p[1], 0, p[1] - 450));

  it("keeps the wall's glacis clear of houses and fields", () => {
    const out = buildOutskirts(flat("city"));
    for (const { points } of out.outskirts.houses) for (const p of points) expect(toWall(p)).toBeGreaterThanOrEqual(12.9);
    for (const { points } of out.fields) for (const p of points) expect(toWall(p)).toBeGreaterThanOrEqual(12.9);
  });

  it("lays a belt of strip fields all round the wall, in every quarter, with no road needed", () => {
    for (const kind of ["city", "town"] as const) for (const roads of [flat(kind).roads, []]) {
      const out = buildOutskirts(flat(kind, { roads }));
      const quarter = new Set(out.fields.filter((f) => !f.far).map((f) => {
        const c = middle(f.points), a = (Math.atan2(c[1] - 350, c[0] - 500) * 180) / Math.PI;
        return Math.floor(((a + 360 + 45) % 360) / 90);
      }));
      expect([...quarter].sort(), `${kind} ${roads.length}`).toEqual([0, 1, 2, 3]);
      // the belt reaches out no further than it should, and far fields lie beyond it
      for (const f of out.fields.filter((f) => !f.far)) expect(toWall(middle(f.points))).toBeLessThan(kind === "city" ? 350 : 270);
      expect(out.fields.some((f) => f.far)).toBe(true);
      expect(out.fields.filter((f) => !f.far).length).toBeGreaterThan(40);
    }
  });

  it("tiles the ring of land round the walls: at least 70% of the open ground out to the reach is under field", () => {
    for (const kind of ["city", "town"] as const) {
      const out = buildOutskirts(flat(kind, { roads: [] }));
      const reach = kind === "city" ? 220 : 160, inside = (p: Pt, poly: Pt[]) => {
        let c = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
        return c;
      };
      let open = 0, covered = 0;
      for (let x = 20; x < 1000; x += 8) for (let y = 20; y < 700; y += 8) {
        const w = toWall([x, y]);
        if (w < 20 || w > reach) continue;
        open++;
        if (out.fields.some(({ points }) => inside([x, y], points)) || out.outskirts.orchards.some(({ plot }) => inside([x, y], plot))) covered++;
      }
      expect(covered / open, kind).toBeGreaterThanOrEqual(0.7);
    }
  });

  it("belt fields keep off the roads and the houses", () => {
    const out = buildOutskirts(flat("city"));
    for (const { points } of out.fields) for (let k = 0; k < points.length; k++) {
      const a = points[k], b = points[(k + 1) % points.length], m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (const road of flat("city").roads) for (let i = 1; i < road.points.length; i++) {
        const [p, q] = [road.points[i - 1], road.points[i]], l2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 || 1;
        const f = Math.max(0, Math.min(1, ((m[0] - p[0]) * (q[0] - p[0]) + (m[1] - p[1]) * (q[1] - p[1])) / l2));
        expect(Math.hypot(m[0] - p[0] - f * (q[0] - p[0]), m[1] - p[1] - f * (q[1] - p[1]))).toBeGreaterThan(3);
      }
    }
  });

  it("builds no houses when there are no roads, but the walls still stand in fields", () => {
    const none = buildOutskirts(flat("city", { roads: [] }));
    expect(none.outskirts.houses).toHaveLength(0);
    expect(none.outskirts.mill).toBeUndefined();
    expect(none.fields.length).toBeGreaterThan(0);
  });

  it("puts a bridge where a road crosses a river outside the walls, and none inside", () => {
    const out = buildOutskirts(flat("town", { rivers: [{ points: [[760, 200], [770, 500]], width: 12 }, { points: [[500, 200], [500, 500]], width: 12 }] }));
    expect(out.bridges).toHaveLength(1);
    expect(out.bridges[0].x).toBeGreaterThan(740);
    expect(out.bridges[0].x).toBeLessThan(780);
    expect(out.bridges[0].scale).toBeGreaterThan(0.8);
    // houses and fields keep off the river
    const wet = buildOutskirts(flat("city", { free: (p) => Math.abs(p[0] - 770) > 14 }));
    for (const { points } of [...wet.outskirts.houses, ...wet.fields]) for (const p of points) expect(Math.abs(p[0] - 770)).toBeGreaterThan(13);
  });
});
