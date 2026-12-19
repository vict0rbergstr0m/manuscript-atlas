import { describe, expect, it } from "vitest";
import { buildCity } from "../lib/map-gen";
import { cityLife } from "../lib/map-gen/city-life";
import { K } from "../lib/map-gen/life";

const town = (city: object = {}, old: object = {}, nu: object = {}): any => ({ seed: 3, widthKm: 400, places: [
  { id: "city", name: "Collis Regis", type: "city", x: 50, y: 50, ...city }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 },
  { id: "old", name: "Old Town", type: "district", parentId: "city", conditions: [{ to: "city", direction: "e" }], walled: true, ...old },
  { id: "new", name: "New Town", type: "district", parentId: "city", conditions: [{ to: "city", direction: "w" }], ...nu },
], roads: [{ id: "r", fromId: "city", toId: "far" }] });
const tones = (input: any) => { const t = [0, 0, 0, 0, 0, 0]; for (const b of buildCity(input, "city")!.buildings) t[b.tone]++; return t; };
const ids = (input: any) => buildCity(input, "city")!.buildings.length;

describe("district types", () => {
  it("builds fewer, slate and clay houses in a rich city, and thatch and wood in a poor one", () => {
    const rich = tones(town({ quarter: "rich" })), poor = tones(town({ quarter: "poor" }));
    expect(ids(town({ quarter: "rich" }))).toBeLessThan(ids(town()) * 0.9);
    expect(rich[2] + rich[3] + rich[4] + rich[5]).toBe(0);
    expect(poor[0] + poor[1]).toBeLessThan((poor[2] + poor[3] + poor[4]) * 0.3);
    expect(poor[4]).toBeGreaterThan(0);
  });
  it("leaves roofless shells in a ruined city and none otherwise", () => {
    expect(tones(town({ ruined: true }))[5]).toBeGreaterThan(20);
    expect(tones(town())[5]).toBe(0);
  });
  it("lets a district follow its city until it says otherwise", () => {
    const followed = tones(town({ quarter: "poor" })), own = tones(town({ quarter: "poor" }, { quarter: "rich" }));
    expect(own[4]).toBeLessThan(followed[4]);
    expect(own[1]).toBeGreaterThan(followed[1]);
    expect(tones(town({ ruined: true }, { ruined: false }))[5]).toBeLessThan(tones(town({ ruined: true }))[5]);
  });
  it("is the same town every time", () => {
    expect(buildCity(town({ quarter: "poor" }, { ruined: true }), "city")!.buildings).toEqual(buildCity(town({ quarter: "poor" }, { ruined: true }), "city")!.buildings);
  });
  it("does not change the streets or blocks", () => {
    const a = buildCity(town(), "city")!, b = buildCity(town({ quarter: "rich" }), "city")!;
    expect(b.streets).toEqual(a.streets);
    expect(b.blocks).toEqual(a.blocks);
  });
  it("changing one district's type leaves the other districts' buildings as they were", () => {
    const inside = (ring: number[][], x: number, y: number) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
    const of = (input: any, id: string) => { const c = buildCity(input, "city")!, d = c.districts.find((q) => q.id === id)!; return c.buildings.filter((b) => d.rings.filter((r) => inside(r, b.points[0][0], b.points[0][1])).length % 2 === 1); };
    expect(of(town({}, { quarter: "rich" }), "new")).toEqual(of(town(), "new"));
    expect(of(town({}, {}, { ruined: true }), "old")).toEqual(of(town(), "old"));
  });
  it("has no townsfolk, carts or guards in ruins, only crows and cats", () => {
    const life = cityLife(buildCity(town({ ruined: true }), "city")!, 1), count = (...kinds: number[]) => Array.from({ length: life.count }, (_, i) => life.kind[i]).filter((k) => kinds.includes(k)).length;
    expect(count(K.TOWN1, K.TOWN2, K.TOWN3, K.CART, K.RIDER, K.GUARD, K.WALKER, K.DOG, K.CHICKEN)).toBe(0);
    expect(count(K.CROW)).toBeGreaterThan(0);
    const live = cityLife(buildCity(town(), "city")!, 1);
    expect(Array.from({ length: live.count }, (_, i) => live.kind[i]).filter((k) => k === K.CROW)).toHaveLength(0);
  });
  it("breaks the wall of a ruined walled district in one to three places, with rubble at the gaps", () => {
    const whole = buildCity(town(), "city")!.innerWalls.filter(({ id }) => id === "old"), ruined = buildCity(town({}, { ruined: true }), "city")!;
    const parts = ruined.innerWalls.filter(({ id }) => id === "old");
    expect(parts.length).toBeGreaterThan(whole.length);
    expect(parts.every(({ closed }) => !closed)).toBe(true);
    expect(ruined.rubble!.stones.length).toBeGreaterThan(0);
  });
  it("cuts poor quarters into smaller blocks and scatters rubble only on ruined ground", () => {
    expect(buildCity(town({ quarter: "poor" }), "city")!.blocks.length).toBeGreaterThan(buildCity(town(), "city")!.blocks.length * 1.1);
    expect(buildCity(town(), "city")!.rubble).toBeUndefined();
    const ruin = buildCity(town({ ruined: true }), "city")!;
    expect(ruin.rubble!.stones.length).toBeGreaterThan(50);
    expect(ruin.rubble!.weeds.length).toBeGreaterThan(5);
  });
  it("gives rich quarters hedges and courtyards", () => {
    const rich = buildCity(town({ quarter: "rich" }), "city")!;
    expect(rich.hedges!.length).toBeGreaterThan(0);
    expect(rich.courtyards.length).toBeGreaterThan(buildCity(town(), "city")!.courtyards.length);
  });
});
