import { describe, expect, it } from "vitest";
import { journeyOf, bowed } from "../lib/map-gen/journey";
import { lobesOf, readerHoles, reachedSet, revealAt } from "../lib/map-gen/reader";
import { journeyTo, reachOf } from "../lib/map-reach";
import { journeyLife } from "../app/map/journey";
import { poseAt, newPose } from "../lib/map-gen/life";
import type { World } from "../lib/map-gen";

const parents: Record<string, string[]> = { "map-room": ["map-inn", "map-town"], "map-inn": ["map-town"] };
const placeOf = (id: string) => `map-${id}`;
const ancestors = (id: string) => parents[id] ?? [];

describe("reachOf", () => {
  const visits = [
    { chapterNumber: 1, locationId: "village", characterIds: ["a"] },
    { chapterNumber: 2, locationId: "room", characterIds: ["a", "b"] },
    { chapterNumber: 2, locationId: "room", characterIds: ["a"] },
    { chapterNumber: 3, locationId: "village", characterIds: ["a"] },
    { chapterNumber: 3, locationId: "village", characterIds: ["a"] },
  ];
  const reach = reachOf(visits, placeOf, ancestors);
  it("reaches a place and what it lies inside in the first chapter it is set", () => {
    expect(reach.reachedAt).toEqual({ "map-village": 1, "map-room": 2, "map-inn": 2, "map-town": 2 });
    expect(reach.visitedAt).toEqual({ "map-village": 1, "map-room": 2 });
  });
  it("reaches in chapter order, not by later visits", () => {
    expect([...reachedSet(reach.reachedAt, 1)]).toEqual(["map-village"]);
    expect(reachedSet(reach.reachedAt, 2).has("map-town")).toBe(true);
  });
  it("keeps an itinerary in order without consecutive repeats", () => {
    expect(reach.itineraries.a).toEqual([{ chapterNumber: 1, locationId: "village" }, { chapterNumber: 2, locationId: "room" }, { chapterNumber: 3, locationId: "village" }]);
    expect(reach.itineraries.b).toEqual([{ chapterNumber: 2, locationId: "room" }]);
    expect(journeyTo(reach.itineraries.a, 2)).toHaveLength(2);
  });
});

const world = {
  width: 1000, height: 700,
  markers: [{ id: "a", x: 100, y: 100, icon: "", scale: 1 }, { id: "b", x: 400, y: 100, icon: "", scale: 1 }, { id: "c", x: 700, y: 500, icon: "", scale: 1 }],
  labels: [{ id: "wood", text: "Wood", x: 500, y: 300, kind: "terrain", room: 70, alt: [[540, 330]] }],
  settlements: { a: { ring: [[80, 80], [120, 80], [120, 120], [80, 120]] } },
  roads: [{ points: [[100, 100], [250, 120], [400, 100]], fromId: "a", toId: "b", class: "road", flow: 1, km: 3 }, { points: [[400, 100], [700, 500]], fromId: "b", toId: "c", class: "road", flow: 1, km: 5 }],
  territories: [],
} as unknown as World;

