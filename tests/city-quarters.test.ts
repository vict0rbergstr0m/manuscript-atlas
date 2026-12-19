import { describe, expect, it } from "vitest";
import { buildCity } from "../lib/map-gen";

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
    const a = buildCity(town(), "city")!, b = buildCity(town({ quarter: "rich" }, { ruined: true }), "city")!;
    expect(b.streets).toEqual(a.streets);
    expect(b.blocks).toEqual(a.blocks);
  });
});
