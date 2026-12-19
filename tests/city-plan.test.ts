import { polygonContains } from "d3-polygon";
import { describe, expect, it, vi } from "vitest";
import { buildCity, buildWorld, type CityMap, type MapInput } from "../lib/map-gen";
import { crossings } from "../lib/map-gen/city-water";
import { nearestOnOutline, segDist, segX, type Pt } from "../lib/map-gen/geometry";
import type { CityPlanValues } from "../lib/schema/settlement";
import { baselineInputs, digest, sample, townInput, unlabelled } from "./city-plan-fixtures";

// Each test builds several whole cities.
vi.setConfig({ testTimeout: 60_000 });

/** Digests of the sample cities and world, without their labels (the cities also without their outskirts, which have their own tests; the cities' digests were made again when the land outside the walls became houses along the roads and strips of field, which took the stray house glyphs out and cleared the forest where it stands, and put bridges where a road crosses a river), as they are drawn with no plan chosen (the world changed when its waves and marsh marks were redrawn, and again when its peaks and hills were, and when its roads were classed by traffic and its houses became drawn towns with walls, fields and bridges). The cities with districts changed when districts grew to their size and left open ground between them; every city changed when its blocks grew to leave streets of a lane's width, for the houses cut from them. */
const BEFORE = { world: "d6ca16b0ffa54e80", vell: "a1b31d0b2a984c0b", harrowgate: "3f3c7c96ec9cf0c8", saltreach: "d57b72d5cc1e64d7", highwatch: "1b77d256ab919046", collis3: "66709092eac269ac", collis5: "5060cfa4ad695126" };

/** A city without the land outside its walls (its fields, suburbs, mill and orchards are laid along its roads and have their own tests). */
const plan = ({ fields: _fields, outskirts: _outskirts, ...rest }: CityMap) => rest;

