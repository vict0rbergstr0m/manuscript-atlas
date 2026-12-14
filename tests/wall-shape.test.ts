import { describe, expect, it, vi } from "vitest";
import { buildCity, toCity, type CityMap, type MapInput, type MapPlace } from "../lib/map-gen";
import { nearestOnOutline, segDist, segX, type Pt } from "../lib/map-gen/geometry";
import { polarOf } from "../lib/map-gen/wall-shape";
import { solveWorld } from "../lib/map-gen/world";
import { townInput } from "./city-plan-fixtures";

// Each test builds several whole cities.
vi.setConfig({ testTimeout: 90_000 });

/** Collis Regis with one district, Old Town, east of the market square, and what is placed in it. */
const town = (district: Partial<MapPlace> = {}, extra: Partial<MapPlace>[] = [], city: Partial<MapPlace> = {}): MapInput => {
  const input = townInput(3);
  input.places = input.places.filter(({ id }) => id !== "new");
  Object.assign(input.places.find(({ id }) => id === "old")!, { x: 50.1, y: 50, conditions: undefined, ...district });
  Object.assign(input.places.find(({ id }) => id === "city")!, city);
  input.places.push(...extra.map((place) => ({ type: "building", parentId: "old", ...place }) as MapPlace));
  return input;
};
const spot = (city: CityMap, x: number, y: number): Pt => { const [px, py] = toCity(city, x, y); return [px * 10, py * 7]; };
const wallOf = (city: CityMap, id: string) => city.innerWalls.filter((wall) => wall.id === id);
const crossings = (city: CityMap, id: string, a: Pt, b: Pt) => wallOf(city, id)
  .reduce((sum, { points, closed }) => sum + points.filter((p, i) => (closed || i < points.length - 1) && segX(a, b, p, points[(i + 1) % points.length])).length, 0);
/** How far a point is from the nearest wall line. */
const away = (lines: { points: Pt[]; closed: boolean }[], p: Pt) => Math.min(...lines.flatMap(({ points, closed }) => points.flatMap((a, i) => closed || i < points.length - 1 ? [segDist(p[0], p[1], ...a, ...points[(i + 1) % points.length])] : [])));
/** The sum of the angles the line turns through: lower is smoother. */
const turning = (lines: { points: Pt[]; closed: boolean }[]) => lines.reduce((sum, { points, closed }) => sum + points.reduce((t, b, i) => {
  if (!closed && (!i || i === points.length - 1)) return t;
  const a = points[(i - 1 + points.length) % points.length], c = points[(i + 1) % points.length], d = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  return t + Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
}, 0), 0);
const sharpest = (points: Pt[], near: Pt, within: number) => Math.max(0, ...points.map((b, i) => {
  const a = points[i - 1], c = points[i + 1];
  if (!a || !c || Math.hypot(b[0] - near[0], b[1] - near[1]) > within) return 0;
  const d = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI;
}));
const hall = { id: "hall", name: "Hall", x: 50.3, y: 50.1 };

