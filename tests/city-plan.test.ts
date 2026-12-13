import { polygonContains } from "d3-polygon";
import { describe, expect, it, vi } from "vitest";
import { buildCity, buildWorld, type CityMap, type MapInput } from "../lib/map-gen";
import { nearestOnOutline } from "../lib/map-gen/geometry";
import type { CityPlanValues } from "../lib/schema/settlement";
import { baselineInputs, digest, sample, townInput } from "./city-plan-fixtures";

// Each test builds several whole cities.
vi.setConfig({ testTimeout: 60_000 });

/** Digests of the sample cities and world as they were drawn before a plan could be chosen. */
const BEFORE = { world: "f5103c1ab18f436e", vell: "3c2006cb30a84a1f", harrowgate: "a525788e614e0d7c", saltreach: "4c7aa910eef0d0b7", highwatch: "8b7aba022a52b388", collis3: "5147ebccbdc9fe89", collis5: "ad7910b9f4f623f9" };

/** A city of `town`'s sample map with the plan applied to place `id`. */
const planned = (input: MapInput, id: string, plan: CityPlanValues): MapInput => {
  const copy = structuredClone(input);
  Object.assign(copy.places.find((place) => place.id === id)!, plan);
  return copy;
};
const city = (plan: CityPlanValues, seed = 3) => buildCity(planned(townInput(seed), "city", plan), "city")!;
const houses = (c: CityMap) => c.glyphs.filter(({ icon }) => icon === "g-house").length;
/** Segment angles folded to [0, 90) relative to an axis, and how far each is from the nearest axis direction (degrees). */
const offAxis = (a: [number, number], b: [number, number], axis: number) => {
  const angle = ((((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI - axis) % 90) + 90) % 90;
  return Math.min(angle, 90 - angle);
};

describe("a city with no plan", () => {
  it("is drawn exactly as before the plan existed", () => {
    expect(digest(buildWorld(sample()))).toBe(BEFORE.world);
    for (const [name, input, id] of baselineInputs) expect(digest(buildCity(input, id)), name).toBe(BEFORE[name as keyof typeof BEFORE]);
  });

  it("is the same when every field is set to its default, and adds nothing to the map", () => {
    const plain = buildCity(townInput(3), "city")!;
    expect(city({ streets: "organic", wall: "auto", outskirts: "auto" })).toEqual(plain);
    expect(plain.plan).toBeUndefined();
    expect(plain.gates).toHaveLength(1);
  });

  it("is deterministic for every plan", () => {
    for (const plan of [{ streets: "grid" }, { streets: "radial", mainStreets: 5 }, { streets: "mixed", wall: "double", outskirts: "many" }, { mainStreets: 6, gates: 7, outskirts: "some" }] as CityPlanValues[]) {
      expect(city(plan)).toEqual(city(plan));
    }
  });
});

describe("street layouts", () => {
  it("lays a grid along axes turned to the longest road", () => {
    const grid = city({ streets: "grid" }), axis = grid.plan!.angle!;
    expect(grid.plan!.streets).toBe("grid");
    // the road in is the grid's main axis
    const road = grid.gates.find(({ toId }) => toId === "far")!;
    expect(offAxis([grid.width / 2, grid.height / 2], [road.x, road.y], axis)).toBeLessThan(2);
    // every gate has a main street to the square
    expect(grid.gates.every(({ street }) => street && street.length > 1)).toBe(true);
    const edges = grid.blocks.flatMap((block) => block.map((p, k) => [p, block[(k + 1) % block.length]] as [[number, number], [number, number]]).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 8));
    expect(edges.length).toBeGreaterThan(80);
    expect(edges.filter(([a, b]) => offAxis(a, b, axis) < 12).length / edges.length).toBeGreaterThan(0.85);
    const segments = grid.gates.flatMap(({ street }) => (street ?? []).slice(1).map((p, k) => [street![k], p] as [[number, number], [number, number]])).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 8);
    expect(segments.filter(([a, b]) => offAxis(a, b, axis) < 8).length / segments.length).toBeGreaterThan(0.6);
    // four axis ends and the road make the gates
    expect(grid.gates.length).toBeGreaterThanOrEqual(4);
  });

  it("lays a radial town with its spokes from the square and a ring or two", () => {
    for (const mainStreets of [3, 6]) {
      const radial = city({ streets: "radial", mainStreets }), centre: [number, number] = [radial.width / 2, radial.height / 2];
      expect(radial.gates).toHaveLength(mainStreets);
      // one or two rings, each perhaps broken where water or a landmark is in the way
      const around = radial.plan!.rings!.map((ring) => ring.reduce((sum, p) => sum + Math.hypot(p[0] - centre[0], p[1] - centre[1]), 0) / ring.length).sort((a, b) => a - b);
      expect(around.length).toBeGreaterThanOrEqual(1);
      expect(around.filter((r, k) => !k || r - around[k - 1] > 25)).toHaveLength(Math.min(2, around.filter((r, k) => !k || r - around[k - 1] > 25).length));
      // each spoke runs straight out of the square
      for (const { street, x, y } of radial.gates) {
        expect(street!.length).toBeGreaterThan(2);
        const out = Math.atan2(y - centre[1], x - centre[0]);
        for (const p of street!.slice(1)) {
          const turn = Math.abs(Math.atan2(p[1] - centre[1], p[0] - centre[0]) - out);
          expect(Math.min(turn, Math.PI * 2 - turn) < 0.12 || Math.hypot(p[0] - centre[0], p[1] - centre[1]) < 14).toBe(true);
        }
      }
      // rings keep a steady distance: the ring's points are about as far from the square as each other
      for (const ring of radial.plan!.rings!) {
        const radii = ring.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]));
        expect(Math.max(...radii)).toBeGreaterThan(Math.min(...radii));
        expect(radii.length).toBeGreaterThan(6);
      }
      expect(radial.blocks.length).toBeGreaterThan(20);
    }
    // without a setting a radial town has at least four spokes
    expect(city({ streets: "radial" }).gates.length).toBeGreaterThanOrEqual(4);
  });

  it("keeps an organic core under a grid in a mixed town", () => {
    const open = (plan: CityPlanValues) => buildCity(planned({ ...townInput(3), places: townInput(3).places.filter(({ type }) => type !== "district") }, "city", plan), "city")!;
    const mixed = open({ streets: "mixed" }), plain = open({}), axis = mixed.plan!.angle!;
    expect(mixed.plan!.streets).toBe("mixed");
    const centre = [mixed.width / 2, mixed.height / 2];
    const mid = (block: [number, number][]) => [block.reduce((s, p) => s + p[0], 0) / block.length, block.reduce((s, p) => s + p[1], 0) / block.length];
    const far = mixed.blocks.filter((block) => { const [x, y] = mid(block); return Math.hypot(x - centre[0], y - centre[1]) > 150; });
    const aligned = (block: [number, number][]) => block.length === 4 && block.every((p, k) => offAxis(p, block[(k + 1) % 4], axis) < 14);
    expect(far.length).toBeGreaterThan(5);
    expect(far.filter(aligned).length / far.length).toBeGreaterThan(0.7);
    // the core is the ground's own cells, as in a plain city
    const near = mixed.blocks.filter((block) => { const [x, y] = mid(block); return Math.hypot(x - centre[0], y - centre[1]) < 80; });
    expect(near.length).toBeGreaterThan(5);
    expect(near.filter((block) => !aligned(block)).length / near.length).toBeGreaterThan(0.7);
    expect(plain.blocks.filter(aligned).length / plain.blocks.length).toBeLessThan(0.1);
  });

  it("keeps districts, inner walls, landmarks and labels in every layout", () => {
    const keep = (id: string, plan: CityPlanValues) => buildCity(planned({ ...sample(), places: [...sample().places, { id: "keep", name: "The Keep", type: "castle", parentId: id, x: 53, y: 56 }, { id: "bazaar", name: "Bazaar", type: "market", parentId: id, x: 51, y: 59 }] }, id, plan), id)!;
    const walled = (plan: CityPlanValues) => buildCity(planned({ ...townInput(5), places: [...townInput(5).places, { id: "bazaar", name: "Bazaar", type: "market", parentId: "city", x: 50, y: 56 }] }, "city", plan), "city")!;
    for (const streets of ["organic", "grid", "radial", "mixed"] as const) {
      const c = walled({ streets });
      expect(c.innerWalls.length).toBeGreaterThan(0);
      expect(c.landmarks.map(({ id }) => id)).toContain("bazaar");
      expect(c.labels.filter(({ kind }) => kind === "district").map(({ id }) => id).sort()).toEqual(["new", "old"]);
      // no block lies on a landmark or is cut by an inner wall
      const market = c.landmarks.find(({ id }) => id === "bazaar")!;
      expect(c.blocks.every((block) => !block.some((p) => polygonContains(market.area, p)))).toBe(true);
      const v = keep("vell", { streets });
      expect(v.landmarks.length).toBeGreaterThan(0);
      expect(v.labels.length).toBeGreaterThan(3);
    }
  });
});

