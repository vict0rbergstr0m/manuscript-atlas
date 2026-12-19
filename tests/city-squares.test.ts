import { describe, expect, it, vi } from "vitest";
import { buildCity, type CityMap, type MapInput } from "../lib/map-gen";
import { cityLife } from "../lib/map-gen/city-life";
import { edgeDist, inside } from "../lib/map-gen/squares";
import { K, newPose, poseAt } from "../lib/map-gen/life";
import { cityInput } from "../app/map/lab/scenes";
import type { Pt } from "../lib/map-gen/geometry";
import { townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 60_000 });

const chapel = { id: "temple", name: "Chapel", type: "temple", parentId: "city", x: 46, y: 47 } as const;
const withPlaces = (seed: number, ...places: MapInput["places"]) => buildCity({ ...townInput(seed), places: [...townInput(seed).places, ...places] }, "city")!;
const towns: [string, CityMap][] = [["town3", withPlaces(3)], ["town5", withPlaces(5)], ["town7", withPlaces(7)]];
const lab = buildCity(cityInput, "collis-regis")!;
const castle = buildCity({ ...townInput(3), places: [{ id: "city", name: "Castle", type: "castle", x: 50, y: 50 }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 }], roads: [{ id: "r", fromId: "city", toId: "far" }] } as MapInput, "city")!;
const touches = (city: CityMap, ring: Pt[], reach = 3) => city.streets.some(({ points }) => points.some((p) => edgeDist(ring, p[0], p[1]) <= reach));

describe("the market square", () => {
  it("is furnished: a cross or well, 6 to 16 stalls, and no street is drawn in it", () => {
    for (const [name, city] of towns) {
      const market = city.squares.find(({ kind }) => kind === "market")!;
      expect(market, name).toBeDefined();
      expect(market.centre, name).toBeDefined();
      expect(market.stalls!.length, name).toBeGreaterThanOrEqual(6);
      expect(market.stalls!.length, name).toBeLessThanOrEqual(16);
      for (const stall of market.stalls!) expect(stall.every(([x, y]) => inside(market.points, x, y)), name).toBe(true);
      for (const { points } of city.streets) for (const [x, y] of points) expect(inside(market.points, x, y) && edgeDist(market.points, x, y) > 1, `${name} street in the square`).toBe(false);
    }
  });
  it("is fronted by houses", () => {
    for (const [name, city] of towns) {
      const market = city.squares.find(({ kind }) => kind === "market")!;
      const facing = city.buildings.filter(({ points }) => points.some(([x, y]) => !inside(market.points, x, y) && edgeDist(market.points, x, y) < 4));
      expect(facing.length, name).toBeGreaterThanOrEqual(5);
    }
  });
  it("has a hall on pillars in a big city, and the lab's market landmark is furnished too", () => {
    expect(lab.landmarks.find(({ kind }) => kind === "market")!.buildings.filter(({ kind }) => kind === "stall").length).toBeGreaterThanOrEqual(6);
    expect(lab.landmarks.find(({ kind }) => kind === "market")!.buildings.some(({ kind }) => kind === "hall")).toBe(true);
  });
  it("has a crowd among the stalls, none in them", () => {
    for (const [name, city] of towns) {
      const market = city.squares.find(({ kind }) => kind === "market")!, life = cityLife(city, 4), pose = newPose();
      let counted = 0;
      for (let i = 0; i < life.count; i++) {
        if (![K.TOWN1, K.TOWN2, K.TOWN3].includes(life.kind[i] as never)) continue;
        for (const t of [3, 17, 41, 90]) {
          poseAt(life, i, t, pose);
          if (!inside(market.points, pose.x, pose.y)) continue;
          counted++;
          for (const stall of market.stalls!) expect(inside(stall, pose.x, pose.y), `${name} figure in a stall`).toBe(false);
        }
      }
      expect(counted, name).toBeGreaterThan(0);
    }
  });
});

describe("temple and castle grounds", () => {
  const withTemple = withPlaces(3, chapel);
  it("draws a temple as a cross with a parvis that touches a street", () => {
    for (const [name, city, id] of [["town", withTemple, "temple"], ["lab", lab, "saint-ode"]] as const) {
      const temple = city.landmarks.find((l) => l.id === id)!;
      expect(temple, name).toBeDefined();
      expect(temple.buildings.some(({ kind, points }) => kind === "hall" && points.length === 12), `${name} cruciform`).toBe(true);
      expect(temple.graves!.length, name).toBeGreaterThan(5);
      const parvis = city.squares.find((q) => q.kind === "forecourt" && q.of === id)!;
      expect(parvis, name).toBeDefined();
      expect(touches(city, parvis.points), `${name} parvis meets a street`).toBe(true);
    }
  });
  it("gives a castle a forecourt that touches a street", () => {
    const keep = castle.squares.find((q) => q.kind === "forecourt")!;
    expect(keep).toBeDefined();
    expect(touches(castle, keep.points)).toBe(true);
    const labKeep = lab.squares.find((q) => q.kind === "forecourt" && q.of === "the-keep")!;
    expect(touches(lab, labKeep.points)).toBe(true);
  });
});

describe("small public spaces", () => {
  it("carves a few tiny squares at busy junctions", () => {
    for (const [name, city] of towns) {
      const tiny = city.squares.filter(({ kind }) => kind === "junction");
      expect(tiny.length, name).toBeGreaterThanOrEqual(1);
      expect(tiny.every(({ centre }) => !!centre), name).toBe(true);
    }
  });
});
