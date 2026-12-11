import { describe, expect, it } from "vitest";
import { allowedZone, buildWorld, conditionGaps, travelDays, type MapInput, type MapPlace } from "../lib/map-gen";
import { solveWorld } from "../lib/map-gen/world";
import { describeCondition, type Condition } from "../lib/schema/conditions";

const place = (id: string, type: MapPlace["type"], x?: number, y?: number, extra: Partial<MapPlace> = {}): MapPlace => ({
  id, name: id[0].toUpperCase() + id.slice(1), type, ...(x === undefined ? {} : { x, y }), ...extra,
});
const world = (places: MapPlace[], seed = 7): MapInput => ({ seed, widthKm: 400, places });
const horse: Condition = { to: "mediara", distance: { min: 2, max: 4, unit: "days", mode: "horse" } };

describe("conditions: checks", () => {
  it("meets a distance in days by horse and a direction cone, and says so", () => {
    const w = buildWorld(world([place("mediara", "city", 20, 50), place("collis", "town", 55, 50, { conditions: [{ ...horse, direction: "e" }] })]));
    expect(w.conditionChecks).toEqual([expect.objectContaining({ placeId: "collis", index: 0, ok: true })]);
    expect(w.log.some((entry) => entry.level === "rule" && entry.text.startsWith("✓ Collis: 2–4 days by horse from Mediara"))).toBe(true);
  });

  it("names the gap when a place lies on the wrong side, or too near", () => {
    const west = buildWorld(world([place("collis", "city", 50, 50), place("rivale", "town", 40, 50, { conditions: [{ to: "collis", direction: "e" }] })]));
    expect(west.log.find((entry) => entry.level === "warn")?.text).toMatch(/^Rivale is \d+ km west of Collis; the text says east\.$/);
    const near = buildWorld(world([place("mediara", "city", 20, 50), place("collis", "town", 22, 50, { conditions: [horse] })]));
    expect(near.conditionChecks[0].ok).toBe(false);
    expect(near.conditionChecks[0].text).toMatch(/Collis is \d+ km from Mediara .* the text says 2–4 days by horse/);
  });

  it("measures along the road-cost route, not in a straight line", () => {
    const g = solveWorld(world([place("a", "city", 10, 50), place("b", "town", 60, 50, { conditions: [{ to: "a", distance: { min: 1, max: 100000, unit: "km" } }] })]));
    const straight = 0.5 * 1000 * (400 / 1000);
    const km = g.world.roads[0].km;
    expect(km).toBeGreaterThanOrEqual(straight - 1);
    expect(travelDays(km, "horse")).toBeCloseTo(km / 60);
  });

  it("checks across the sea: water between them, or the same shore", () => {
    const sea = place("grey", "sea", 50, 50, { reach: 18 });
    const across = buildWorld(world([sea, place("tristas", "city", 15, 50), place("mediara", "city", 85, 50, { conditions: [{ to: "tristas", relation: "across-sea" }] })]));
    expect(across.conditionChecks[0]).toMatchObject({ ok: true });
    const same = buildWorld(world([sea, place("tristas", "city", 15, 20), place("mediara", "city", 25, 25, { conditions: [{ to: "tristas", relation: "across-sea" }] })]));
    expect(same.conditionChecks[0].ok).toBe(false);
    expect(same.conditionChecks[0].text).toMatch(/No water lies between Mediara and Tristas/);
  });

  it("checks a place is inside a forest and not in sight across a long way", () => {
    const w = buildWorld(world([place("ash", "forest", 50, 50, { reach: 12 }), place("hut", "village", 52, 50, { conditions: [{ to: "ash", relation: "in" }, { to: "ash", relation: "in-sight" }] }),
      place("far", "village", 90, 90, { conditions: [{ to: "ash", relation: "in-sight" }] })]));
    expect(w.conditionChecks.map((c) => c.ok)).toEqual([true, true, false]);
  });

  it("leaves a condition on a place that is not on the map unmeasured", () => {
    const w = buildWorld(world([place("mediara", "city", 20, 50), place("collis", "town", 50, 50, { conditions: [{ to: "ghost", direction: "e" }] })]));
    expect(w.conditionChecks).toEqual([expect.objectContaining({ ok: null })]);
    expect(w.log.some((entry) => entry.text.includes("Ghost"))).toBe(false);
  });
});