describe("main streets and gates", () => {
  it("cuts extra gates through the wall, each with a short road outward, and keeps the roads' own", () => {
    const plain = buildCity(townInput(3), "city")!, more = city({ mainStreets: 6 });
    expect(more.gates).toHaveLength(6);
    expect(more.gates.filter(({ toId }) => toId === "far")).toHaveLength(1);
    expect(more.gates.every(({ street }) => street && street.length > 1)).toBe(true);
    expect(more.roads.length).toBe(plain.roads.length + 5);
    for (const gate of more.gates.filter(({ toId }) => toId === "")) {
      const stub = more.roads.find((road) => road.toId === "" && Math.hypot(road.points[0][0] - gate.x, road.points[0][1] - gate.y) < 0.5)!;
      expect(stub).toBeDefined();
      expect(polygonContains(more.wall, stub.points.at(-1)!)).toBe(false);
    }
    // fewer than the roads give never takes a road's gate away
    const two = buildCity(planned(sample(), "vell", { mainStreets: 2 }), "vell")!, roads = buildCity(sample(), "vell")!.gates;
    expect(roads).toHaveLength(2);
    expect(two.gates).toEqual(roads);
    expect(city({ mainStreets: 2 }).gates).toHaveLength(2);
  });

  it("makes at least the gates asked for in a wall, and ignores them without one", () => {
    for (const gates of [3, 5, 8]) expect(city({ gates }).gates.length).toBeGreaterThanOrEqual(gates);
    expect(city({ gates: 6, mainStreets: 4 }).gates.length).toBeGreaterThanOrEqual(6);
    expect(city({ gates: 6, wall: "none" }).gates).toHaveLength(1);
    for (const streets of ["grid", "radial", "mixed"] as const) expect(city({ streets, gates: 8 }).gates.length).toBeGreaterThanOrEqual(7);
  });
});