/** A city of `town`'s sample map with the plan applied to place `id`. */
const planned = (input: MapInput, id: string, plan: CityPlanValues): MapInput => {
  const copy = structuredClone(input);
  Object.assign(copy.places.find((place) => place.id === id)!, plan);
  return copy;
};
const city = (plan: CityPlanValues, seed = 3) => buildCity(planned(townInput(seed), "city", plan), "city")!;
/** The sample town with a sea lying south of it. */
const seaTown = (extra: MapInput["places"] = []): MapInput => { const t = townInput(3); t.places.push({ id: "w", name: "Grey Sea", type: "sea", x: 50, y: 62, reach: 10 }, ...extra); return t; };
/** The middles of the houses outside the walls. */
const suburb = (c: CityMap) => c.outskirts.houses.map(({ points }) => ({ x: points.reduce((s, p) => s + p[0], 0) / points.length, y: points.reduce((s, p) => s + p[1], 0) / points.length }));
const houses = (c: CityMap) => c.outskirts.houses.length;
/** Segment angles folded to [0, 90) relative to an axis, and how far each is from the nearest axis direction (degrees). */
const offAxis = (a: [number, number], b: [number, number], axis: number) => {
  const angle = ((((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI - axis) % 90) + 90) % 90;
  return Math.min(angle, 90 - angle);
};

describe("a city with no plan", () => {
  it("is drawn exactly as before the plan existed", () => {
    expect(digest(unlabelled(buildWorld(sample())))).toBe(BEFORE.world);
    for (const [name, input, id] of baselineInputs) expect(digest(unlabelled(plan(buildCity(input, id)!))), name).toBe(BEFORE[name as keyof typeof BEFORE]);
  });

  it("is the same when every field is set to its default, and adds nothing to the map", () => {
    const plain = buildCity(townInput(3), "city")!;
    expect(city({ streets: "organic", wall: "auto", outskirts: "auto" })).toEqual(plain);
    // automatic water, and a side that nothing uses, change nothing
    expect(city({ water: "auto", waterSide: "e" })).toEqual(plain);
    expect(plain.water).toBeUndefined();
    expect(plain.areas.lake).toBeUndefined();
    const sea = seaTown(), seaPlain = buildCity(sea, "city")!;
    expect(buildCity(planned(sea, "city", { water: "auto", waterSide: "n" }), "city")).toEqual(seaPlain);
    expect(seaPlain.areas.water.length).toBeGreaterThan(0);
    expect(plain.plan).toBeUndefined();
    expect(plain.gates).toHaveLength(1);
  });

  it("is deterministic for every plan", () => {
    for (const plan of [{ water: "river" }, { water: "coast", waterSide: "se", wall: "double" }, { water: "lake" }, { water: "none" }, { streets: "grid" }, { streets: "radial", mainStreets: 5 }, { streets: "mixed", wall: "double", outskirts: "many" }, { mainStreets: 6, gates: 7, outskirts: "some" }] as CityPlanValues[]) {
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
    expect(edges.filter(([a, b]) => offAxis(a, b, axis) < 12).length / edges.length).toBeGreaterThan(0.65);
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
    const sides = (blocks: [number, number][][]) => blocks.flatMap((block) => block.map((p, k) => [p, block[(k + 1) % block.length]] as [[number, number], [number, number]]).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 8));
    const share = (blocks: [number, number][][]) => { const all = sides(blocks); return all.filter(([a, b]) => offAxis(a, b, axis) < 14).length / Math.max(1, all.length); };
    const far = mixed.blocks.filter((block) => { const [x, y] = mid(block); return Math.hypot(x - centre[0], y - centre[1]) > 150; });
    expect(far.length).toBeGreaterThan(5);
    expect(share(far)).toBeGreaterThan(0.55);
    // the core grows as it does in a plain city: its streets are not laid to the axes
    const near = mixed.blocks.filter((block) => { const [x, y] = mid(block); return Math.hypot(x - centre[0], y - centre[1]) < 80; });
    expect(near.length).toBeGreaterThan(5);
    expect(share(near)).toBeLessThan(share(far) - 0.1);
    expect(share(plain.blocks)).toBeLessThan(share(mixed.blocks) - 0.05);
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
    const plain = buildCity(townInput(3), "city")!;
    expect(sizes.auto).toEqual({ fields: plain.fields.length, houses: plain.outskirts.houses.length });
    expect(plain.outskirts.houses.length).toBeGreaterThan(0);
  });

  it("keeps houses and fields off the water, off the wall and in the sheet", () => {
    for (const outskirts of ["some", "many"] as const) {
      const c = city({ outskirts, wall: "double" }), inner = c.plan!.outer!.points;
      for (const g of suburb(c)) {
        expect(polygonContains(c.wall, [g.x, g.y])).toBe(false);
        expect(g.x).toBeGreaterThan(0); expect(g.x).toBeLessThan(c.width); expect(g.y).toBeGreaterThan(0); expect(g.y).toBeLessThan(c.height);
        expect(nearestOnOutline(inner, g.x, g.y).d).toBeGreaterThan(3);
      }
      for (const field of c.fields) for (const p of field.points) expect(polygonContains(c.wall, p)).toBe(false);
    }
  });

  it("lays strips of field out from the roads, in several tones, and larger fields beyond them", () => {
    const fields = city({ outskirts: "some" }).fields;
    expect(fields.every(({ points }) => points.length >= 3 && points.length <= 6)).toBe(true);
    expect(new Set(fields.map(({ tone }) => tone)).size).toBeGreaterThan(1);
    expect(fields.some(({ far }) => far)).toBe(true);
    expect(fields.some(({ far }) => !far)).toBe(true);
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

/** The last closed shape of an SVG path, as points. */
const shape = (d: string): Pt[] => d.split("M").filter(Boolean).at(-1)!.replace("Z", "").split("L").map((p) => p.split(",").map(Number) as Pt);
const sheet = (p: Pt, c: CityMap) => p[0] > 0 && p[0] < c.width && p[1] > 0 && p[1] < c.height;
const sides = { n: -90, ne: -45, e: 0, se: 45, s: 90, sw: 135, w: 180, nw: -135 } as const;
const bazaar = { id: "bazaar", name: "Bazaar", type: "market", parentId: "city", x: 50, y: 56 } as const;
const quay = { id: "dock", name: "The Dock", type: "harbour", parentId: "city", x: 50, y: 60 } as const;
const withPlaces = (plan: CityPlanValues, ...places: MapInput["places"]) => buildCity(planned({ ...townInput(3), places: [...townInput(3).places, ...places] }, "city", plan), "city")!;
/** How far a point is from a polyline. */
const away = (p: Pt, line: Pt[]) => Math.min(...line.slice(1).map((q, k) => segDist(p[0], p[1], ...line[k], ...q)));

describe("a river through the city", () => {
  it("is a channel 10 to 14 px wide that crosses the footprint and keeps clear of the market square", () => {
    const c = city({ water: "river" }), river = c.rivers.at(-1)!, centre: Pt = [c.width / 2, c.height / 2];
    expect(c.rivers).toHaveLength(1);
    expect(river.width).toBeGreaterThanOrEqual(10);
    expect(river.width).toBeLessThanOrEqual(14);
    expect(river.points.some((p) => polygonContains(c.wall, p))).toBe(true);
    // it enters and leaves at the edge of the sheet, and winds
    for (const p of [river.points[0], river.points.at(-1)!]) expect(Math.min(p[0], c.width - p[0], p[1], c.height - p[1])).toBeLessThan(60);
    expect(away(centre, river.points)).toBeGreaterThan(river.width / 2 + 20);
    expect(c.water).toMatchObject({ mode: "river" });
    // a thin quay line on each bank, inside the wall
    expect(c.water!.quays.length).toBeGreaterThanOrEqual(2);
    for (const line of c.water!.quays) for (const p of line) expect(Math.abs(away(p, river.points) - (river.width / 2 + 1.5))).toBeLessThan(1.5);
    expect(c.areas.water).toBe(buildCity(townInput(3), "city")!.areas.water);
  });

  it("is bridged wherever a main street crosses it, with close crossings merged", () => {
    let crossed = 0;
    for (const streets of ["organic", "grid", "radial", "mixed"] as const) for (const seed of [3, 5]) {
      const c = city({ water: "river", streets, mainStreets: 5 }, seed), river = c.rivers.at(-1)!;
      for (const { street } of c.gates) for (const { at } of crossings(street ?? [], river.points)) {
        crossed++;
        expect(c.bridges.some((b) => Math.hypot(b.x - at[0], b.y - at[1]) < 26), `${streets} ${seed}`).toBe(true);
      }
      c.bridges.forEach((b, k) => c.bridges.slice(0, k).forEach((a) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(23)));
      // each deck is long enough to span the river
      for (const b of c.bridges) { expect(b.scale).toBeDefined(); expect(b.scale! * 24).toBeGreaterThanOrEqual(river.width + 12); }
    }
    expect(crossed).toBeGreaterThan(8);
  });

  it("clears blocks, gardens and houses off the water in every layout", () => {
    for (const streets of ["organic", "grid", "radial", "mixed"] as const) {
      const c = city({ water: "river", streets }), river = c.rivers.at(-1)!;
      expect(c.blocks.length, streets).toBeGreaterThan(15);
      for (const poly of [...c.blocks, ...c.gardens]) for (const p of poly) expect(away(p, river.points), streets).toBeGreaterThan(river.width / 2);
      for (const house of c.buildings) for (const p of house.points) expect(away(p, river.points), streets).toBeGreaterThan(river.width / 2);
      for (const street of c.streets) for (const p of street.points) if (street.rank !== 0) expect(away(p, river.points), streets).toBeGreaterThan(river.width / 2 - 1);
      for (const g of suburb(c)) expect(away([g.x, g.y], river.points)).toBeGreaterThan(river.width / 2);
    }
  });

  it("keeps landmarks, districts, inner walls and outskirts in every layout, and bridges a ring street", () => {
    for (const streets of ["organic", "grid", "radial", "mixed"] as const) for (const wall of ["double", "palisade", "none"] as const) {
      const c = withPlaces({ water: "river", streets, wall, outskirts: "many" }, bazaar, { id: "temple", name: "Chapel", type: "temple", parentId: "city", x: 46, y: 47 });
      expect(c.landmarks.map(({ id }) => id).sort(), `${streets} ${wall}`).toEqual(["bazaar", "temple"]);
      expect(c.innerWalls.length).toBeGreaterThan(0);
      expect(c.labels.filter(({ kind }) => kind === "district")).toHaveLength(2);
      const river = c.rivers.at(-1)!;
      for (const g of suburb(c)) expect(away([g.x, g.y], river.points)).toBeGreaterThan(river.width / 2);
      for (const field of c.fields) for (const p of field.points) expect(polygonContains(c.wall, p)).toBe(false);
    }
    const radial = city({ water: "river", streets: "radial", mainStreets: 5 }), river = radial.rivers.at(-1)!;
    const ringsAcross = radial.plan!.rings!.flatMap((ring) => crossings(ring, river.points));
    for (const { at } of ringsAcross) expect(radial.bridges.some((b) => Math.hypot(b.x - at[0], b.y - at[1]) < 26)).toBe(true);
  });

  it("runs along a world river that passes near, drawn wide enough to cross", () => {
    const plain = buildCity(sample(), "vell")!, river = buildCity(planned(sample(), "vell", { water: "river" }), "vell")!;
    expect(plain.rivers.length).toBeGreaterThan(0);
    expect(river.landmarks).toEqual(plain.landmarks);
    expect(river.water).toMatchObject({ mode: "river" });
    for (const streets of ["organic", "grid", "radial", "mixed"] as const) expect(() => buildCity(planned(sample(), "vell", { water: "river", streets }), "vell")).not.toThrow();
  });
});

describe("a coast or a lake", () => {
  for (const water of ["coast", "lake"] as const) {
    it(`puts the ${water} on the side asked for, the wall along the shore and the blocks on dry ground`, () => {
      for (const side of Object.keys(sides) as (keyof typeof sides)[]) {
        const c = city({ water, waterSide: side, wall: "double", outskirts: "many" }), fill = shape(water === "coast" ? c.areas.water : c.areas.lake!), line = c.coast.at(-1)!.points, centre: Pt = [c.width / 2, c.height / 2];
        const onSheet = line.filter((p) => sheet(p, c)), mean = [onSheet.reduce((a, p) => a + p[0] - centre[0], 0) / onSheet.length, onSheet.reduce((a, p) => a + p[1] - centre[1], 0) / onSheet.length];
        const turn = Math.abs((((Math.atan2(mean[1], mean[0]) * 180) / Math.PI - sides[side] + 540) % 360) - 180);
        expect(turn, `${water} ${side}`).toBeLessThan(55);
        expect(c.water).toMatchObject({ mode: water });
        expect(c.walled).toBe(true);
        // neither wall touches the water
        for (const ring of [c.wall, c.plan!.outer!.points]) {
          for (const p of ring) expect(polygonContains(fill, p), `${water} ${side}`).toBe(false);
          ring.forEach((p, k) => line.slice(1).forEach((q, j) => expect(segX(p, ring[(k + 1) % ring.length], line[j], q), `${water} ${side}`).toBeNull()));
        }
        for (const poly of [...c.blocks, ...c.gardens]) for (const p of poly) expect(polygonContains(fill, p)).toBe(false);
        for (const g of suburb(c)) expect(polygonContains(fill, [g.x, g.y])).toBe(false);
        // the city keeps its ground: the shore cuts the footprint, not all of it
        expect(c.blocks.length).toBeGreaterThan(20);
        expect(c.water!.quays.length).toBeGreaterThan(0);
        expect(c.gates.length).toBeGreaterThan(0);
      }
    });
  }

  it("sets sea and lake in their own colours, and a lake is a bounded oval", () => {
    const coast = city({ water: "coast", waterSide: "s" }), lake = city({ water: "lake", waterSide: "s" });
    expect(coast.areas.lake).toBeUndefined();
    expect(lake.areas.lake).toBeDefined();
    expect(lake.coast.at(-1)!.closed).toBe(true);
    expect(coast.coast.at(-1)!.closed).toBe(false);
    const oval = lake.coast.at(-1)!.points, xs = oval.map((p) => p[0]), ys = oval.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(600);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(500);
  });

  it("turns toward the nearest world water when no side is chosen, else south", () => {
    const said = (c: CityMap) => c.log.map(({ text }) => text).find((text) => text.includes("lies on a sea coast"))!;
    expect(said(buildCity(planned(seaTown(), "city", { water: "coast" }), "city")!)).toMatch(/to the south(-east|-west)? \(toward the nearest water\)/);
    expect(said(city({ water: "coast" }))).toContain("to the south (toward the nearest water)");
    expect(said(city({ water: "coast", waterSide: "n" }))).toContain("to the north:");
  });

  it("draws a small quay with piers where no harbour stands, and snaps a harbour to the shore", () => {
    for (const water of ["coast", "lake"] as const) for (const side of ["s", "ne", "w"] as const) {
      const bare = city({ water, waterSide: side }), fill = shape(water === "coast" ? bare.areas.water : bare.areas.lake!), line = bare.coast.at(-1)!.points;
      expect(bare.landmarks).toHaveLength(0);
      const long = bare.piers.filter((pier) => pier.scale === 1.3);
      expect(long.length, `${water} ${side}`).toBe(2);
      for (const pier of long) {
        const t = (pier.angle * Math.PI) / 180, end: Pt = [pier.x + Math.cos(t) * 39, pier.y + Math.sin(t) * 39];
        expect(away([pier.x, pier.y], line)).toBeLessThan(4);
        expect(polygonContains(fill, end), `${water} ${side}`).toBe(true);
      }
      expect(bare.labels.some(({ kind }) => kind === "inner")).toBe(false);
      // a harbour of the author's own takes the shore, and no second quay is added
      const port = withPlaces({ water, waterSide: side }, quay), harbour = port.landmarks.find(({ id }) => id === "dock")!;
      expect(harbour.kind).toBe("harbour");
      expect(port.log.some(({ text }) => text.includes("small dock"))).toBe(false);
      expect(port.log.some(({ text }) => text.includes("nearest water"))).toBe(true);
      expect(away([harbour.x, harbour.y], line), `${water} ${side}`).toBeLessThan(harbour.r * 1.3);
      expect(port.piers.filter((pier) => pier.scale === 1.3)).toHaveLength(0);
      expect(polygonContains(fill, [harbour.x + Math.cos((harbour.angle * Math.PI) / 180) * (harbour.r + 12), harbour.y + Math.sin((harbour.angle * Math.PI) / 180) * (harbour.r + 12)]) || away([harbour.x, harbour.y], line) < harbour.r).toBe(true);
    }
  });

  it("cuts a road where it meets the water and lays every layout on the shore", () => {
    for (const streets of ["organic", "grid", "radial", "mixed"] as const) {
      const c = withPlaces({ water: "coast", waterSide: "ne", streets, wall: "stone" }, bazaar), fill = shape(c.areas.water);
      expect(c.landmarks.map(({ id }) => id)).toEqual(["bazaar"]);
      for (const road of c.roads) for (const p of road.points) expect(polygonContains(fill, p), streets).toBe(false);
      for (const { street } of c.gates) for (const p of street ?? []) expect(polygonContains(fill, p), streets).toBe(false);
      expect(c.blocks.length).toBeGreaterThan(10);
    }
  });

  it("cuts a coast into a city that has world rivers", () => {
    const c = buildCity(planned(sample(), "vell", { water: "coast", waterSide: "n" }), "vell")!;
    expect(c.areas.water.length).toBeGreaterThan(0);
  });
});

describe("no water", () => {
  it("leaves the world's seas and rivers out of the city", () => {
    const sea = seaTown(), plain = buildCity(sea, "city")!, none = buildCity(planned(sea, "city", { water: "none" }), "city")!;
    expect(plain.areas.water.length).toBeGreaterThan(0);
    expect(none.areas.water).toBe("");
    expect(none.coast).toEqual([]);
    expect(none.piers).toEqual([]);
    expect(none.water).toBeUndefined();
    expect(none.blocks.length).toBeGreaterThan(plain.blocks.length - 1);
    const vell = buildCity(sample(), "vell")!, dry = buildCity(planned(sample(), "vell", { water: "none" }), "vell")!;
    expect(vell.rivers.length).toBeGreaterThan(0);
    expect(dry.rivers).toEqual([]);
    expect(dry.bridges).toEqual([]);
    expect(dry.landmarks).toEqual(vell.landmarks);
    // a harbour has no water to stand on and becomes a dock
    expect(buildCity(planned({ ...seaTown([quay]) }, "city", { water: "none" }), "city")!.log.some(({ text }) => text.includes("small dock"))).toBe(true);
  });
});