describe("conditions: allowed zone and auto-placement", () => {
  const unplaced = (): MapInput => world([place("mediara", "city", 15, 50), place("collis", "town", undefined, undefined, { conditions: [{ ...horse, direction: "e" }] })]);

  it("shades only ground that meets every condition", () => {
    const input = world([place("mediara", "city", 15, 50), place("collis", "town", 30, 30, { conditions: [{ ...horse, direction: "e" }] })]);
    const zone = allowedZone(input, "collis")!;
    expect(zone.cells).toBeGreaterThan(0);
    expect(zone.d.startsWith("M")).toBe(true);
    expect(allowedZone(input, "mediara")).toBeNull();
    // Inside the zone no gaps; at the far west there are.
    const g = solveWorld(input);
    const found = conditionGaps(input, "collis", 50, 50);
    expect(found).toEqual([]);
    expect(conditionGaps(input, "collis", 5, 50).length).toBeGreaterThan(0);
    expect(g.world.autoPlaced.collis).toBeUndefined();
  });

  it("puts an unplaced place in its zone, marked auto-placed, the same way every time", () => {
    const first = buildWorld(unplaced()), second = buildWorld(structuredClone(unplaced()));
    expect(first.autoPlaced.collis).toBeDefined();
    expect(first.autoPlaced).toEqual(second.autoPlaced);
    expect(first.conditionChecks).toEqual([expect.objectContaining({ placeId: "collis", ok: true })]);
    expect(first.autoPlaced.collis.x).toBeGreaterThan(15);
  });

  it("waits for a target that is itself unplaced, then follows it", () => {
    const w = buildWorld(world([place("mediara", "city", 15, 50), place("collis", "town", undefined, undefined, { conditions: [{ ...horse, direction: "e" }] }),
      place("rivale", "village", undefined, undefined, { conditions: [{ to: "collis", direction: "s", distance: { max: 100, unit: "km" } }] })]));
    expect(w.autoPlaced.collis).toBeDefined();
    expect(w.autoPlaced.rivale).toBeDefined();
    expect(w.autoPlaced.rivale.y).toBeGreaterThan(w.autoPlaced.collis.y);
  });

  it("leaves a place alone when its targets are not placed, and keeps a child in its parent", () => {
    expect(buildWorld(world([place("collis", "town", undefined, undefined, { conditions: [{ to: "ghost", direction: "e" }] })])).autoPlaced).toEqual({});
    const w = buildWorld(world([place("mediara", "city", 30, 50), place("tower", "city", 70, 50),
      place("inn", "inn", undefined, undefined, { parentId: "tower", conditions: [{ to: "mediara", direction: "e" }] })]));
    const spot = w.autoPlaced.inn;
    expect(spot).toBeDefined();
    expect(Math.hypot((spot.x - 70) * 10, (spot.y - 50) * 7)).toBeLessThan(40);
  });
});

describe("conditions: words", () => {
  it("reads in plain words", () => {
    expect(describeCondition(horse, "Mediara")).toBe("2–4 days by horse from Mediara");
    expect(describeCondition({ to: "x", direction: "e" }, "Collis Regis")).toBe("East of Collis Regis");
    expect(describeCondition({ to: "x", relation: "across-sea" }, "Tristas")).toBe("Across the sea from Tristas");
    expect(describeCondition({ to: "x", distance: { max: 40, unit: "km" } }, "Vell")).toBe("Up to 40 km from Vell");
  });
});
