import { describe, expect, it, vi } from "vitest";
import type { MapInput } from "../lib/map-gen";
import { buildWorld, solveWorld } from "../lib/map-gen/world";
import { sample } from "./city-plan-fixtures";

const moved = (input: MapInput, id: string, dx: number, dy = 0): MapInput => ({ ...input, places: input.places.map((p) => p.id === id ? { ...p, x: p.x! + dx, y: p.y! + dy } : p) });
const outline = (input: MapInput, id: string) => solveWorld(input).footprints.get(id)!.outline;
/** A build with nothing cached, as a fresh page would make it. */
const fresh = async (input: MapInput) => { vi.resetModules(); return (await import("../lib/map-gen/world")).buildWorld(input); };

describe("map caches", () => {
  const base = sample(), village = base.places.find((p) => p.type === "village")!.id, city = base.places.find((p) => p.type === "city")!.id;

  it("reuses the ground of settlements that did not change", () => {
    const edited = moved(base, village, 1.5);
    expect(outline(edited, city)).toBe(outline(base, city));
    expect(outline(edited, village)).not.toBe(outline(base, village));
  });

  it("regrows only the city whose inner places moved", () => {
    const inner = base.places.find((p) => p.parentId === city)!.id, edited = moved(base, inner, 0.2);
    expect(outline(edited, village)).toBe(outline(base, village));
  });

  it("regrows everything when the terrain changes", () => {
    const sea = base.places.find((p) => p.type === "sea")!.id, edited = moved(base, sea, 0.5);
    expect(solveWorld(edited).e).not.toBe(solveWorld(base).e);
    expect(outline(edited, city)).not.toBe(outline(base, city));
    expect(solveWorld(moved(base, village, 3)).e).toBe(solveWorld(base).e);
  });

  it("gives the same map whatever was built before", async () => {
    const a = base, b = moved(moved(base, village, 2), base.places.find((p) => p.type === "mountains")!.id, 1);
    buildWorld(b);
    const afterB = buildWorld(moved(a, village, 0.001));
    expect(afterB).toEqual(await fresh(moved(a, village, 0.001)));
  });
});