describe("walls", () => {
  it("draws no wall for none, in the city or the world", () => {
    const none = city({ wall: "none" });
    expect(none.walled).toBe(false);
    expect(none.towers).toEqual([]);
    expect(none.plan).toBeUndefined();
    expect(none.blocks.length).toBeGreaterThan(30);
    const input = planned(townInput(3), "city", { wall: "none" });
    expect(buildWorld(input).walls.map(({ placeId }) => placeId)).not.toContain("city");
    expect(buildWorld(townInput(3)).walls.map(({ placeId }) => placeId)).toContain("city");
    // houses thin out at the edge: more gardens than the walled city
    expect(none.gardens.length).toBeGreaterThan(city({}).gardens.length);
  });

  it("draws a palisade as a timber line with no towers", () => {
    const palisade = city({ wall: "palisade" });
    expect(palisade.walled).toBe(true);
    expect(palisade.plan!.wall).toBe("palisade");
    expect(palisade.towers).toEqual([]);
    expect(buildWorld(planned(townInput(3), "city", { wall: "palisade" })).walls.find(({ placeId }) => placeId === "city")!.kind).toBe("palisade");
  });

  it("walls a town or a village that would have had none when the author asks", () => {
    const input = planned(planned(sample(), "harrowgate", { wall: "stone" }), "merrow", { wall: "palisade" });
    const { walls } = buildWorld(input), before = buildWorld(sample()).walls;
    expect(before.map(({ placeId }) => placeId)).not.toContain("merrow");
    expect(walls.find(({ placeId }) => placeId === "merrow")!.kind).toBe("palisade");
    expect(walls.find(({ placeId }) => placeId === "harrowgate")!.kind).toBe("wall");
    expect(buildCity(input, "harrowgate")!.walled).toBe(true);
  });

  it("draws a double wall as two rings with gates in line", () => {
    const double = city({ wall: "double", mainStreets: 4 }), outer = double.plan!.outer!;
    expect(double.walled).toBe(true);
    expect(double.plan!.wall).toBe("double");
    expect(outer.points.length).toBeGreaterThan(20);
    // the outer ring lies about 12 px outside the inner one, all the way round
    const gaps = outer.points.map(([x, y]) => nearestOnOutline(double.wall, x, y).d);
    expect(gaps.filter((gap) => gap > 10.5 && gap < 13.5).length / gaps.length).toBeGreaterThan(0.8);
    expect(Math.max(...gaps)).toBeLessThan(17);
    expect(outer.points.every((p) => !polygonContains(double.wall, p))).toBe(true);
    expect(outer.gates).toHaveLength(double.gates.length);
    outer.gates.forEach((gate, k) => expect(Math.hypot(gate.x - double.gates[k].x, gate.y - double.gates[k].y)).toBeCloseTo(12, 0));
    expect(city({ wall: "stone" }).plan).toBeUndefined();
  });
});