describe("a district's wall shape", () => {
  it("changes nothing at 0, or where it is not set", () => {
    const plain = buildCity(town({ walled: true }, [{ id: "bar", name: "Barracks", x: 49.8, y: 49.8 }]), "city")!;
    expect(buildCity(town({ walled: true, wallShape: 0 }, [{ id: "bar", name: "Barracks", x: 49.8, y: 49.8 }]), "city")).toEqual(plain);
    expect(plain.log.some(({ text }) => /smooth|bends/.test(text))).toBe(false);
  });

  it("is a circle when nothing is placed in the district", () => {
    const city = buildCity(town({ walled: true, wallShape: 100 }), "city")!, seed = spot(city, 50.1, 50);
    // the stretches along the city wall are not drawn: judge the rest
    const free = wallOf(city, "old").flatMap(({ points }) => points).filter((p) => nearestOnOutline(city.wall, p[0], p[1]).d > 8);
    const radii = free.map((p) => Math.hypot(p[0] - seed[0], p[1] - seed[1]));
    expect(free.length).toBeGreaterThan(20);
    expect((Math.max(...radii) - Math.min(...radii)) / (radii.reduce((a, b) => a + b, 0) / radii.length)).toBeLessThan(0.02);
    expect(city.log.map(({ text }) => text)).toContain("Old Town's ground and wall are drawn perfectly smooth.");
  });

  it("holds every place placed in it at every setting", () => {
    const kids = [{ id: "bar", name: "Barracks", x: 49.8, y: 49.8 }, hall];
    for (const wallShape of [1, 25, 50, 75, 100]) {
      const city = buildCity(town({ walled: true, wallShape }, kids), "city")!, seed = spot(city, 50.1, 50);
      for (const id of ["bar", "hall"]) {
        const child = city.markers.find((marker) => marker.id === id)!;
        expect(crossings(city, "old", seed, [child.x, child.y]) % 2, `${id} at ${wallShape}`).toBe(0);
      }
    }
  });

  it("is smoother with every step up the slider", () => {
    const sums = [0, 25, 50, 75, 100].map((wallShape) => turning(wallOf(buildCity(town({ walled: true, wallShape }, [{ id: "bar", name: "Barracks", x: 49.8, y: 49.8 }]), "city")!, "old")));
    for (let k = 1; k < sums.length; k++) expect(sums[k], sums.map((v) => v.toFixed(1)).join(" ")).toBeLessThan(sums[k - 1]);
  });

  it("makes the ground follow the wall, for a district that has none too", () => {
    const rugged = buildCity(town({ wallShape: undefined }), "city")!, smooth = buildCity(town({ wallShape: 100 }), "city")!;
    expect(smooth.blocks).not.toEqual(rugged.blocks);
    expect(smooth.labels.find(({ id }) => id === "old")).toBeDefined();
  });
});

describe("a city's wall shape", () => {
  const solved = (city: Partial<MapPlace>, extra: Partial<MapPlace>[] = []) => solveWorld(town({}, extra, city)).footprints.get("city")!;

  it("is a circle of the same area at 100 with nothing placed", () => {
    const rugged = solved({}), smooth = solved({ wallShape: 100 }), radii = polarOf(smooth.outline, [500, 350]);
    expect(Math.abs(smooth.area / rugged.area - 1)).toBeLessThan(0.02);
    expect((Math.max(...radii) - Math.min(...radii)) / (radii.reduce((a, b) => a + b, 0) / radii.length)).toBeLessThan(0.02);
    expect(smooth.has(500, 350)).toBe(true);
  });

  it("is today's at 0, and holds the places inside it at every setting", () => {
    expect(solved({ wallShape: 0 }, [hall]).outline).toEqual(solved({}, [hall]).outline);
    for (const wallShape of [1, 50, 100]) {
      const footprint = solved({ wallShape }, [{ ...hall, parentId: "city" }]);
      expect(footprint.has(503, 351), `at ${wallShape}`).toBe(true);
      expect(footprint.has(500, 350)).toBe(true);
    }
  });

  it("is smoother with every step up the slider", () => {
    const sums = [0, 40, 100].map((wallShape) => turning([{ points: buildCity(town({}, [], { wallShape }), "city")!.wall, closed: true }]));
    expect(sums[1]).toBeLessThan(sums[0]);
    expect(sums[2]).toBeLessThan(sums[1]);
  });
});

