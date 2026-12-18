import { describe, expect, it } from "vitest";
import { buildWorld, type MapInput, type MapPlace } from "../lib/map-gen";
import { roadKey } from "../lib/map-gen/road-key";
import { rng } from "../lib/map-gen/noise";
import { FLOOR, NEAREST, ROAD_CLASSES, roadTraffic, type Leg, type RoadClass } from "../lib/map-gen/traffic";

const rank = (c: RoadClass) => ROAD_CLASSES.length - ROAD_CLASSES.indexOf(c);
/** A made-up region: two big towns joined, a ring of villages round each, and a few on a long way between. */
const region = (): { legs: Leg[]; pop: Record<string, number> } => {
  const pop: Record<string, number> = { A: 30000, B: 20000 }, legs: Leg[] = [{ fromId: "A", toId: "B", km: 60 }];
  for (let i = 0; i < 5; i++) { pop[`a${i}`] = 400; legs.push({ fromId: "A", toId: `a${i}`, km: 25 + i * 4 }); pop[`b${i}`] = 600; legs.push({ fromId: "B", toId: `b${i}`, km: 30 + i * 3 }); }
  pop.far = 300; legs.push({ fromId: "a0", toId: "far", km: 90 });
  return { legs, pop };
};

describe("road traffic", () => {
  it("is the same for the same input", () => {
    const { legs, pop } = region(), mass = (id: string) => pop[id] ?? 0;
    expect(roadTraffic(legs, mass)).toEqual(roadTraffic(legs, mass));
  });

  it("never ranks a leg lower than one that carries less", () => {
    const R = rng(11), legs: Leg[] = [];
    for (let i = 1; i < 40; i++) legs.push({ fromId: `p${Math.floor(R() * i)}`, toId: `p${i}`, km: 8 + R() * 70 });
    for (let i = 0; i < 6; i++) legs.push({ fromId: `p${Math.floor(R() * 40)}`, toId: `p${Math.floor(R() * 40)}`, km: 20 + R() * 50 });
    const out = roadTraffic(legs.filter((l) => l.fromId !== l.toId), (id) => 150 + (Number(id.slice(1)) % 5) * 1500);
    for (const a of out) for (const b of out) if (a.flow >= b.flow) expect(rank(a.class)).toBeGreaterThanOrEqual(rank(b.class));
    expect(new Set(out.map((l) => l.class)).size).toBeGreaterThan(2);
  });

  it("makes the busiest leg, between the two biggest towns, a king's road", () => {
    const { legs, pop } = region(), out = roadTraffic(legs, (id) => pop[id] ?? 0);
    const busiest = out.reduce((best, leg, i) => (leg.flow > out[best].flow ? i : best), 0);
    expect(legs[busiest]).toMatchObject({ fromId: "A", toId: "B" });
    expect(out[busiest].class).toBe("king");
    expect(out[busiest].pair).toEqual(["A", "B"]);
    // the rest are not all kings: the quietest leg, to the far village, is a path or a track
    expect(["track", "path"]).toContain(out[legs.length - 1].class);
  });

  it("gives a map of hamlets no king's road, and lets the author's choice win", () => {
    const legs: Leg[] = [{ fromId: "x", toId: "y", km: 20 }, { fromId: "y", toId: "z", km: 25 }];
    const out = roadTraffic(legs, () => 150);
    expect(out.every((l) => l.class !== "king" && l.flow < FLOOR.king)).toBe(true);
    const chosen = roadTraffic([{ ...legs[0], roadClass: "king" }, legs[1]], () => 150);
    expect(chosen[0].class).toBe("king");
    expect(chosen[1].class).toBe(out[1].class);
  });

  it("treats a castle inside its city as part of it, and lets junctions carry traffic without trading", () => {
    const out = roadTraffic([{ fromId: "city", toId: "keep", km: 0.9 }, { fromId: "city", toId: "j", km: 30 }, { fromId: "j", toId: "town", km: 30 }], (id) => ({ city: 30000, keep: 300, town: 5000 }[id] ?? 0));
    // the city and its keep do not trade with each other: the keep's leg carries only what the keep sends further, far less than the road out
    expect(out[0].pair).not.toEqual(["city", "keep"]);
    expect(out[0].flow).toBeLessThan(out[1].flow / 10);
    expect(out[1].flow).toBe(out[2].flow);
    expect(out[2].pair).toEqual(["city", "town"]);
  });

  it("finishes when places are not joined to each other", () => {
    const out = roadTraffic([{ fromId: "a", toId: "b", km: 30 }, { fromId: "c", toId: "d", km: 30 }], () => 2000);
    expect(out).toHaveLength(2);
    expect(out[0].flow).toBe(out[1].flow);
  });

  it("looks only at the nearest places, so a long chain stays cheap", () => {
    const legs: Leg[] = Array.from({ length: 150 }, (_, i) => ({ fromId: `n${i}`, toId: `n${i + 1}`, km: 10 }));
    const started = performance.now();
    const out = roadTraffic(legs, () => 1000);
    expect(performance.now() - started).toBeLessThan(200);
    // the middle carries the most: every pair across it is among the nearest of someone
    expect(out[75].flow).toBeGreaterThan(out[0].flow);
    expect(NEAREST).toBe(12);
  });
});