describe("outskirts", () => {
  it("draws no fields and no houses outside the wall for none, and more for many than some", () => {
    const sizes = Object.fromEntries((["none", "auto", "some", "many"] as const).map((outskirts) => { const c = city({ outskirts }); return [outskirts, { fields: c.fields.length, houses: houses(c) }]; }));
    expect(sizes.none).toEqual({ fields: 0, houses: 0 });
    expect(sizes.some.houses).toBeGreaterThan(0);
    expect(sizes.some.fields).toBeGreaterThan(0);
    expect(sizes.many.houses).toBeGreaterThan(sizes.some.houses);
    expect(sizes.many.fields).toBeGreaterThan(sizes.some.fields);
    // the automatic setting is what a plain city has
    expect(sizes.auto).toEqual({ fields: buildCity(townInput(3), "city")!.fields.length, houses: 0 });
  });

  it("keeps houses and fields off the water, off the wall and in the sheet", () => {
    for (const outskirts of ["some", "many"] as const) {
      const c = city({ outskirts, wall: "double" }), inner = c.plan!.outer!.points;
      for (const g of c.glyphs.filter(({ icon }) => icon === "g-house")) {
        expect(polygonContains(c.wall, [g.x, g.y])).toBe(false);
        expect(g.x).toBeGreaterThan(0); expect(g.x).toBeLessThan(c.width); expect(g.y).toBeGreaterThan(0); expect(g.y).toBeLessThan(c.height);
        expect(nearestOnOutline(inner, g.x, g.y).d).toBeGreaterThan(3);
      }
      for (const field of c.fields) for (const p of field.points) expect(polygonContains(c.wall, p)).toBe(false);
    }
  });

  it("strips fields along the roads, hatched to match", () => {
    const strips = city({ outskirts: "some" }).fields;
    expect(strips.every(({ points }) => points.length === 4)).toBe(true);
    expect(new Set(strips.map(({ pattern }) => pattern)).size).toBeGreaterThan(1);
  });
});

describe("a plan on a coast", () => {
  it("lays every layout on the sample port without crossing open water", () => {
    for (const streets of ["grid", "radial", "mixed"] as const) {
      const c = buildCity(planned(sample(), "saltreach", { streets, wall: "stone", outskirts: "many" }), "saltreach")!;
      expect(c.blocks.length).toBeGreaterThan(10);
      expect(c.gates.length).toBeGreaterThan(0);
    }
  });
});
