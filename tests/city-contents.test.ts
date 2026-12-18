import { describe, expect, it, vi } from "vitest";
import { allowedArea, buildCity, buildWorld, clampInto, toCity, type CityMap, type MapInput, type MapPlace } from "../lib/map-gen";
import { segX, type Pt } from "../lib/map-gen/geometry";
import { districtWall } from "../lib/map-gen/inner-wall";
import { cheapest, makeMesh } from "../lib/map-gen/mesh";
import { solveWorld } from "../lib/map-gen/world";
import { digest, townInput, unlabelled } from "./city-plan-fixtures";

// Each test builds several whole cities.
vi.setConfig({ testTimeout: 60_000 });

/** Collis Regis with one district, Old Town, put at (50.1, 50): east of the market square, 76 px away in the city's view. */
const town = (district: Partial<MapPlace> = {}, extra: Partial<MapPlace>[] = [], keepNew = false): MapInput => {
  const input = townInput(3);
  if (!keepNew) input.places = input.places.filter(({ id }) => id !== "new");
  Object.assign(input.places.find(({ id }) => id === "old")!, { x: 50.1, y: 50, conditions: undefined, ...district });
  input.places.push(...extra.map((place) => ({ type: "building", parentId: "old", ...place }) as MapPlace));
  return input;
};
/** A place's spot in the city's view, in px. */
const spot = (city: CityMap, x: number, y: number): Pt => { const [px, py] = toCity(city, x, y); return [px * 10, py * 7]; };
/** How many times the line from a to b crosses the walls of a district: even when both stand on the same side. */
const crossings = (city: CityMap, id: string, a: Pt, b: Pt) => city.innerWalls.filter((wall) => wall.id === id)
  .reduce((sum, { points, closed }) => sum + points.filter((p, i) => (closed || i < points.length - 1) && segX(a, b, p, points[(i + 1) % points.length])).length, 0);
/** Size in the city view's units of 10 px, as a reach in percent of the map's width at the zoom the city is drawn at. */
const reachOf = (size: number) => +(size / buildCity(town(), "city")!.zoom).toFixed(6);

describe("a district's size and shape", () => {
  it("is not there until it is set: the city is drawn as before", () => {
    const plain = buildCity(town({ walled: true }), "city")!;
    expect(buildCity(town({ walled: true, reach: undefined, blobs: undefined }), "city")).toEqual(plain);
    expect(plain.log.some(({ text }) => /reaches out|grew/.test(text))).toBe(false);
  });

  it("claims ground inside its reach and blobs, walled or not", () => {
    for (const walled of [false, true]) {
      const plain = buildCity(town({ walled }, [], true), "city")!;
      const sized = buildCity(town({ walled, reach: reachOf(25) }, [], true), "city")!;
      const blobbed = buildCity(town({ walled, blobs: [{ x: 49.6, y: 50.2, reach: reachOf(15) }] }, [], true), "city")!;
      // the ground a district claims shows in its tint rings (the streets no longer follow it unless it is walled)
      const digests = [plain, sized, blobbed].map((city) => digest([unlabelled(city), city.districts.map(({ id, rings }) => [id, rings])]));
      expect(new Set(digests).size, walled ? "walled" : "unwalled").toBe(3);
      expect(buildCity(town({ walled, reach: reachOf(25) }, [], true), "city")).toEqual(sized);
    }
    // the wall follows what the size claims: the larger the size, the further it reaches
    const wall = (city: CityMap) => city.innerWalls.filter(({ id }) => id === "old").flatMap(({ points }) => points);
    const left = (city: CityMap) => Math.min(...wall(city).map(([x]) => x));
    expect(left(buildCity(town({ walled: true, reach: reachOf(14) }), "city")!)).toBeLessThan(left(buildCity(town({ walled: true, reach: reachOf(7) }), "city")!) - 20);
  });

  it("goes to the nearer seed where two districts claim the same ground", () => {
    const input = town({ walled: true, reach: reachOf(25) }, [], true);
    Object.assign(input.places.find(({ id }) => id === "new")!, { x: 49.7, y: 50, walled: true, reach: reachOf(25) });
    const city = buildCity(input, "city")!;
    const [a, b] = ["old", "new"].map((id) => city.innerWalls.filter((wall) => wall.id === id));
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    // the two circles overlap round the market square, but each wall still keeps its seed on its own side
    expect(crossings(city, "old", spot(city, 50.1, 50), spot(city, 50.1, 50.01)) % 2).toBe(0);
  });
});

