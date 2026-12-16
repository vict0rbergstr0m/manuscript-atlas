import { describe, expect, it } from "vitest";
import { answer, build } from "../app/map/engine-run";
import { buildCity, buildWorld, canRouteRoad, conditionGaps } from "../lib/map-gen";
import { sample } from "./city-plan-fixtures";

describe("map engine run", () => {
  const input = sample(), city = input.places.find((place) => place.type === "city")!, village = input.places.find((place) => place.type === "village")!;

  it("builds the world and the city the way the engine does", () => {
    const built = build({ input, cityId: city.id });
    expect(built.world).toBe(buildWorld(input));
    expect(built.city).toBe(buildCity(input, city.id, undefined));
    expect(build({ input }).city).toBeNull();
  });

  it("answers questions with what the engine says", () => {
    expect(answer({ kind: "gaps", input, id: village.id, x: 50, y: 50 })).toEqual(conditionGaps(input, village.id, 50, 50));
    expect(answer({ kind: "route", input, from: city.id, to: village.id })).toBe(canRouteRoad(input, city.id, village.id));
  });

  it("builds a world that survives a structured clone", () => {
    const { world, city: map } = build({ input, cityId: city.id });
    expect(structuredClone({ world, map })).toBeTruthy();
  });
});
