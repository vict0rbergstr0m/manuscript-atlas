import { describe, expect, it } from "vitest";
import { cityOf } from "../lib/city-of";

type P = { id: string; type?: string; parentId?: string };
const index = (places: P[]) => new Map(places.map((place) => [place.id, place]));
const isCity = (place: P) => place.type === "city";

describe("cityOf", () => {
  const byId = index([
    { id: "realm", type: "realm" }, { id: "cr", type: "city", parentId: "realm" },
    { id: "ward", type: "district", parentId: "cr" }, { id: "lane", type: "building", parentId: "ward" },
  ]);
  it("finds the city at any depth", () => {
    expect(cityOf(byId, "lane", isCity)?.id).toBe("cr");
    expect(cityOf(byId, "ward", isCity)?.id).toBe("cr");
  });
  it("is the city itself for a city", () => expect(cityOf(byId, "cr", isCity)?.id).toBe("cr"));
  it("is nothing for a place outside any city", () => {
    expect(cityOf(byId, "realm", isCity)).toBeUndefined();
    expect(cityOf(byId, "missing", isCity)).toBeUndefined();
  });
  it("skips an ancestor the predicate refuses", () => {
    expect(cityOf(byId, "lane", (place) => isCity(place) && place.id !== "cr")).toBeUndefined();
  });
  it("survives a cycle", () => {
    expect(cityOf(index([{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }]), "a", isCity)).toBeUndefined();
  });
});