describe("places placed in a district", () => {
  const far = { id: "bar", name: "Barracks", x: 49.8, y: 49.8 };

  it("pull the district and its wall out to hold them", () => {
    const withChild = buildCity(town({ walled: true }, [far]), "city")!, without = buildCity(town({ walled: true }, [{ ...far, parentId: "city" }]), "city")!;
    for (const [city, inside] of [[withChild, true], [without, false]] as const) {
      const seed = spot(city, 50.1, 50), child = city.markers.find(({ id }) => id === "bar")!;
      // the wall runs between the seed and the child unless the child belongs to the district
      expect(crossings(city, "old", seed, [child.x, child.y]) % 2 === 0, `inside ${inside}`).toBe(inside);
    }
    expect(withChild.log.map(({ text }) => text)).toContain("Old Town reaches out to hold Barracks, so its ground and wall wrap it.");
    expect(without.log.some(({ text }) => text.includes("reaches out"))).toBe(false);
  });

  it("do the same for an unwalled district: its name stays on its ground", () => {
    const plain = buildCity(town({}, [{ ...far, parentId: "city" }]), "city")!, held = buildCity(town({}, [far]), "city")!;
    expect(digest(unlabelled(held))).not.toBe(digest(unlabelled(plain)));
    expect(held.labels.find(({ id }) => id === "old")).toBeDefined();
  });

  it("wrap a district inside a district, inner first", () => {
    const sub = { id: "sub", name: "Ward", type: "district" as const, parentId: "old", x: 49.8, y: 49.9 };
    const city = buildCity(town({ walled: true }, [sub]), "city")!;
    // a district inside another stands within its parent's wall: dropped outside, it is pulled to the edge
    const ring = city.districts.find(({ id }) => id === "sub")!.rings[0], middle: Pt = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    expect(crossings(city, "old", spot(city, 50.1, 50), middle) % 2).toBe(0);
  });

  it("are not claimed while they have no spot of their own", () => {
    const city = buildCity(town({ walled: true }, [{ id: "bar", name: "Barracks" }]), "city")!;
    expect(city.log.some(({ text }) => text.includes("reaches out"))).toBe(false);
    expect(city.autoPlaced.bar).toBeDefined();
  });
});

describe("a district wall holds every run that has a place in it", () => {
  const mesh = makeMesh(5, 46, 32), n = mesh.n, inside = new Uint8Array(n).fill(1);
  const near = (x: number, y: number, r: number) => Array.from({ length: n }, (_, i) => i).filter((i) => Math.hypot(mesh.pts[i][0] - x, mesh.pts[i][1] - y) < r);
  const outer: Pt[] = [[0, 0], [1000, 0], [1000, 700], [0, 700]];
  /** Whether a line lies about `r` px from (x, y), as the wall of a run round it does. */
  const reaches = (lines: ReturnType<typeof districtWall>, x: number, y: number, r: number) => lines.some(({ points }) => points.some(([px, py]) => Math.abs(Math.hypot(px - x, py - y) - r) < 25));

  it("keeps the largest run alone, and a smaller run too when a place stands in it", () => {
    const big = near(300, 350, 110), small = near(750, 400, 28);
    expect(reaches(districtWall(mesh, [...big, ...small], inside, () => true, outer), 750, 400, 28)).toBe(false);
    const held = districtWall(mesh, [...big, ...small], inside, () => true, outer, [small[0]]);
    expect(reaches(held, 750, 400, 28)).toBe(true);
    expect(reaches(held, 300, 350, 110)).toBe(true);
  });
});

describe("the way from a district's seed to a place in it", () => {
  const mesh = makeMesh(5, 46, 32), n = mesh.n;

  it("is a chain of neighbouring cells that stays on the ground and keeps to it", () => {
    const from = mesh.del.find(500, 350), onGround = (i: number) => Math.hypot(mesh.pts[i][0] - 500, mesh.pts[i][1] - 350) < 200 && !(mesh.pts[i][0] > 480 && mesh.pts[i][0] < 520 && mesh.pts[i][1] < 330);
    const { D, pv } = cheapest(mesh, from, onGround);
    for (const to of [mesh.del.find(380, 270), mesh.del.find(620, 400), mesh.del.find(450, 480)]) {
      expect(Number.isFinite(D[to])).toBe(true);
      let steps = 0;
      for (let u = to; u !== from; u = pv[u], steps++) { expect(onGround(u)).toBe(true); expect(mesh.nb[u]).toContain(pv[u]); expect(steps).toBeLessThan(n); }
    }
    expect(Number.isFinite(D[mesh.del.find(900, 100)])).toBe(false);
  });
});