describe("road classes on the world", () => {
  const places: MapPlace[] = [
    { id: "land", name: "Land", type: "land", x: 50, y: 50, reach: 45 },
    { id: "a", name: "Vell", type: "city", x: 40, y: 50, population: 30000 }, { id: "b", name: "Harrow", type: "town", x: 60, y: 45, population: 20000 },
    { id: "c", name: "Sedge", type: "village", x: 50, y: 75, population: 500 }, { id: "d", name: "Tiny", type: "village", x: 75, y: 70, population: 150 },
  ];
  const input = (roads?: MapInput["roads"]): MapInput => ({ seed: 9, widthKm: 400, places, roads });

  it("gives every road a class and a flow, and says why a king's road is one", () => {
    const world = buildWorld(input());
    expect(world.roads.length).toBeGreaterThan(2);
    for (const road of world.roads) { expect(ROAD_CLASSES).toContain(road.class); expect(road.flow).toBeGreaterThanOrEqual(0); }
    const kings = world.roads.filter((road) => road.class === "king");
    expect(kings.length).toBeGreaterThan(0);
    for (const king of kings) expect(world.log.some((l) => l.text.includes("king's road") && l.text.includes(king.fromId === "a" ? "Vell" : "Harrow"))).toBe(true);
    expect(world.log.filter((l) => l.text.includes("king's road")).length).toBe(kings.length);
    expect(buildWorld(input()).roads.map((r) => r.class)).toEqual(world.roads.map((r) => r.class));
  });

  it("takes the class the author chose for a road they drew", () => {
    const plain = buildWorld(input()), quiet = plain.roads.find((r) => r.fromId === "d" || r.toId === "d")!;
    const drawn = buildWorld(input([{ id: "r1", fromId: "d", toId: "a", roadClass: "king" }, { id: "r2", fromId: "c", toId: "b", roadClass: "path" }]));
    const mine = drawn.roads.filter((r) => r.roadId);
    expect(mine.length).toBeGreaterThan(0);
    for (const road of mine) expect(road.class).toBe(road.roadId === "r1" ? "king" : "path");
    expect(quiet.class).not.toBe("king");
  });

  it("keys an automatic road by its two ends in either order, and a drawn one by its ID", () => {
    expect(roadKey({ fromId: "b", toId: "a" })).toBe("auto:a>b");
    expect(roadKey({ fromId: "a", toId: "b" })).toBe(roadKey({ fromId: "b", toId: "a" }));
    expect(roadKey({ roadId: "r-1", fromId: "a", toId: "b" })).toBe("r-1");
    const keys = buildWorld(input()).roads.map(roadKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("sizes an automatic road with a road of its own between the same places: one road, not two, and Auto clears it", () => {
    const plain = buildWorld(input()), leg = plain.roads.find((r) => !r.roadId)!;
    const set = buildWorld(input([{ id: "r-x", fromId: leg.toId, toId: leg.fromId, roadClass: leg.class === "path" ? "king" : "path" }]));
    expect(set.roads).toHaveLength(plain.roads.length);
    const same = set.roads.filter((r) => [r.fromId, r.toId].sort().join() === [leg.fromId, leg.toId].sort().join());
    expect(same).toHaveLength(1);
    expect(same[0].roadId).toBe("r-x");
    expect(same[0].class).toBe(leg.class === "path" ? "king" : "path");
    const cleared = buildWorld(input([{ id: "r-x", fromId: leg.fromId, toId: leg.toId }]));
    expect(cleared.roads).toHaveLength(plain.roads.length);
    expect(cleared.roads.find((r) => r.roadId === "r-x")!.class).toBe(leg.class);
  });
});