describe("readerHoles", () => {
  it("is deterministic and sorted", () => {
    const a = readerHoles(world, { a: 1, b: 2, wood: 2 }, 2), b = readerHoles(world, { b: 2, wood: 2, a: 1 }, 2);
    expect(a).toEqual(b);
    expect(a.map((hole) => hole.id)).toEqual([...a.map((hole) => hole.id)].sort());
    expect(lobesOf("x", 5, 5, 50)).toEqual(lobesOf("x", 5, 5, 50));
  });
  it("opens nothing before a place is reached", () => {
    expect(readerHoles(world, { a: 3 }, 2)).toEqual([]);
    expect(readerHoles(world, { a: 1 }, 1).map((hole) => hole.kind)).toEqual(["disc"]);
  });
  it("clears a settlement past its ring and a road only when both ends are reached", () => {
    const one = readerHoles(world, { a: 1, b: 2 }, 1);
    expect(one.some((hole) => hole.kind === "road")).toBe(false);
    const both = readerHoles(world, { a: 1, b: 2 }, 2), road = both.find((hole) => hole.kind === "road");
    expect(road && road.since).toBe(2);
    const disc = both.find((hole) => hole.id === "a");
    expect(disc && disc.kind === "disc" && disc.r).toBeGreaterThan(28);
    expect(readerHoles(world, { wood: 1 }, 1)).toHaveLength(2);
  });
  it("opens roads through crossroads between reached places, never through an unreached settlement", () => {
    const wide = {
      ...world,
      settlements: { a: { ring: [[80, 80], [120, 80], [120, 120], [80, 120]] }, b: {}, c: {}, d: {} },
      roads: [
        { points: [[100, 100], [200, 100]], fromId: "a", toId: "x1" }, { points: [[200, 100], [300, 100]], fromId: "x1", toId: "x2" }, { points: [[300, 100], [400, 100]], fromId: "x2", toId: "b" },
        { points: [[400, 100], [500, 100]], fromId: "b", toId: "c" }, { points: [[500, 100], [600, 100]], fromId: "c", toId: "d" },
      ],
    } as unknown as World;
    const holes = readerHoles(wide, { a: 1, b: 3, d: 2 }, 3), roads = holes.filter((hole) => hole.kind === "road");
    // a to b through x1 and x2 opens in chapter 3, the later of the two; c is unreached, so b and d stay apart.
    expect(roads.map((hole) => hole.since)).toEqual([3, 3, 3]);
    expect(holes.filter((hole) => hole.id.endsWith(":crossing")).map((hole) => hole.id)).toEqual(["x1:crossing", "x2:crossing"]);
    const crossing = holes.find((hole) => hole.id === "x1:crossing");
    expect(crossing && crossing.kind === "disc" && crossing.r).toBeLessThan(30);
    expect(readerHoles(wide, { a: 1, b: 3, c: 3, d: 2 }, 3).filter((hole) => hole.kind === "road")).toHaveLength(5);
  });
  it("makes ragged blots with specks outside the edge", () => {
    const lobes = lobesOf("p", 0, 0, 100);
    expect(lobes.length).toBeGreaterThanOrEqual(14);
    expect(lobes.some(([x, y, r]) => Math.hypot(x, y) - r > 95 && r < 12)).toBe(true);
  });
  it("reads a reveal grid", () => {
    const grid = new Uint8Array(4); grid[3] = 255;
    expect(revealAt({ grid, cols: 2, rows: 2, scale: 1 }, 1.5, 1.5)).toBe(1);
    expect(revealAt({ grid, cols: 2, rows: 2, scale: 1 }, 0.5, 0.5)).toBe(0);
  });
});

describe("journeyOf", () => {
  const stop = (x: number, y: number, ids: string[], chapter: number) => ({ x, y, ids, chapter });
  it("follows the roads between places they join", () => {
    const { legs } = journeyOf(world.roads, [stop(100, 100, ["a"], 1), stop(700, 500, ["c"], 2)]);
    expect(legs[0].road).toBe(true);
    expect(legs[0].points).toContainEqual([250, 120]);
    expect(legs[0].points).toContainEqual([400, 100]);
  });
  it("bows between places no road joins, the same way each time", () => {
    const stops = [stop(100, 100, ["a"], 1), stop(900, 600, ["z"], 2)];
    const first = journeyOf([], stops), second = journeyOf([], stops);
    expect(first.legs[0].road).toBe(false);
    expect(first.legs[0].points).toEqual(second.legs[0].points);
    expect(bowed([0, 0], [100, 0], "q").some(([, y]) => y !== 0)).toBe(true);
  });
  it("joins stops at one spot into one", () => {
    expect(journeyOf([], [stop(5, 5, ["a"], 1), stop(5, 5, ["b"], 2), stop(50, 5, ["c"], 3)]).stops.map((s) => s.chapter)).toEqual([1, 3]);
  });
  it("walks the latest leg and fades at its ends", () => {
    const life = journeyLife(journeyOf([], [stop(0, 0, ["a"], 1), stop(200, 0, ["b"], 2)]))!;
    expect(life.count).toBe(1);
    const pose = newPose();
    poseAt(life, 0, 0, pose);
    expect(pose.alpha).toBeLessThan(0.2);
  });
});