describe("a city grows to hold what is placed in it", () => {
  const solved = (offset: number) => { const input = town({ walled: true }, [{ id: "bar", name: "Barracks", x: 50 + offset, y: 50 }]); return { input, ...solveWorld(input) }; };
  const base = buildWorld(town({ walled: true }));

  it("is unchanged while everything placed stands on its ground", () => {
    const inside = buildWorld(town({ walled: true }, [{ id: "bar", name: "Barracks", x: 50.05, y: 50 }]));
    expect(inside.settlements.city.areaKm2).toBeCloseTo(base.settlements.city.areaKm2, 3);
    expect(inside.log.some(({ text }) => text.includes("grew"))).toBe(false);
  });

  it("grows its footprint over a place just outside it, says so, and holds it", () => {
    const { world, footprints, lay } = solved(0.3), size = world.settlements.city;
    expect(size.areaKm2).toBeGreaterThan(size.targetAreaKm2 * 1.2);
    expect(size.areaKm2).toBeLessThan(size.targetAreaKm2 * 3.1);
    const [x, y] = lay.pos.get("bar")!;
    expect(footprints.get("city")!.has(x, y)).toBe(true);
    expect(world.log.map(({ text }) => text).find((text) => text.includes("grew"))).toMatch(/^Collis Regis grew to \d\.\d× its population size to hold Barracks\.$/);
    expect(world.log.some(({ level, text }) => level === "warn" && text.includes("cannot include"))).toBe(false);
    // the view is drawn over the grown ground, and the barracks stand where they were put
    const city = buildCity(solved(0.3).input, "city")!;
    expect(city.log.map(({ text }) => text).some((text) => text.includes("grew to"))).toBe(true);
    expect(city.log.some(({ text }) => text.includes("out beyond the ground"))).toBe(false);
  });

  it("counts the others in the log, and stops at three times the population's area", () => {
    const input = town({ walled: true }, [{ id: "bar", name: "Barracks", x: 50.3, y: 50 }, { id: "yard", name: "Yard", x: 50.28, y: 50.03 }]);
    expect(buildWorld(input).log.map(({ text }) => text).find((text) => text.includes("grew"))).toContain("to hold Barracks and 1 more.");
    // far past what the cap can reach nothing grows, and the warning stays
    const out = solved(1.5), size = out.world.settlements.city;
    expect(size.areaKm2).toBeLessThan(size.targetAreaKm2 * 1.1);
    expect(out.world.log.some(({ level, text }) => level === "warn" && text.includes("cannot include"))).toBe(true);
    expect(out.world.log.some(({ text }) => text.includes("grew"))).toBe(false);
    expect(out.capFootprints.get("city")!().area).toBeGreaterThan(size.areaKm2 / out.kmPx / out.kmPx * 2);
  });
});

describe("where a place may be dropped", () => {
  const input = town({ walled: true }, [{ id: "bar", name: "Barracks", x: 50.1, y: 50.05 }]);

  it("is anywhere the city can grow to, for a place in a district too", () => {
    const area = allowedArea(input, "bar")!, cap = solveWorld({ ...input, places: input.places.filter(({ id }) => id !== "bar") }).capFootprints.get("city")!();
    expect(area.kind).toBe("polygon");
    if (area.kind !== "polygon") return;
    expect(area.points).toEqual(cap.outline);
    // a few px east of the city's own edge is allowed, and the district grows to it; far away is brought back
    expect(clampInto(area, 50.3, 50, 700).moved).toBe(false);
    expect(clampInto(area, 60, 50, 700).moved).toBe(true);
  });

  it("is the same for a place in the city itself", () => {
    const direct = allowedArea({ ...input, places: input.places.map((place) => place.id === "bar" ? { ...place, parentId: "city" } : place) }, "bar")!;
    expect(direct).toEqual(allowedArea(input, "bar"));
  });

  it("grows the district and the city to a place dropped outside, and takes it back when moved", () => {
    const dropped = (x: number) => buildCity({ ...input, places: input.places.map((place) => place.id === "bar" ? { ...place, x, y: 50 } : place) }, "city")!;
    const near = dropped(50.1), out = dropped(50.3);
    expect(near.log.some(({ text }) => text.includes("grew"))).toBe(false);
    expect(out.log.some(({ text }) => text.includes("grew"))).toBe(true);
    expect(crossings(out, "old", spot(out, 50.1, 50), out.markers.filter(({ id }) => id === "bar").map(({ x, y }): Pt => [x, y])[0]) % 2).toBe(0);
    expect(dropped(50.1).log.some(({ text }) => text.includes("grew"))).toBe(false);
  });
});