describe("a place on the wall", () => {
  it("bends a district's wall through its spot at every shape", () => {
    for (const wallShape of [undefined, 50, 100]) {
      const plain = buildCity(town({ walled: true, wallShape }, [hall]), "city")!, pinned = buildCity(town({ walled: true, wallShape }, [{ ...hall, onWall: true }]), "city")!;
      const at = pinned.markers.find(({ id }) => id === "hall")!, lines = wallOf(pinned, "old");
      expect(at.x, "the place is not moved").toBe(plain.markers.find(({ id }) => id === "hall")!.x);
      expect(away(lines, [at.x, at.y]), `shape ${wallShape}`).toBeLessThan(2);
      expect(Math.max(...lines.map(({ points }) => sharpest(points, [at.x, at.y], 40))), `bend at ${wallShape}`).toBeLessThan(45);
      expect(pinned.log.map(({ text }) => text).some((text) => /^The wall of Old Town bends (out to take in|in to run through) Hall\.$/.test(text))).toBe(true);
    }
  });

  it("skips the regular towers round it, and puts a bastion on the line", () => {
    const city = buildCity(town({ walled: true }, [{ ...hall, onWall: true }]), "city")!, at = city.markers.find(({ id }) => id === "hall")!;
    const near = wallOf(city, "old").flatMap(({ towers }) => towers).filter(([x, y]) => Math.hypot(x - at.x, y - at.y) < 14);
    expect(near).toHaveLength(1);
    expect(Math.hypot(near[0][0] - at.x, near[0][1] - at.y)).toBeLessThan(0.2);
  });

  it("breaks the wall where a landmark's footprint stands", () => {
    const city = buildCity(town({ walled: true, wallShape: 100 }, [{ id: "temple", name: "Chapel", type: "temple", x: 50.1, y: 49.73, onWall: true }]), "city")!, area = city.landmarks.find(({ id }) => id === "temple")!.area;
    const lines = wallOf(city, "old"), plain = buildCity(town({ walled: true, wallShape: 100 }, [{ id: "temple", name: "Chapel", type: "temple", x: 50.1, y: 49.73 }]), "city")!;
    expect(lines.length).toBeGreaterThan(wallOf(plain, "old").length);
    const inside = (p: Pt) => polygonHas(area, p) && nearestOnOutline(area, p[0], p[1]).d > 0.5;
    expect(lines.flatMap(({ points }) => points).filter(inside)).toHaveLength(0);
    // every stretch that stops at the footprint stops on its edge
    const ends = lines.flatMap(({ points }) => [points[0], points.at(-1)!]).filter((p) => nearestOnOutline(area, p[0], p[1]).d < 20);
    expect(ends.length).toBeGreaterThanOrEqual(2);
    expect(ends.filter((p) => nearestOnOutline(area, p[0], p[1]).d < 1.5).length).toBeGreaterThanOrEqual(2);
  });

  it("bends the city wall through its spot at every shape", () => {
    for (const wallShape of [undefined, 50, 100]) {
      const city = buildCity(town({}, [], { ...(wallShape ? { wallShape } : {}) }), "city")!;
      const pinned = buildCity({ ...town({}, [], { ...(wallShape ? { wallShape } : {}) }), places: [...town({}, [], { ...(wallShape ? { wallShape } : {}) }).places, { id: "gatehouse", name: "Gatehouse", type: "building", parentId: "city", x: 50.45, y: 50.1, onWall: true }] }, "city")!;
      const at = pinned.markers.find(({ id }) => id === "gatehouse")!;
      expect(away([{ points: pinned.wall, closed: true }], [at.x, at.y]), `shape ${wallShape}`).toBeLessThan(2);
      expect(sharpest(pinned.wall, [at.x, at.y], 40), `bend at ${wallShape}`).toBeLessThan(45);
      expect(pinned.towers.some(([x, y]) => Math.hypot(x - at.x, y - at.y) < 0.2)).toBe(true);
      expect(pinned.towers.filter(([x, y]) => Math.hypot(x - at.x, y - at.y) < 14)).toHaveLength(1);
      expect(city.walled).toBe(true);
    }
  });

  it("is ignored where there is no wall", () => {
    const base = town({}, [], { wall: "none" }), pinned = structuredClone(base);
    for (const target of [base, pinned]) target.places.push({ id: "gatehouse", name: "Gatehouse", type: "building", parentId: "city", x: 50.45, y: 50.1 });
    pinned.places.find(({ id }) => id === "gatehouse")!.onWall = true;
    expect(buildCity(pinned, "city")).toEqual(buildCity(base, "city"));
    // and a district that is not walled has none of its own: the place goes on the city's wall
    const open = buildCity(town({ walled: false }, [{ ...hall, onWall: true }]), "city")!;
    expect(open.innerWalls).toHaveLength(0);
    expect(open.log.map(({ text }) => text)).toContainEqual(expect.stringMatching(/^The wall of Collis Regis bends .* Hall\.$/));
  });
});

function polygonHas(poly: Pt[], p: Pt) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) inside = !inside;
  }
  return inside;
}
