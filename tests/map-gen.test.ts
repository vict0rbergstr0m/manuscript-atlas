import { isTreeIcon, toneOf, treeOf } from "../lib/map-style/trees";
import { polygonArea, polygonContains, polygonHull } from "d3-polygon";
import { describe, expect, it } from "vitest";
import { allowedArea, buildCity, buildWorld, canRouteRoad, clampInto, labelScale, opacityAt, rankOf, ranksOf, thresholds, featureInput, labelWidth, joinTarget, roundLength, scaleBar, toCity, toWorld, travelDays, type MapInput, type MapPlace, type Pt } from "../lib/map-gen";
import { grow, nearestOnOutline, overlaps, segDist } from "../lib/map-gen/geometry";
import { wallCrosses } from "../lib/map-gen/inner-wall";
import { solveWorld } from "../lib/map-gen/world";
import { settlementFootprint } from "../lib/map-gen/settlement";
import type { Circle } from "../lib/map-gen/union";
import { settlementSize, sliderPosition, sliderValue } from "../lib/schema/settlement";
import { placeTypes, type PlaceType } from "../lib/schema/place-types";
import { landmarkRadius, landmarkSize } from "../lib/map-gen";
import { curve } from "../app/map/sheet";
import { peakOf, peakWidth } from "../lib/map-style/peaks";

// The prototype's sample sheet (px on 1000 x 700), as percent places with explicit parents.
const slug = (s: string) => s.toLowerCase().replace(/\W+/g, "-");
const SAMPLE: [PlaceType, string, number, number, number?, string?][] = [
  ["sea", "Grey Reach", 40, 430, 320], ["port", "Saltreach", 335, 300], ["marsh", "Blackfen", 330, 565, 85],
  ["forest", "The Ashwood", 470, 200, 125], ["mountains", "The Greyspine", 790, 150, 165], ["hills", "Saddle Hills", 625, 305, 90],
  ["lake", "Stillmere", 765, 470, 55], ["forest", "Briar Weald", 885, 575, 95], ["city", "Vell", 520, 430],
  ["district", "Northern slum", 515, 390, undefined, "Vell"], ["inn", "The Lantern", 553, 450, undefined, "Vell"],
  ["district", "Temple quarter", 488, 458, undefined, "Vell"], ["town", "Harrowgate", 860, 330], ["village", "Merrow", 640, 595],
  ["castle", "Highwatch", 700, 92], ["inn", "The Drowned Rat", 395, 482],
];
const sample = (seed = 7, widthKm = 400): MapInput => ({
  seed, widthKm,
  places: SAMPLE.map(([type, name, x, y, r, parent]): MapPlace => ({
    id: slug(name), name, type, x: x / 10, y: y / 7, ...(r ? { reach: r / 10 } : {}), ...(parent ? { parentId: slug(parent) } : {}),
  })),
});

/** Cell polygons back out of a path of "M x,y L x,y Z" subpaths. */
const polys = (d: string): Pt[][] => d.split("M").filter(Boolean).map((s) => s.replace("Z", "").split("L").map((p) => p.split(",").map(Number) as Pt));
const inWater = (d: string, x: number, y: number) => polys(d).some((p) => polygonContains(p, [x, y]));
const placeAt = (inp: MapInput, id: string): Pt => { const p = inp.places.find((q) => q.id === id)!; return [p.x! * 10, p.y! * 7]; };
const settlementOutline = (circles: Circle[], id: string, seed: number, elevation: (x: number, y: number) => number) =>
  settlementFootprint(circles, id, seed, elevation, Math.PI * circles[0].r ** 2, 1000, 700).outline;

describe("map-gen world", () => {
  it("gives identical output for identical input", () => {
    expect(buildWorld(structuredClone(sample()))).toEqual(buildWorld(structuredClone(sample())));
    expect(buildWorld(sample(8))).not.toEqual(buildWorld(sample(7)));
  });

  it("puts every port beside water, or warns that none is near", () => {
    for (const seed of [7, 8, 9]) {
      const inp = sample(seed), w = buildWorld(inp), at = placeAt(inp, "saltreach");
      const near = polys(w.areas.water).some((p) => nearestOnOutline(p, ...at).d < 28);
      expect(near || w.log.some((l) => l.level === "warn" && l.text.includes("Saltreach is a port but no sea or lake is near"))).toBe(true);
    }
    const lone = buildWorld({ seed: 3, widthKm: 400, places: [{ id: "p", name: "Dry Port", type: "port", x: 50, y: 50 }] });
    expect(lone.log.some((l) => l.level === "warn" && l.text.includes("no sea or lake is near"))).toBe(true);
  });

  it("ends every river in water, at the sheet edge, or where it joins another river", () => {
    for (const seed of [7, 21, 99]) {
      const w = buildWorld(sample(seed));
      expect(w.rivers.length).toBeGreaterThan(0);
      for (const r of w.rivers) {
        const [x, y] = r.points[r.points.length - 1];
        const edge = x < 20 || y < 20 || x > w.width - 20 || y > w.height - 20;
        const joins = w.rivers.some((o) => o !== r && o.points.some((p) => p[0] === x && p[1] === y));
        expect(edge || joins || inWater(w.areas.water, x, y)).toBe(true);
      }
    }
  });

  it("keeps the terrain unchanged under a settlement dropped in the sea", () => {
    const inp: MapInput = { seed: 5, widthKm: 400, places: [
      { id: "sea", name: "Deep Sea", type: "sea", x: 50, y: 50, reach: 30 },
      { id: "v", name: "Lonely", type: "village", x: 50, y: 50 },
    ] };
    const w = buildWorld(inp);
    expect(w.areas.water).toEqual(buildWorld({ ...inp, places: inp.places.slice(0, 1) }).areas.water);
    expect(inWater(w.areas.water, 500, 350)).toBe(true);
    expect(inWater(w.areas.water, 380, 350)).toBe(true);
  });

  it("shapes new city walls to their terrain and keeps the city in place", () => {
    const city: MapPlace = { id: "city", name: "City", type: "city", x: 50, y: 50 };
    const land: MapInput = { seed: 5, widthKm: 400, places: [city] };
    const coast: MapInput = { ...land, places: [city, { id: "sea", name: "Sea", type: "sea", x: 43, y: 50, reach: 10 }] };
    const a = buildWorld(land), b = buildWorld(coast);
    const wall = a.walls.find(({ placeId }) => placeId === "city")!.points;
    const radii = wall.map(([x, y]) => Math.hypot(x - 500, y - 350));
    expect((Math.max(...radii) - Math.min(...radii)) / Math.max(...radii)).toBeGreaterThan(0.1);
    expect(b.walls.find(({ placeId }) => placeId === "city")!.points).not.toEqual(wall);
    expect(b.markers.find(({ id }) => id === "city")).toMatchObject({ x: 500, y: 350 });
    const detail = buildCity(coast, "city")!;
    const worldWall = b.walls.find(({ placeId }) => placeId === "city")!.points;
    expect(detail.wall).toHaveLength(worldWall.length);
    detail.wall.forEach(([x, y], i) => {
      expect(Math.abs(x - ((worldWall[i][0] - 500) * detail.zoom + 500))).toBeLessThan(0.3);
      expect(Math.abs(y - ((worldWall[i][1] - 350) * detail.zoom + 350))).toBeLessThan(0.3);
    });
    const child: MapPlace = { id: "ward", name: "Ward", type: "district", parentId: "city", x: 53, y: 51 };
    const expanded = buildWorld({ ...coast, places: [...coast.places, child] });
    expect(polygonContains(expanded.walls.find(({ placeId }) => placeId === "city")!.points, [530, 357])).toBe(false);
    expect(expanded.log.some((entry) => entry.level === "warn" && entry.text.includes("Saved positions have not moved"))).toBe(true);
  });

  it("keeps an offshore marker and warns instead of creating land or a fallback city", () => {
    const sea: MapPlace = { id: "sea", name: "Sea", type: "sea", x: 50, y: 50, reach: 30 };
    const base = solveWorld({ seed: 5, widthKm: 400, places: [sea] });
    const withCity = solveWorld({ seed: 5, widthKm: 400, places: [sea, { id: "city", name: "City", type: "city", x: 50, y: 50 }] });
    expect(withCity.e).toEqual(base.e);
    expect(withCity.water).toEqual(base.water);
    expect(withCity.world.markers.find(({ id }) => id === "city")).toMatchObject({ x: 500, y: 350 });
    expect(withCity.world.walls).toEqual([]);
    expect(withCity.world.log.some(({ level, text }) => level === "warn" && text.includes("no nearby land"))).toBe(true);
    const detail = buildCity({ seed: 5, widthKm: 400, places: [sea, { id: "city", name: "City", type: "city", x: 50, y: 50 }] }, "city")!;
    expect(detail.wall).toEqual([]);
    expect(detail.blocks).toEqual([]);
    expect(detail.log.some(({ level, text }) => level === "warn" && text.includes("no nearby land"))).toBe(true);
    expect(inWater(detail.areas.water, 500, 350)).toBe(true);
  });

  it("grows a visibly non-convex city rather than another rounded hull", () => {
    const sources = [{ x: 500, y: 350, r: 26 }];
    const outline = settlementOutline(sources, "city", 5, () => 0.3)!;
    const area = Math.abs(polygonArea(outline)), hullArea = Math.abs(polygonArea(polygonHull(outline)!));
    expect(area / hullArea).toBeLessThan(0.97);
    expect(area).toBeGreaterThan(Math.PI * 26 ** 2 * 0.8);
    expect(outline).toEqual(settlementOutline(sources, "city", 5, () => 0.3));
    expect(outline).not.toEqual(settlementOutline(sources, "city", 6, () => 0.3));
  });

  it.each([1, 5, 11, 42])("keeps a substantial filled footprint across seeds (%s)", (seed) => {
    const outline = settlementOutline([{ x: 500, y: 350, r: 26 }], "city", seed, () => 0.3)!;
    const area = Math.abs(polygonArea(outline));
    const width = Math.max(...outline.map(([x]) => x)) - Math.min(...outline.map(([x]) => x));
    const height = Math.max(...outline.map(([, y]) => y)) - Math.min(...outline.map(([, y]) => y));
    expect(area).toBeGreaterThan(Math.PI * 26 ** 2 * 0.8);
    expect(area / (width * height)).toBeGreaterThan(0.55);
  });

  it.each(["city", "town", "port"] as const)("uses the grown footprint for a %s's detailed map", (type) => {
    const input: MapInput = { seed: 5, widthKm: 400, places: [{ id: "city", name: "City", type, x: 50, y: 50 }] };
    const outline = buildCity(input, "city")!.wall;
    expect(Math.abs(polygonArea(outline)) / Math.abs(polygonArea(polygonHull(outline)!))).toBeLessThan(0.97);
  });

  it("grows along the literal coastline and away from steep ground", () => {
    const sources = [{ x: 495, y: 350, r: 26 }];
    const coast = settlementOutline(sources, "city", 5, (x) => x >= 500 ? -0.5 : 0.3)!;
    const east = Math.max(...coast.map(([x]) => x)), west = Math.min(...coast.map(([x]) => x));
    expect(east).toBeLessThan(501);
    expect(east).toBeGreaterThan(498);
    expect(495 - west).toBeGreaterThan((east - 495) * 2);
    const mountain = settlementOutline(sources, "city", 5, (x) => 0.3 + Math.max(0, x - 500) * 0.12)!;
    const plain = settlementOutline(sources, "city", 5, () => 0.3)!;
    expect(Math.max(...mountain.map(([x]) => x))).toBeLessThan(Math.max(...plain.map(([x]) => x)) - 5);
  });

  it("grows on nearby land when the marker is in water, without building across the sea", () => {
    const outline = settlementOutline([{ x: 505, y: 350, r: 26 }], "city", 5, (x) => x >= 500 ? -0.5 : 0.3)!;
    expect(outline).not.toBeNull();
    expect(Math.max(...outline.map(([x]) => x))).toBeLessThan(501);
    expect(Math.abs(polygonArea(outline))).toBeGreaterThan(500);
  });

  it.each(["city", "town", "port", "village", "castle"] as const)("never changes elevation, coastlines or rivers for a %s, including its blobs", (type) => {
    const terrain: MapPlace[] = [
      { id: "sea", name: "Sea", type: "sea", x: 40, y: 50, reach: 25 },
      { id: "hills", name: "Hills", type: "hills", x: 70, y: 50, reach: 10 },
    ];
    const input: MapInput = { seed: 5, widthKm: 400, places: terrain };
    const base = solveWorld(input);
    const city = solveWorld({ ...input, places: [...terrain, { id: "city", name: "City", type, x: 50, y: 50, blobs: [{ x: 45, y: 50, reach: 3 }] }] });
    expect(city.e).toEqual(base.e);
    expect(city.water).toEqual(base.water);
    expect(city.world.coast).toEqual(base.world.coast);
    expect(city.world.rivers).toEqual(base.world.rivers);
  });

  it("does not reclaim water around a city placed on an existing shore", () => {
    const terrain: MapPlace = { id: "sea", name: "Sea", type: "sea", x: 40, y: 50, reach: 20 };
    const base = solveWorld({ seed: 5, widthKm: 400, places: [terrain] });
    const edge = base.mesh.pts.findIndex((_, i) => !base.water[i] && base.mesh.nb[i].some((j) => base.water[j]));
    expect(edge).toBeGreaterThanOrEqual(0);
    const [x, y] = base.mesh.pts[edge];
    const city = solveWorld({ seed: 5, widthKm: 400, places: [terrain, { id: "city", name: "City", type: "city", x: x / 10, y: y / 7 }] });
    expect(city.water).toEqual(base.water);
    expect(city.world.walls.some(({ placeId }) => placeId === "city")).toBe(true);
    expect(city.world.log.some(({ text }) => text.includes("Ground was raised around City"))).toBe(false);
  });

  it("scales road lengths and travel time by the map width", () => {
    const a = buildWorld(sample(7, 400)), b = buildWorld(sample(7, 800));
    expect(a.roads.length).toBe(5);
    a.roads.forEach((r, i) => {
      const len = r.points.reduce((s, p, k) => (k ? s + Math.hypot(p[0] - r.points[k - 1][0], p[1] - r.points[k - 1][1]) : 0), 0);
      expect(r.km).toBeCloseTo((len * 400) / 1000, 0);
      expect(b.roads[i].km).toBeCloseTo(r.km * 2, 0);
      expect(travelDays(r.km, "foot")).toBeCloseTo(r.km / 30);
      expect(travelDays(r.km, "horse")).toBeCloseTo(r.km / 60);
      expect(a.log.some((l) => l.text.includes(`${Math.round(r.km)} km by road`))).toBe(true);
    });
    expect(travelDays(150, "ship")).toBe(1);
  });

  it("builds the 16-place sample quickly", () => {
    const t0 = performance.now(), w = buildWorld(sample(123456));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1000);
    expect(w.markers.length).toBeGreaterThan(5);
    expect(w.walls.some((x) => x.placeId === "vell" && x.kind === "wall")).toBe(true);
  });

  it.each([0, 6])("builds 60 places plus %s crossroads quickly once the mesh is warm", (junctions) => {
    const places: MapPlace[] = [];
    const kinds: PlaceType[] = ["sea", "forest", "mountains", "hills", "marsh", "lake"];
    for (let i = 0; i < 12; i++) places.push({ id: `t${i}`, name: `Terrain ${i}`, type: kinds[i % 6], x: 8 + ((i * 37) % 84), y: 8 + ((i * 53) % 84) });
    for (let i = 0; i < 12; i++) places.push({ id: `s${i}`, name: `Place ${i}`, type: (["city", "town", "village", "port", "castle"] as const)[i % 5], x: 5 + ((i * 29) % 90), y: 5 + ((i * 41) % 90) });
    for (let i = 0; i < 36; i++) places.push({ id: `i${i}`, name: `Inner ${i}`, type: (["district", "inn", "temple"] as const)[i % 3], parentId: i % 4 ? `s${(i * 5) % 12 & ~3}` : undefined, x: i % 4 === 1 ? undefined : 5 + ((i * 17) % 90), y: 5 + ((i * 23) % 90) });
    for (let i = 0; i < junctions; i++) places.push({ id: `j${i}`, name: `Junction ${i}`, type: "crossroads", x: 25 + i % 3 * 25, y: i < 3 ? 30 : 70 });
    buildWorld({ seed: 31, widthKm: 400, places: places.slice(0, 3) });
    const t0 = performance.now();
    buildWorld({ seed: 31, widthKm: 400, places });
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe("land features", () => {
  const sea: MapPlace = { id: "sea", name: "Sea", type: "sea", x: 50, y: 50, reach: 30 };
  const land: MapPlace = { id: "land", name: "Island", type: "land", x: 50, y: 50, reach: 8 };
  const input = (places: MapPlace[]): MapInput => ({ seed: 5, widthKm: 400, places });
  const wet = (g: ReturnType<typeof solveWorld>, x: number, y = 350) => g.water[g.mesh.del.find(x, y)];

  it("raises an island in deep sea without adding hills or changing distant terrain", () => {
    const base = solveWorld(input([sea])), island = solveWorld(input([sea, land]));
    expect(wet(base, 500)).toBe(1);
    expect(wet(island, 500)).toBe(0);
    expect(wet(island, 380)).toBe(1);
    expect(island.e[island.mesh.del.find(380, 350)]).toBe(base.e[base.mesh.del.find(380, 350)]);
    expect(island.world.areas.shade).toEqual({ dark: ["", ""], light: ["", ""] });
    expect(island.world.ridges).toEqual([]);
    expect(island.e).toEqual(solveWorld(input([land, sea])).e);
    expect(solveWorld(input([land])).e).toEqual(solveWorld(input([])).e);
  });

  it("uses reach and overlapping blobs to grow connected land", () => {
    const small = solveWorld(input([sea, { ...land, reach: 2 }]));
    const large = solveWorld(input([sea, { ...land, reach: 12 }]));
    expect([...large.water].filter((v) => !v).length).toBeGreaterThan([...small.water].filter((v) => !v).length);
    const shaped = solveWorld(input([sea, { ...land, blobs: [{ x: 57, y: 50, reach: 8 }] }]));
    expect(wet(shaped, 535)).toBe(0);
    expect(wet(shaped, 570)).toBe(0);
    expect(wet(solveWorld(input([sea, land])), 570)).toBe(1);
  });

  it("allows lakes within islands and cities on land without cities raising the terrain", () => {
    const lake: MapPlace = { id: "lake", name: "Lake", type: "lake", x: 50, y: 50, reach: 2 };
    const island = { ...land, reach: 12 };
    const withLake = solveWorld(input([sea, island, lake]));
    expect(wet(withLake, 500)).toBe(1);
    expect(wet(withLake, 540)).toBe(0);
    expect(withLake.e).toEqual(solveWorld(input([lake, island, sea])).e);
    const base = solveWorld(input([sea, island]));
    const city = solveWorld(input([sea, island, { id: "city", name: "City", type: "city", x: 50, y: 50 }]));
    expect(city.e).toEqual(base.e);
    expect(city.outlines.has("city")).toBe(true);
  });
});

describe("population-sized settlements", () => {
  const place: MapPlace = { id: "city", name: "City", type: "city", x: 50, y: 50 };
  const world = (population: number, density: number, widthKm = 400) =>
    buildWorld({ seed: 5, widthKm, places: [{ ...place, population, density }] });

  it("measures population/density area instead of a fixed pixel radius", () => {
    const base = world(30000, 10000).settlements.city;
    expect(base.areaKm2).toBeCloseTo(3, 1);
    expect(world(60000, 10000).settlements.city.areaKm2 / base.areaKm2).toBeCloseTo(2, 1);
    expect(world(30000, 20000).settlements.city.areaKm2 / base.areaKm2).toBeCloseTo(0.5, 1);
    for (const width of [40, 1000, 100000]) {
      const info = world(30000, 10000, width).settlements.city;
      expect(Math.abs(info.areaKm2 - 3) / 3).toBeLessThan(0.05);
      expect(Math.abs(polygonArea(info.outline)) * (width / 1000) ** 2).toBeCloseTo(info.areaKm2, 4);
    }
  });

  it("keeps small villages measurable and uses type presets only when no estimate exists", () => {
    for (const seed of [5, 17]) for (const type of ["city", "town", "port", "village"] as const) {
      const input: MapInput = { seed, widthKm: 400, heightKm: 400, places: [{ ...place, type }] };
      const expected = settlementSize(type).areaKm2, actual = buildWorld(input).settlements.city.areaKm2;
      expect(Math.abs(actual - expected) / expected).toBeLessThan(0.05);
    }
    const tiny = world(50, 50000, 100000).settlements.city;
    expect(tiny.outline.length).toBeGreaterThan(3);
    expect(Math.abs(tiny.areaKm2 - 0.001) / 0.001).toBeLessThan(0.05);
    expect(curve.closed(tiny.outline)).toMatch(/500\.000[0-9]/);
  });

  it("counts holes as water, not inhabited area, and reports a finite island's shortfall", () => {
    const lake = (x: number, y: number) => Math.hypot(x - 53, y - 50) < 1 ? -1 : 0.3;
    const shape = settlementFootprint([{ x: 50, y: 50, r: 10 }], "city", 5, lake, 300, 100, 100);
    expect(shape.holes.length).toBeGreaterThan(0);
    expect(shape.has(53, 50)).toBe(false);
    expect(Math.abs(shape.area - 300) / 300).toBeLessThan(0.05);
    expect(Math.abs(polygonArea(shape.outline))).toBeGreaterThan(shape.area);
    const island = settlementFootprint([{ x: 50, y: 50, r: 5 }], "city", 5,
      (x, y) => Math.hypot(x - 50, y - 50) < 1 ? 0.3 : -1, 100, 100, 100);
    expect(island.area).toBeGreaterThan(0);
    expect(island.area).toBeLessThan(5);
  });

  it("keeps the fitted detail scale and conversions accurate for tiny cities", () => {
    const input: MapInput = { seed: 5, widthKm: 100000, heightKm: 70000, places: [{ ...place, population: 50, density: 50000 }] };
    const city = buildCity(input, "city")!;
    expect(city.zoom).toBeGreaterThan(4);
    expect(city.wall.length).toBeGreaterThan(3);
    const point = [50.000001, 50.000002] as const;
    const detail = toCity(city, ...point), back = toWorld(city, ...detail);
    expect(back[0]).toBeCloseTo(point[0], 10);
    expect(back[1]).toBeCloseTo(point[1], 10);
    expect(buildCity({ ...input, places: [{ ...input.places[0], population: 100 }] }, "city", city.zoom)!.zoom).toBe(city.zoom);
    expect(sliderValue(sliderPosition(5000, 250, 50000), 250, 50000)).toBe(5000);
    const area = allowedArea({ ...input, places: [...input.places, { id: "inn", name: "Inn", type: "inn", parentId: "city" }] }, "inn")!;
    const inside = clampInto(area, 51, 51);
    expect(inside.moved).toBe(true);
    expect(clampInto(area, inside.x, inside.y).moved).toBe(false);
  });

  it("keeps settlement capacity warnings available on both map views", () => {
    const input: MapInput = { seed: 5, widthKm: 400, places: [
      { id: "sea", name: "Sea", type: "sea", x: 50, y: 50 },
      place,
    ] };
    const world = buildWorld(input), city = buildCity(input, "city")!;
    const warning = world.log.find(({ text }) => text.includes("too little connected dry ground"));
    expect(warning).toBeDefined();
    expect(city.log).toContainEqual(warning);
    expect(joinTarget(input, 50, 50)).toBeUndefined();
  });
});

describe("road controls", () => {
  const a: MapPlace = { id: "a", name: "West", type: "town", x: 25, y: 50 };
  const b: MapPlace = { id: "b", name: "East", type: "village", x: 75, y: 50 };
  const junction: MapPlace = { id: "j", name: "Crossroads", type: "crossroads", x: 50, y: 55 };
  const input = (places: MapPlace[], roads?: MapInput["roads"]): MapInput => ({ seed: 5, widthKm: 400, places, roads });

  it("omits manual-only places from automatic connections but still allows author roads", () => {
    const places = [a, { ...b, autoRoads: false }, { id: "c", name: "South", type: "village" as const, x: 50, y: 75 }];
    expect(buildWorld(input(places)).roads).toHaveLength(1);
    expect(buildWorld(input(places)).roads.every((road) => road.fromId !== b.id && road.toId !== b.id)).toBe(true);
    const allOff = [a, b].map((p) => ({ ...p, autoRoads: false }));
    expect(buildWorld(input(allOff)).roads).toEqual([]);
    const manual = buildWorld(input(allOff, [{ id: "r", fromId: "a", toId: "b" }]));
    expect(manual.roads).toHaveLength(1);
    expect(manual.roads[0].roadId).toBe("r");
    const toJunction = buildWorld(input([{ ...a, autoRoads: false }, junction], [{ id: "r-j", fromId: "a", toId: "j" }]));
    expect(toJunction.roads).toHaveLength(1);
    expect(toJunction.roads[0]).toMatchObject({ roadId: "r-j", fromId: "a", toId: "j" });
  });

  it("prefers nearby crossroads, anchors rendered curves there and follows moved junctions", () => {
    const baseline = solveWorld(input([a, b]));
    const moved = { ...junction, y: 45 };
    for (const point of [junction, moved]) {
      const solved = solveWorld(input([a, b, point])), road = solved.world.roads[0];
      expect(road.junctionIndex).toBeDefined();
      const at = road.points[road.junctionIndex!];
      expect(at).toEqual([point.x! * 10, point.y! * 7]);
      expect(curve.road(road.points, road.junctionIndex)).toContain(`M${at[0]},${at[1]}`);
      expect(solved.e).toEqual(baseline.e);
      expect(solved.world.roads).toHaveLength(1);
      expect(solved.world.markers.find(({ id }) => id === point.id)?.icon).toBe("g-crossroads");
    }
    expect(buildWorld(input([junction])).roads).toEqual([]);
  });

  it("does not force distant or wet crossroads into a route and restores routes when removed", () => {
    const baseline = buildWorld(input([a, b]));
    const far = buildWorld(input([a, b, { ...junction, y: 90 }]));
    expect(far.roads[0].junctionIndex).toBeUndefined();
    expect(far.log.some(({ level, placeId }) => level === "warn" && placeId === "j")).toBe(true);
    const sea: MapPlace = { id: "sea", name: "Sea", type: "sea", x: 50, y: 20, reach: 10 };
    const dryRoad = buildWorld(input([a, b, sea])), wet = buildWorld(input([a, b, sea, { ...junction, y: 20 }]));
    expect(wet.roads).toEqual(dryRoad.roads);
    expect(wet.log.some(({ text }) => text.includes("on water and cannot guide"))).toBe(true);
    expect(buildWorld(input([a, b])).roads).toEqual(baseline.roads);
  });
});

describe("map-gen city", () => {
  it("cuts one gate per road that reaches a walled city", () => {
    const inp = sample(), w = buildWorld(inp), n = w.roads.filter((r) => r.fromId === "vell" || r.toId === "vell").length;
    expect(n).toBeGreaterThan(0);
    const c = buildCity(inp, "vell")!;
    expect(c.walled).toBe(true);
    expect(c.gates).toHaveLength(n);
    expect(c.gates.every((g) => g.street)).toBe(true);
    expect(c.markers.map((m) => m.id)).toContain("the-lantern");
    expect(buildCity(inp, "merrow")).toBeNull();
  });

  it("maps drops between the world and the city view", () => {
    const c = buildCity(sample(), "vell")!, [x, y] = toCity(c, 55, 70);
    expect(toWorld(c, x, y)[0]).toBeCloseTo(55);
    expect(toWorld(c, x, y)[1]).toBeCloseTo(70);
    expect(toCity(c, c.center.x, c.center.y)).toEqual([50, 50]);
  });

  it("lays out unplaced inner places stably and gives rooms no spot", () => {
    const inp: MapInput = { seed: 3, widthKm: 400, places: [
      { id: "city", name: "Test City", type: "city", x: 50, y: 50 },
      { id: "north", name: "North Ward", type: "district", parentId: "city", conditions: [{ to: "city", direction: "n" }] },
      { id: "south", name: "South Ward", type: "district", parentId: "city" },
      { id: "inn", name: "The Inn", type: "inn", parentId: "north" },
      { id: "building", name: "Town Hall", type: "building", parentId: "south" },
      { id: "room", name: "Back Room", type: "room", parentId: "building" },
    ] };
    const a = buildCity(inp, "city")!, b = buildCity(structuredClone(inp), "city")!;
    expect(a.autoPlaced.north).toBeDefined();
    expect(a.autoPlaced.south).toBeDefined();
    expect(a.autoPlaced.inn).toBeDefined();
    expect(a.autoPlaced.building).toBeDefined();
    expect(a.autoPlaced.room).toBeUndefined();
    expect(a.markers.map((marker) => marker.id)).not.toContain("room");
    expect(a.markers.filter((marker) => marker.auto)).toEqual(b.markers.filter((marker) => marker.auto));
  });
});

describe("map-gen district walls", () => {
  const city = (walled?: boolean, seed = 3): MapInput => ({ seed, widthKm: 400, places: [
    { id: "city", name: "Collis Regis", type: "city", x: 50, y: 50 }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 },
    { id: "old", name: "Old Town", type: "district", parentId: "city", conditions: [{ to: "city", direction: "e" }], ...(walled === undefined ? {} : { walled }) },
    { id: "new", name: "New Town", type: "district", parentId: "city", conditions: [{ to: "city", direction: "w" }] },
  ], roads: [{ id: "r", fromId: "city", toId: "far" }] });
  const { innerWalls: _, ...rest } = buildCity(city(), "city")!;

  const check = (c: NonNullable<ReturnType<typeof buildCity>>) => {
    for (const w of c.innerWalls) {
      for (const p of w.points) expect(polygonContains(c.wall, p) || nearestOnOutline(c.wall, ...p).d < 1.5).toBe(true);
      if (!w.closed) for (const end of [w.points[0], w.points.at(-1)!]) expect(nearestOnOutline(c.wall, ...end).d).toBeLessThan(1.5);
      // the part drawn is clear of blocks
      for (const block of c.blocks) expect(wallCrosses(block, w.points, w.closed)).toBe(false);
    }
  };

  it("draws lines that end on the city wall where the district touches it, deterministically", () => {
    const c = buildCity(city(true), "city")!, again = buildCity(city(true), "city")!;
    expect(c.innerWalls.length).toBeGreaterThan(0);
    expect(c.innerWalls.every((w) => w.id === "old" && !w.closed && w.points.length > 3)).toBe(true);
    check(c);
    expect(c.innerWalls.flatMap((w) => w.towers).length).toBeGreaterThan(0);
    expect(c.innerWalls).toEqual(again.innerWalls);
    expect(c.log.some(({ text }) => text.includes("Old Town has its own wall"))).toBe(true);
  });

  it("closes the loop when the district does not touch the city wall", () => {
    const c = buildCity({ seed: 5, widthKm: 400, places: [
      { id: "city", name: "Collis Regis", type: "city", x: 50, y: 50 }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 },
      { id: "old", name: "Old Town", type: "district", parentId: "city", x: 50.1, y: 50, walled: true, blobs: [{ x: 50, y: 50, reach: 0.15 }] },
    ], roads: [{ id: "r", fromId: "city", toId: "far" }] }, "city")!;
    const loop = c.innerWalls.find((w) => w.closed)!;
    expect(loop).toBeDefined();
    for (const p of loop.points) expect(polygonContains(c.wall, p)).toBe(true);
    for (const block of c.blocks) expect(wallCrosses(block, loop.points, true)).toBe(false);
  });

  it("leaves everything else alone when no district is walled", () => {
    for (const walled of [undefined, false]) {
      const { innerWalls, ...other } = buildCity(city(walled), "city")!;
      expect(innerWalls).toEqual([]);
      expect(other).toEqual(rest);
    }
  });

  it("puts a gate where a main street crosses the wall", () => {
    const found = [3, 5, 7, 9, 11].map((seed) => buildCity(city(true, seed), "city")!);
    expect(found.some((c) => c.gates.some(({ street }) => street) && c.innerWalls.some((w) => w.gates.length))).toBe(true);
  });
});

describe("map-gen containment", () => {
  const base = (): MapInput => ({ seed: 11, widthKm: 400, places: [
    { id: "vell", name: "Vell", type: "city", x: 50, y: 50 },
    { id: "slum", name: "Northern slum", type: "district", parentId: "vell", x: 51, y: 48 },
    { id: "inn", name: "The Lantern", type: "inn", parentId: "vell" },
    { id: "other", name: "Merrow", type: "village", x: 80, y: 80 },
    { id: "free", name: "Wanderer", type: "inn", x: 52, y: 52 },
  ] });

  it("does not place inner children on the world map", () => {
    const w = buildWorld(base()), wall = w.walls.find((x) => x.placeId === "vell")!;
    expect(w.autoPlaced.inn).toBeUndefined();
    expect(w.autoPlaced.slum).toBeUndefined();
    expect(w.markers.find((m) => m.id === "inn")).toBeUndefined();
    expect(wall).toBeDefined();
  });

  it("moves an outside point into the allowed area and leaves an inside one alone", () => {
    const inp = base(), area = allowedArea(inp, "inn")!;
    expect(area).toBeTruthy();
    const out = clampInto(area, 95, 95);
    expect(out.moved).toBe(true);
    expect(clampInto(area, out.x, out.y).moved).toBe(false);
    expect(Math.hypot((out.x - 50) * 10, (out.y - 50) * 7)).toBeLessThan(80);
    expect(clampInto(area, 50, 50)).toEqual({ x: 50, y: 50, moved: false });
    expect(allowedArea(inp, "vell")).toBeNull();
    const circle = allowedArea({ ...inp, places: [...inp.places, { id: "room", name: "Back room", type: "room", parentId: "free" }] }, "room")!;
    expect(circle).toMatchObject({ kind: "circle", r: 30 });
    expect(clampInto(circle, 90, 10).moved).toBe(true);
  });

  it("uses the terrain-shaped city wall when constraining a child", () => {
    const inp = base(), withoutInn = { ...inp, places: inp.places.filter(({ id }) => id !== "inn") };
    const area = allowedArea(inp, "inn")!;
    expect(area.kind).toBe("polygon");
    if (area.kind !== "polygon") return;
    // the ground the city may grow to, which holds its present outline
    const solved = solveWorld(withoutInn), cap = solved.capFootprints.get("vell")!();
    expect(area.points).toEqual(cap.outline);
    expect(cap.area).toBeGreaterThan(solved.footprints.get("vell")!.area * 2);
    expect(solved.lay.hulls.get("vell")!.every(([x, y]) => cap.has(x, y) || nearestOnOutline(cap.outline, x, y).d < 3)).toBe(true);
  });

  it("offers the nearby city or town to a parentless drop", () => {
    const inp = base();
    expect(joinTarget(inp, 50.5, 50.5)).toBe("vell");
    expect(joinTarget(inp, 90, 10)).toBeUndefined();
  });
});

describe("map-gen labels", () => {
  const inside = (labels: ReturnType<typeof buildWorld>["labels"], width = 1000) => labels.every((l) => {
    const w = labelWidth(l), from = l.kind === "settlement" ? l.x : l.x - w / 2;
    return from >= 0 && from + w <= width;
  });

  it("keeps long sea and terrain names on the sheet near the edge", () => {
    const edge: MapInput = { seed: 4, widthKm: 400, places: [
      { id: "sound", name: "The Whispering Sound", type: "sea", x: 2, y: 50, reach: 20 },
      { id: "waste", name: "Ashen Wastes of Morrow", type: "hills", x: 99, y: 10, reach: 8 },
      { id: "hold", name: "Thornwatch Hold", type: "village", x: 97, y: 95 },
    ] };
    const labels = buildWorld(edge).labels;
    expect(labels).toHaveLength(3);
    expect(inside(labels)).toBe(true);
  });

  it("keeps every label of the sample world and its cities on the sheet", () => {
    for (const seed of [7, 8]) {
      const inp = sample(seed);
      expect(inside(buildWorld(inp).labels)).toBe(true);
      for (const id of ["vell", "saltreach", "harrowgate"]) expect(inside(buildCity(inp, id)!.labels)).toBe(true);
    }
  });
});

describe("map-gen realms and regions", () => {
  // Celum on the west, Tristas on the east, a mountain range between them.
  const kingdoms = (seed = 7, extra: MapPlace[] = []): MapInput => ({ seed, widthKm: 400, places: [
    { id: "greyspine", name: "The Greyspine", type: "mountains", x: 50, y: 50, reach: 9 },
    { id: "celum", name: "Celum", type: "realm" }, { id: "tristas", name: "Tristas", type: "realm" },
    { id: "arn", name: "Arn", type: "town", parentId: "celum", x: 36, y: 50 }, { id: "ost", name: "Ost", type: "village", parentId: "celum", x: 39, y: 45 },
    { id: "bell", name: "Bell", type: "town", parentId: "tristas", x: 64, y: 50 }, { id: "fenn", name: "Fenn", type: "village", parentId: "tristas", x: 61, y: 55 },
    ...extra,
  ] });
  const cells = (d: string) => new Set(d.split("M").filter(Boolean));

  it("is deterministic", () => {
    const a = buildWorld(structuredClone(kingdoms())), b = buildWorld(structuredClone(kingdoms()));
    expect(a.territories).toEqual(b.territories);
    expect(a.borders).toEqual(b.borders);
    expect(a.territories.map((t) => t.id)).toEqual(["celum", "tristas"]);
    expect(a.territories.every((t) => /^#[0-9a-f]{6}$/.test(t.color) && t.area > 0)).toBe(true);
    expect(a.territories.map((t) => t.members)).toEqual([2, 2]);
    expect(a.labels.filter((l) => l.kind === "realm").map((l) => l.text)).toEqual(["Celum", "Tristas"]);
    expect(a.borders.some((b) => b.kind === "realm")).toBe(true);
  });

  it("lets two realms meet on a mountain range and says so", () => {
    for (const seed of [1, 7, 21]) {
      const inp = kingdoms(seed), s = solveWorld(inp), { mesh, e } = s, { deep } = s.claim;
      expect(s.world.log.map((l) => l.text)).toContain("Celum and Tristas meet along The Greyspine.");
      let high = 0, all = 0;
      for (let i = 0; i < mesh.n; i++) for (const m of mesh.nb[i]) if (m > i && deep[i] >= 0 && deep[m] >= 0 && deep[i] !== deep[m]) { all++; if ((e[i] + e[m]) / 2 > 0.45) high++; }
      expect(all).toBeGreaterThan(0);
      expect(high / all).toBeGreaterThan(0.5);
    }
  });

  it("never claims water, nor land far from every settlement", () => {
    const inp = kingdoms(7, [{ id: "sea", name: "Grey Reach", type: "sea", x: 10, y: 50, reach: 14 }]);
    const s = solveWorld(inp), { mesh, water } = s;
    expect(water.some((w) => w)).toBe(true);
    for (let i = 0; i < mesh.n; i++) if (s.claim.deep[i] >= 0) expect(water[i]).toBe(0);
    const lone = solveWorld({ seed: 7, widthKm: 400, places: [{ id: "k", name: "K", type: "realm" }, { id: "v", name: "V", type: "village", parentId: "k", x: 10, y: 10 }] });
    expect(lone.claim.deep[lone.mesh.del.find(900, 600)]).toBe(-1);
    expect(lone.claim.deep[lone.mesh.del.find(100, 70)]).toBe(0);
  });

  it("keeps a region inside its realm and draws a fainter border for it", () => {
    const inp = kingdoms(7);
    inp.places.push({ id: "march", name: "Western March", type: "region", parentId: "celum" });
    for (const p of inp.places) if (p.id === "ost") p.parentId = "march";
    const w = buildWorld(inp), realm = w.territories.find((t) => t.id === "celum")!, region = w.territories.find((t) => t.id === "march")!;
    expect(region.kind).toBe("region");
    expect(region.members).toBe(1);
    expect(realm.members).toBe(2);
    const inRealm = cells(realm.d);
    expect([...cells(region.d)].every((c) => inRealm.has(c))).toBe(true);
    expect(cells(region.d).size).toBeLessThan(inRealm.size);
    expect(w.borders.some((b) => b.kind === "region")).toBe(true);
    expect(w.labels.find((l) => l.id === "march")?.kind).toBe("region");
  });

  it("warns when a settlement stands in another realm's land", () => {
    const stray: MapPlace = { id: "vell", name: "Vell", type: "town", parentId: "tristas", x: 34, y: 54 };
    const w = buildWorld(kingdoms(7, [stray]));
    expect(w.log).toContainEqual({ level: "warn", text: "Vell belongs to Tristas but stands in Celum's land." });
    expect(buildWorld(kingdoms()).log.some((l) => l.level === "warn")).toBe(false);
    // Two lone neighbours have no land of their own to compare with, so nothing is flagged.
    const pair = buildWorld({ seed: 7, widthKm: 400, places: [
      { id: "a", name: "A", type: "realm" }, { id: "b", name: "B", type: "realm" },
      { id: "x", name: "X", type: "village", parentId: "a", x: 40, y: 50 }, { id: "y", name: "Y", type: "village", parentId: "b", x: 50, y: 50 },
    ] });
    expect(pair.log.some((l) => l.level === "warn")).toBe(false);
  });

  it("offers the realm, or its region, to a settlement dropped in its land", () => {
    const inp = kingdoms(7, [{ id: "stray", name: "Stray", type: "village", x: 90, y: 20 }]);
    expect(joinTarget(inp, 34, 46, { id: "stray", type: "village" })).toBe("celum");
    expect(joinTarget(inp, 66, 54, { id: "stray", type: "village" })).toBe("tristas");
    expect(joinTarget(inp, 90, 20, { id: "stray", type: "village" })).toBeUndefined();
    inp.places.push({ id: "march", name: "Western March", type: "region", parentId: "celum" });
    for (const p of inp.places) if (p.id === "ost") p.parentId = "march";
    expect(joinTarget(inp, 39, 38, { id: "stray", type: "village" })).toBe("march");
    // The place's own old spot no longer claims land, and other types still join cities.
    expect(joinTarget(inp, 90, 20, { id: "arn", type: "town" })).toBeUndefined();
  });

  it("does not clamp or auto-place children of a realm", () => {
    const inp = kingdoms(7, [{ id: "mark", name: "Mark", type: "realm", x: 20, y: 20 }, { id: "far", name: "Far", type: "village", parentId: "mark" }]);
    inp.places.push({ id: "ward", name: "Ward", type: "village", parentId: "mark", x: 80, y: 80 });
    expect(allowedArea(inp, "ward")).toBeNull();
    expect(buildWorld(inp).autoPlaced.far).toBeUndefined();
  });
});

describe("map-gen city buildings", () => {
  it("draws a building and lists a room without giving it a marker or spot", () => {
    const inp: MapInput = { seed: 4, widthKm: 400, places: [
      { id: "port", name: "Port", type: "port", x: 50, y: 50 },
      { id: "office", name: "Harbor Office", type: "building", parentId: "port", x: 51, y: 52 },
      { id: "back", name: "Back Room", type: "room", parentId: "office", x: 50, y: 49 },
    ] };
    const c = buildCity(inp, "port")!;
    expect(c.markers.map((m) => m.id)).toEqual(expect.arrayContaining(["office"]));
    expect(c.markers.map((m) => m.id)).not.toContain("back");
    expect(c.labels.map((l) => l.text)).toEqual(expect.arrayContaining(["Harbor Office"]));
    expect(c.labels.map((l) => l.text)).not.toContain("Back Room");
  });
});

describe("map-gen map size", () => {
  const two = (widthKm: number, heightKm: number | undefined, a: Pt, b: Pt): MapInput => ({ seed: 3, widthKm, heightKm, places: [
    { id: "a", name: "Aye", type: "village", x: a[0], y: a[1] }, { id: "b", name: "Bee", type: "village", x: b[0], y: b[1] },
  ] });

  it("makes the sheet as tall as the map's shape, and 70% of the width by default", () => {
    expect(buildWorld(two(400, undefined, [10, 50], [90, 50])).height).toBe(700);
    expect(buildWorld(two(400, 280, [10, 50], [90, 50]))).toEqual(buildWorld(two(400, undefined, [10, 50], [90, 50])));
    const tall = buildWorld(two(400, 800, [10, 50], [90, 50])), flat = buildWorld(two(400, 100, [10, 50], [90, 50]));
    expect([tall.width, tall.height, flat.width, flat.height]).toEqual([1000, 2000, 1000, 300]);
    expect(buildWorld(two(400, 400, [10, 50], [90, 50])).height).toBe(1000);
  });

  it("keeps the mesh cells roughly square and places percentages on the taller sheet", () => {
    const w = buildWorld(two(400, 400, [10, 25], [90, 75]));
    expect(w.markers.map((m) => [m.x, m.y])).toEqual([[100, 250], [900, 750]]);
    const m = solveWorld(two(400, 400, [10, 25], [90, 75])).mesh;
    expect(m.rows).toBe(63);
    expect(m.height / m.rows).toBeCloseTo(1000 / m.cols, 0);
  });

  it("measures roads in km along both axes", () => {
    const across = buildWorld(two(400, 100, [10, 50], [90, 50])).roads[0].km;
    const down = buildWorld(two(400, 100, [50, 10], [50, 90])).roads[0].km;
    // 80% of 400 km, and 80% of 100 km, each a little longer for the bends.
    expect(across).toBeGreaterThan(320);
    expect(across).toBeLessThan(400);
    expect(down).toBeGreaterThan(80);
    expect(down).toBeLessThan(110);
  });

  it("turns city view coordinates round a world that is not 10:7", () => {
    const inp: MapInput = { ...sample(), heightKm: 400 }, c = buildCity(inp, "vell")!;
    expect(c.ky).toBeCloseTo(1000 / 700);
    expect(toCity(c, c.center.x, c.center.y)).toEqual([50, 50]);
    const [x, y] = toCity(c, 55, 70);
    expect(toWorld(c, x, y)[0]).toBeCloseTo(55);
    expect(toWorld(c, x, y)[1]).toBeCloseTo(70);
    expect(c.width / c.height).toBeCloseTo(10 / 7);
    expect(clampInto(allowedArea(inp, "the-lantern")!, c.center.x, c.center.y, 1000).moved).toBe(false);
  });
});

describe("map-gen scale bar", () => {
  it("rounds to 1, 2 or 5 times a power of ten", () => {
    const cases: [number, number][] = [[143, 100], [99, 50], [49.9, 20], [19, 10], [9.9, 5], [4.9, 2], [1.9, 1], [0.7, 0.5], [0.29, 0.2], [0.05, 0.05], [1999, 1000], [2000, 2000], [5, 5]];
    for (const [max, km] of cases) expect(roundLength(max)).toBe(km);
    expect(roundLength(0)).toBe(1);
  });

  it("follows the zoom and the width of the view, in km and then in metres", () => {
    // A 400 km map drawn 900 px wide at zoom 1; one screen pixel covers 400 / (900 * zoom) km.
    const at = (zoom: number, widthKm = 400) => scaleBar(widthKm / (900 * zoom));
    expect(at(1)).toMatchObject({ km: 50, label: "50 km" });
    expect(at(0.5)).toMatchObject({ km: 100, label: "100 km" });
    expect(at(2)).toMatchObject({ km: 20, label: "20 km" });
    expect(at(12)).toMatchObject({ km: 5, label: "5 km" });
    expect(at(1, 10)).toMatchObject({ km: 1, label: "1 km" });
    expect(at(12, 10)).toMatchObject({ km: 0.1, label: "100 m" });
    expect(at(12, 1)).toMatchObject({ km: 0.01, label: "10 m" });
    for (const zoom of [0.5, 1, 3, 7, 12]) {
      const bar = at(zoom);
      expect(bar.px).toBeLessThanOrEqual(140 + 1e-6);
      expect(bar.px).toBeGreaterThan(140 * 0.4);
    }
    // A wider view, at the same zoom, covers more km per pixel.
    expect(scaleBar(0.5, 280).km).toBe(100);
    expect(scaleBar(0.5, 140).km).toBe(50);
  });
});

const tree = (icon: string) => isTreeIcon(icon);

describe("map-gen unnamed features", () => {
  const kingdom = (): MapInput => ({ seed: 7, widthKm: 400, places: [
    { id: "celum", name: "Celum", type: "realm", x: 30, y: 50 },
    { id: "vell", name: "Vell", type: "city", parentId: "celum", x: 30, y: 50 },
    { id: "tristas", name: "Tristas", type: "realm", x: 80, y: 50 },
    { id: "ost", name: "Ost", type: "town", parentId: "tristas", x: 80, y: 50 },
  ] });
  const withFeatures = (features: Parameters<typeof featureInput>[0], base = kingdom()): MapInput => {
    const { places, roads } = featureInput(features);
    return { ...base, places: [...base.places, ...places], roads };
  };

  it("makes places with no label, and no road or realm of their own unless the rules give them one", () => {
    const w = buildWorld(withFeatures([{ id: "f-v", type: "village", x: 38, y: 50 }, { id: "f-w", type: "forest", x: 50, y: 20, reach: 9 }]));
    expect(w.markers.map((m) => m.id)).toContain("f-v");
    expect(w.labels.map((l) => l.id)).not.toContain("f-v");
    expect(w.labels.map((l) => l.id)).not.toContain("f-w");
    expect(w.glyphs.some((g) => tree(g.icon) && Math.hypot(g.x - 500, g.y - 140) < 90)).toBe(true);
    expect(w.houses.some((h) => Math.hypot(h.x - 380, h.y - 350) < 30)).toBe(true);
    expect(w.roads.some((r) => [r.fromId, r.toId].includes("f-v"))).toBe(true);
  });

  it("counts a village or town among a realm's settlements", () => {
    const base = buildWorld(kingdom()).territories.find(({ id }) => id === "celum")!;
    const w = buildWorld(withFeatures([{ id: "f-v", type: "village", x: 38, y: 50 }, { id: "f-t", type: "town", x: 84, y: 55 }, { id: "f-far", type: "village", x: 5, y: 5 }]));
    expect(w.territories.find(({ id }) => id === "celum")!.members).toBe(base.members + 1);
    expect(w.territories.find(({ id }) => id === "tristas")!.members).toBe(buildWorld(kingdom()).territories.find(({ id }) => id === "tristas")!.members + 1);
    // The land round a village joins the realm's.
    expect(w.territories.find(({ id }) => id === "celum")!.area).toBeGreaterThan(base.area);
    // A feature that is not a settlement, or stands far from any realm, joins none.
    const forest = buildWorld(withFeatures([{ id: "f-w", type: "forest", x: 36, y: 50 }]));
    expect(forest.territories.find(({ id }) => id === "celum")!.members).toBe(base.members);
  });

  it("never offers an unnamed city or town as a place to join", () => {
    const inp = withFeatures([{ id: "f-c", type: "city", x: 60, y: 20 }]);
    expect(joinTarget(inp, 60, 22, { id: "x", type: "inn" })).toBeUndefined();
    expect(joinTarget(kingdom(), 31, 52, { id: "x", type: "inn" })).toBe("vell");
  });

  it("routes a road feature over the same ground and logs it", () => {
    const three = [{ id: "f-a", type: "village", x: 20, y: 30 }, { id: "f-b", type: "village", x: 50, y: 30 }, { id: "f-c", type: "village", x: 80, y: 30 }] as const;
    const plain = buildWorld(withFeatures([...three], { seed: 7, widthKm: 400, places: [] }));
    expect(plain.roads).toHaveLength(2);
    const drawn = buildWorld(withFeatures([...three, { id: "r-1", type: "road", fromId: "f-a", toId: "f-c" }], { seed: 7, widthKm: 400, places: [] }));
    expect(drawn.roads).toHaveLength(3);
    const road = drawn.roads[2];
    expect([road.fromId, road.toId]).toEqual(["f-a", "f-c"]);
    expect(road.km).toBeGreaterThan(220);
    expect(drawn.log.map((l) => l.text)).toContain(`A road runs from an unnamed village to an unnamed village, ${Math.round(road.km)} km.`);
    // A road between two already joined places adds nothing.
    const twice = buildWorld(withFeatures([...three, { id: "r-2", type: "road", fromId: "f-a", toId: "f-b" }], { seed: 7, widthKm: 400, places: [] }));
    expect(twice.roads).toHaveLength(2);
  });

  it("only allows roads with placed, dry endpoints connected by land", () => {
    const inp: MapInput = { seed: 5, widthKm: 400, places: [
      { id: "sea", name: "Sea", type: "sea", x: 50, y: 50, reach: 30 },
      { id: "celum", name: "Celum", type: "realm", x: 90, y: 50 },
      { id: "shore", name: "Shore", type: "forest", x: 85, y: 30 },
      { id: "island", name: "Island", type: "city", x: 50, y: 50 },
      { id: "wet", name: "Wet ground", type: "forest", x: 58, y: 50 },
      { id: "waiting", name: "Waiting", type: "city" },
    ] };
    expect(canRouteRoad(inp, "sea", "celum")).toBe(false);
    expect(canRouteRoad(inp, "celum", "sea")).toBe(false);
    expect(canRouteRoad(inp, "celum", "island")).toBe(false);
    const solved = solveWorld(inp);
    expect(solved.water[solved.mesh.del.find(580, 350)]).toBe(1);
    expect(canRouteRoad(inp, "wet", "island")).toBe(false);
    expect(canRouteRoad(inp, "island", "wet")).toBe(false);
    expect(canRouteRoad(inp, "celum", "waiting")).toBe(false);
    expect(canRouteRoad(inp, "celum", "shore")).toBe(true);
    expect(canRouteRoad(inp, "celum", "celum")).toBe(false);
    // Neither sea markers nor offshore settlements are road endpoints.
    expect(canRouteRoad(inp, "sea", "island")).toBe(false);
    const waterRoad = buildWorld({ ...inp, roads: [{ id: "r", fromId: "sea", toId: "celum" }] });
    expect(waterRoad.roads.some((road) => road.roadId === "r")).toBe(false);
    expect(waterRoad.log.some((entry) => entry.text.includes("road you drew is not shown"))).toBe(true);
  });

  it("joins a feature to a location with a road, by the location's place", () => {
    const { roads } = featureInput([{ id: "f-a", type: "forest", x: 10, y: 10 }, { id: "r-1", type: "road", fromId: "f-a", toId: "quay" }], (id) => `map-${id}`);
    expect(roads).toEqual([{ id: "r-1", fromId: "f-a", toId: "map-quay" }]);
    const inp: MapInput = { seed: 2, widthKm: 400, places: [
      { id: "map-quay", name: "Quay", type: "village", x: 20, y: 60 }, { id: "f-b", name: "x", type: "village", x: 80, y: 60, unnamed: true },
      { id: "f-c", name: "y", type: "village", x: 50, y: 20, unnamed: true },
    ], roads: [{ id: "r", fromId: "map-quay", toId: "f-nowhere" }] };
    expect(() => buildWorld(inp)).not.toThrow();
  });
});

describe("map-gen blobs", () => {
  const at = (x: number, y: number): Pt => [x * 10, y * 7];
  const bay = (terrain: "sea" | "forest", blobs?: { x: number; y: number; reach: number }[]): MapInput => ({ seed: 7, widthKm: 400, places: [
    { id: "t", name: "The Reach", type: terrain, x: 30, y: 50, reach: 5, ...(blobs ? { blobs } : {}) },
  ] });
  const second = [{ x: 62, y: 50, reach: 5 }];

  it("paints the union of the blobs of sea and forest, and leaves a single point alone", () => {
    const [bx, by] = at(62, 50);
    for (const [type, area] of [["sea", "water"], ["forest", "forest"]] as const) {
      const one = buildWorld(bay(type)), two = buildWorld(bay(type, second));
      expect(inWater(one.areas[area], bx, by)).toBe(false);
      expect(inWater(two.areas[area], bx, by)).toBe(true);
      expect(inWater(two.areas[area], ...at(30, 50))).toBe(true);
      expect(buildWorld(structuredClone(bay(type, second)))).toEqual(two);
    }
    // The label sits in the widest part of the blobs, here the largest one, and the log names the blobs once.
    const w = buildWorld(bay("sea", [{ x: 62, y: 50, reach: 9 }])), label = w.labels.find((l) => l.id === "t")!;
    expect(label.x).toBeCloseTo(620, -1);
    expect(label.y - label.size! * 0.3).toBeCloseTo(350, -1);
    expect(w.log.filter((l) => l.text === "The Reach is shaped from 2 blobs.")).toHaveLength(1);
    expect(buildWorld(bay("sea")).log.some((l) => l.text.includes("blobs"))).toBe(false);
  });

  it("lets sea blobs move the coast without a port cutting an inlet", () => {
    const port: MapPlace = { id: "p", name: "Quay", type: "port", x: 50, y: 50 };
    const plain = buildWorld({ seed: 7, widthKm: 400, places: [{ id: "t", name: "The Reach", type: "sea", x: 30, y: 50, reach: 5 }, port] });
    const shaped = buildWorld({ seed: 7, widthKm: 400, places: [{ id: "t", name: "The Reach", type: "sea", x: 30, y: 50, reach: 5, blobs: [{ x: 48, y: 50, reach: 4 }] }, port] });
    expect(plain.log.some((l) => l.text.includes("no sea or lake is near"))).toBe(true);
    expect(shaped.log.some((l) => l.text.includes("an inlet was cut"))).toBe(false);
  });

  const realms = (blobs?: { x: number; y: number; reach: number }[]): MapInput => ({ seed: 7, widthKm: 400, places: [
    { id: "a", name: "Arn", type: "realm", x: 20, y: 50, ...(blobs ? { blobs } : {}) }, { id: "av", name: "Arnham", type: "village", parentId: "a", x: 20, y: 50 },
    { id: "b", name: "Bel", type: "realm", x: 80, y: 50 }, { id: "bv", name: "Belham", type: "village", parentId: "b", x: 80, y: 50 },
  ] });

  it("lets a realm's blob claim land its neighbour would own", () => {
    const [x, y] = at(72, 50);
    const owns = (inp: MapInput, id: string) => inWater(buildWorld(inp).territories.find((t) => t.id === id)!.d, x, y);
    expect(owns(realms(), "b")).toBe(true);
    expect(owns(realms(), "a")).toBe(false);
    const shaped = realms([{ x: 72, y: 50, reach: 4 }]);
    expect(owns(shaped, "a")).toBe(true);
    expect(owns(shaped, "b")).toBe(false);
    // Water stays unclaimed.
    const sea = { ...shaped, places: [...shaped.places, { id: "s", name: "The Sound", type: "sea" as const, x: 72, y: 50, reach: 3 }] };
    expect(owns(sea, "a")).toBe(false);
  });

  const town = (blobs?: { x: number; y: number; reach: number }[]): MapInput => ({ seed: 11, widthKm: 400, places: [
    { id: "vell", name: "Vell", type: "city", x: 30, y: 50, ...(blobs ? { blobs } : {}) },
    { id: "inn", name: "The Lantern", type: "inn", parentId: "vell", x: 31, y: 50 },
  ] });

  it("holds new child placements within the area budget, not distant blobs", () => {
    const far = [{ x: 60, y: 50, reach: 4 }], plain = allowedArea(town(), "inn")!, area = allowedArea(town(far), "inn")!;
    expect(area.kind).toBe("polygon");
    expect(clampInto(plain, 60, 50).moved).toBe(true);
    expect(clampInto(area, 60, 50).moved).toBe(true);
    expect(clampInto(area, 30, 50).moved).toBe(false);
    const out = clampInto(area, 60, 90);
    expect(out.moved).toBe(true);
    expect(out.y).toBeLessThan(90);
    expect(clampInto(area, out.x, out.y).moved).toBe(false);
    const w = buildWorld(town(far)), wall = w.walls.find((x) => x.placeId === "vell")!;
    expect(polygonContains(wall.points, at(60, 50))).toBe(false);
    expect(w.markers.find(({ id }) => id === "inn")).toMatchObject({ x: 310, y: 350 });
    expect(polygonContains(buildWorld(town()).walls[0].points, at(60, 50))).toBe(false);
    expect(w.settlements.vell.areaKm2).toBeCloseTo(3, 1);
    expect(w.log.some((entry) => entry.level === "warn" && entry.text.includes("shape guide"))).toBe(true);
  });

  it("gives villages a measured footprint instead of unbounded blob house clusters", () => {
    const inp: MapInput = { seed: 3, widthKm: 400, places: [{ id: "v", name: "Merrow", type: "village", x: 30, y: 50, blobs: [{ x: 60, y: 50, reach: 4 }] }, { id: "c", name: "Shed", type: "building", parentId: "v" }] };
    const area = allowedArea(inp, "c")!;
    expect(area.kind).toBe("polygon");
    expect(clampInto(area, 60, 51).moved).toBe(true);
    expect(clampInto(area, 45, 50).moved).toBe(true);
    const world = buildWorld(inp);
    expect(world.houses.some((h) => Math.hypot(h.x - 600, h.y - 350) < 45)).toBe(false);
    expect(world.settlements.v.areaKm2).toBeCloseTo(0.5, 1);
  });

  it("shapes the city view from the blobs", () => {
    const wallOf = (blobs?: { x: number; y: number; reach: number }[]) => buildCity({ seed: 5, widthKm: 400, places: [{ id: "t", name: "Reedmouth", type: "town", x: 50, y: 50, ...(blobs ? { blobs } : {}) }] }, "t")!;
    const plain = wallOf(), shaped = wallOf([{ x: 50.1, y: 50, reach: 0.1 }]);
    expect(shaped.wall).not.toEqual(plain.wall);
    expect(shaped.blocks.length).toBeGreaterThan(0);
    expect(shaped.log.some((l) => l.text.includes("shaped from 2 blobs"))).toBe(true);
    expect(wallOf([{ x: 50.1, y: 50, reach: 0.1 }])).toEqual(shaped);
  });
});

describe("map-gen detail", () => {
  it("ranks places by type and by how deep they lie in holders", () => {
    expect(["realm", "sea", "city", "town", "lake", "village", "marsh", "district", "inn", "room"].map((type) => rankOf(type as PlaceType))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 5, 5]);
    const ranks = ranksOf([
      { id: "v", type: "city" }, { id: "d", type: "district", parentId: "v" }, { id: "b", type: "building", parentId: "d" },
      { id: "r", type: "room", parentId: "b" }, { id: "s", type: "room", parentId: "r" }, { id: "x", type: "village", unnamed: true },
      { id: "loop", type: "inn", parentId: "loop" },
    ]);
    expect(ranks).toMatchObject({ v: 1, d: 4, b: 5, r: 6, s: 7, x: 4, loop: 5 });
    expect(rankOf("room", 99)).toBe(7);
    expect(ranksOf([{ id: "d", type: "district" }, { id: "i", type: "inn", parentId: "d" }, { id: "t", type: "room", parentId: "i" }], "city")).toEqual({ d: 0, i: 1, t: 3 });
  });

  it("shows more as the scale grows, and the default view shows ranks 0 to 2", () => {
    for (const view of ["world", "city"] as const) {
      const mins = thresholds(view, Array(40).fill(3));
      expect(mins).toEqual([...mins].sort((a, b) => a - b));
      for (let rank = 0; rank < mins.length; rank++) for (const [a, b] of [[0.2, 0.5], [0.5, 1], [1, 3], [3, 9]]) expect(opacityAt(mins[rank], b)).toBeGreaterThanOrEqual(opacityAt(mins[rank], a));
    }
    const world = thresholds("world", Array(40).fill(3));
    expect([0, 1, 2].every((rank) => opacityAt(world[rank], 0.8) === 1)).toBe(true);
    expect(opacityAt(world[3], 0.8)).toBe(0);
    expect(thresholds("world", [0, 1, 2, 3])[3]).toBeLessThan(world[3]);
    expect(opacityAt(world[5], 8)).toBe(1);
  });

  it("keeps a label's screen size up to a gentle growth", () => {
    expect(labelScale(1)).toBe(1);
    expect(labelScale(8) * 8).toBeCloseTo(8 ** 0.15);
  });

  it("gives every placed place a rank in the world and city", () => {
    const input = sample(), world = buildWorld(input), city = buildCity(input, "vell")!;
    expect(world.ranks.vell).toBe(1);
    expect(world.ranks.merrow).toBe(3);
    expect(world.ranks["northern-slum"]).toBe(4);
    expect(city.ranks.vell).toBe(0);
    expect(city.ranks["northern-slum"]).toBe(0);
    expect(city.ranks["the-lantern"]).toBe(1);
  });
});

describe("map-gen relief", () => {
  // A long range from five blobs, with hills either side of it and rivers running off it.
  const range = (seed = 7): MapInput => ({ seed, widthKm: 400, places: [
    { id: "spine", name: "The Spine", type: "mountains", x: 24, y: 64, reach: 11, blobs: [{ x: 33, y: 60, reach: 11 }, { x: 42, y: 56, reach: 11 }, { x: 51, y: 52, reach: 11 }, { x: 60, y: 48, reach: 11 }, { x: 69, y: 44, reach: 10 }] },
    { id: "downs", name: "The Downs", type: "hills", x: 40, y: 80, reach: 10 },
    { id: "wold", name: "Wold", type: "hills", x: 70, y: 70, reach: 9 },
    { id: "vale", name: "Vale", type: "town", x: 50, y: 75 }, { id: "keep", name: "Keep", type: "castle", x: 20, y: 25 },
  ] });
  const peak = (icon: string) => peakOf(icon) !== null, hill = (icon: string) => /^g-hill-v\d+$/.test(icon);
  /** How big a peak stands: its sprite's own width times its scale. */
  const size = (g: { icon: string; scale: number }) => peakWidth(peakOf(g.icon)!.n) * g.scale;
  const ridgeDist = (ridges: Pt[][], x: number, y: number) => Math.min(...ridges.flatMap((line) => line.slice(1).map((p, i) => segDist(x, y, line[i][0], line[i][1], p[0], p[1]))));

  it("runs a ridge along the high ground", () => {
    const s = solveWorld(range()), { ridges } = s.world;
    expect(ridges.length).toBeGreaterThan(0);
    const [main] = ridges;
    expect(Math.hypot(main[0][0] - main[main.length - 1][0], main[0][1] - main[main.length - 1][1])).toBeGreaterThan(200);
    for (const line of ridges) for (const [x, y] of line) expect(s.e[s.mesh.del.find(x, y)]).toBeGreaterThan(0.5);
  });

  it("makes peaks bigger on the ridge than at the edge of the range", () => {
    const { glyphs, ridges } = buildWorld(range()), peaks = glyphs.filter((g) => peak(g.icon)).map((g) => ({ scale: size(g), d: ridgeDist(ridges, g.x, g.y) })).sort((a, b) => a.d - b.d);
    expect(peaks.length).toBeGreaterThan(40);
    const q = Math.floor(peaks.length / 4), mean = (l: typeof peaks) => l.reduce((t, p) => t + p.scale, 0) / l.length;
    expect(mean(peaks.slice(0, q))).toBeGreaterThan(mean(peaks.slice(-q)) * 1.2);
  });

  it("leaves hills around the mountains' feet and over hill country", () => {
    const { glyphs } = buildWorld(range()), peaks = glyphs.filter((g) => peak(g.icon)), hills = glyphs.filter((g) => hill(g.icon));
    expect(hills.filter((h) => peaks.some((p) => Math.hypot(p.x - h.x, p.y - h.y) < 70)).length).toBeGreaterThan(10);
    expect(hills.filter((h) => Math.hypot(h.x - 400, h.y - 560) < 100).length).toBeGreaterThan(5);
    expect(new Set(hills.map((h) => h.icon)).size).toBeGreaterThanOrEqual(8);
    expect(new Set(peaks.map((p) => p.icon)).size).toBeGreaterThanOrEqual(14);
    // Snow only above the snow line's ground, never on a foothill.
    expect(peaks.some((p) => peakOf(p.icon)!.snow)).toBe(true);
  });

  it("keeps relief glyphs 5 px clear of rivers", () => {
    for (const seed of [1, 7, 21]) {
      const s = solveWorld(range(seed)), { glyphs, rivers } = s.world;
      expect(rivers.length).toBeGreaterThan(0);
      for (const g of glyphs.filter((g) => peak(g.icon) || hill(g.icon)))
        for (const { points } of rivers) for (let i = 1; i < points.length; i++) expect(segDist(g.x, g.y, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])).toBeGreaterThanOrEqual(5);
    }
  });

  it("is the same for the same seed and keeps to a glyph budget", () => {
    const a = buildWorld(range()), b = buildWorld(structuredClone(range()));
    expect(a.glyphs).toEqual(b.glyphs);
    expect(a.ridges).toEqual(b.ridges);
    expect(a.areas.shade).toEqual(b.areas.shade);
    expect(buildWorld(range(8)).glyphs).not.toEqual(a.glyphs);
    // The cell-by-cell scheme drew 275 glyphs for this input.
    // Open land's own marks (lone trees, grass) are counted by the meadow tests.
    expect(a.glyphs.filter((g) => !isTreeIcon(g.icon) && !/^g-grass-/.test(g.icon)).length).toBeLessThanOrEqual(Math.round(275 * 1.5));
  });

  it("draws back to front and keeps a range as it was when something far from it is edited", () => {
    const base = range(), a = buildWorld(base);
    for (let i = 1; i < a.glyphs.length; i++) expect(a.glyphs[i].y).toBeGreaterThanOrEqual(a.glyphs[i - 1].y);
    const moved = structuredClone(base);
    moved.places.find((p) => p.id === "keep")!.x = 26;
    const b = buildWorld(moved), inRange = (g: { x: number; y: number }) => g.x > 120 && g.x < 560 && g.y > 250 && g.y < 530;
    const peaksOf = (w: typeof a) => w.glyphs.filter((g) => peak(g.icon) && inRange(g));
    expect(peaksOf(a).length).toBeGreaterThan(20);
    expect(peaksOf(b)).toEqual(peaksOf(a));
  });

  it("shades the lit and the dark side of the high ground", () => {
    const { areas } = buildWorld(range());
    expect(areas.shade.dark.every(Boolean) && areas.shade.light.every(Boolean)).toBe(true);
    expect(areas.shade.dark[0].length).toBeGreaterThan(areas.shade.dark[1].length);
  });
});

describe("map-gen forest", () => {
  // A range with woods on its flanks and in the lowland, and rivers off it.
  const woods = (seed = 7): MapInput => ({ seed, widthKm: 400, places: [
    { id: "spine", name: "The Spine", type: "mountains", x: 24, y: 64, reach: 11, blobs: [{ x: 33, y: 60, reach: 11 }, { x: 42, y: 56, reach: 11 }, { x: 51, y: 52, reach: 11 }, { x: 60, y: 48, reach: 11 }, { x: 69, y: 44, reach: 10 }] },
    { id: "downs", name: "The Downs", type: "hills", x: 40, y: 80, reach: 10 },
    { id: "vale", name: "Vale", type: "town", x: 50, y: 75 }, { id: "keep", name: "Keep", type: "castle", x: 20, y: 25 },
    { id: "wood", name: "Wood", type: "forest", x: 30, y: 25, reach: 12 }, { id: "flank", name: "Flank", type: "forest", x: 47, y: 52, reach: 16 }, { id: "wood2", name: "Wood2", type: "forest", x: 78, y: 62, reach: 10 },
  ] });
  const trees = <G extends { icon: string }>(glyphs: G[]) => glyphs.filter((g) => tree(g.icon));

  it("is the same for the same seed and keeps to a glyph budget", () => {
    const a = buildWorld(woods()), b = buildWorld(structuredClone(woods()));
    expect(a.glyphs).toEqual(b.glyphs);
    expect(a.areas.forest).toBe(b.areas.forest);
    expect(buildWorld(woods(8)).glyphs).not.toEqual(a.glyphs);
    // The lollipop scheme drew 514 glyphs for this input; crowns overlap, so woods are denser (the real book grows 1.45x with the open land's marks).
    expect(a.glyphs.length).toBeLessThanOrEqual(Math.round(514 * 1.9));
    expect(trees(a.glyphs).length).toBeGreaterThan(100);
    expect(new Set(trees(a.glyphs).map((g) => g.icon)).size).toBeGreaterThanOrEqual(5);
  });

  it("keeps trees clear of rivers", () => {
    for (const seed of [1, 7, 21]) {
      const { glyphs, rivers } = buildWorld(woods(seed));
      expect(rivers.length).toBeGreaterThan(0);
      for (const g of trees(glyphs)) for (const { points } of rivers) for (let i = 1; i < points.length; i++) expect(segDist(g.x, g.y, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])).toBeGreaterThanOrEqual(5);
    }
  });

  it("spaces trees apart, not in rows", () => {
    const t = trees(buildWorld(woods()).glyphs);
    for (const a of t) for (const b of t) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(4);
  });

  it("favours conifers on higher ground", () => {
    const s = solveWorld(woods()), t = trees(s.world.glyphs).filter((g) => !/^g-(shrub|snag)-/.test(g.icon));
    const share = (list: typeof t) => list.filter((g) => /^g-fir-/.test(g.icon)).length / Math.max(1, list.length);
    const at = (g: { x: number; y: number }) => s.e[s.mesh.del.find(g.x, g.y)];
    const high = t.filter((g) => at(g) > 0.5), low = t.filter((g) => at(g) < 0.4);
    expect(high.length).toBeGreaterThan(20);
    expect(low.length).toBeGreaterThan(20);
    expect(share(high)).toBeGreaterThan(share(low) + 0.2);
  });

  it("outlines the woods smoothly, with a heart inside", () => {
    const { areas } = buildWorld(woods());
    expect(areas.forest.length).toBeGreaterThan(0);
    expect(areas.forestHeart.length).toBeGreaterThan(0);
    expect(areas.forestHeart.length).toBeLessThan(areas.forest.length);
    for (const loop of areas.forest.split("M").filter(Boolean)) {
      const p = loop.replace("Z", "").split("L").map((q) => q.split(",").map(Number));
      if (p.length < 20) continue;
      // Turns between neighbouring segments are small on average: a cell-edge zigzag would turn by a wide angle at every corner.
      let turn = 0;
      for (let i = 0; i < p.length; i++) {
        const [a, b, c] = [p[i], p[(i + 1) % p.length], p[(i + 2) % p.length]];
        const d = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
        turn += Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      }
      expect(turn / p.length).toBeLessThan(0.45);
    }
  });

  it("lays a row of crowns along the edge of each wood, and keeps trees off water, roads and settlements", () => {
    const s = solveWorld(woods()), { world } = s, t = trees(world.glyphs);
    const loops = world.areas.forest.split("M").filter(Boolean).map((l) => l.replace("Z", "").split("L").map((q) => q.split(",").map(Number)));
    const near = (g: { x: number; y: number }) => Math.min(...loops.flatMap((p) => p.map(([x, y]) => Math.hypot(g.x - x, g.y - y))));
    // A good share of the crowns stand on the outline (within a stride of it).
    expect(t.filter((g) => near(g) < 5).length).toBeGreaterThan(t.length * 0.12);
    for (const g of t) {
      const c = s.mesh.del.find(g.x, g.y);
      expect(s.water[c]).toBe(0);
    }
    for (const { points } of world.roads) for (const [x, y] of points) for (const g of t) expect(Math.hypot(g.x - x, g.y - y)).toBeGreaterThan(2);
  });

  it("mixes shades, with the darker ones deeper in", () => {
    const { glyphs } = buildWorld(woods()), tone = (icon: string) => { const m = treeOf(icon); return m && (m.kind === "crown" || m.kind === "fir") ? toneOf(m.n) : null; };
    const tones = new Set(glyphs.map((g) => tone(g.icon)).filter((v) => v !== null));
    expect(tones.size).toBe(3);
  });

  it("scatters quiet marks over open land, away from woods and roads", () => {
    const a = buildWorld(woods()), b = buildWorld(structuredClone(woods()));
    const grass = a.glyphs.filter((g) => /^g-grass-/.test(g.icon));
    expect(grass.length).toBeGreaterThan(10);
    expect(grass).toEqual(b.glyphs.filter((g) => /^g-grass-/.test(g.icon)));
    const woodsy = a.glyphs.filter((g) => /^g-(crown|fir)-/.test(g.icon));
    expect(grass.length).toBeLessThan(woodsy.length);
  });

  it("keeps the tree line log rule", () => {
    expect(buildWorld(woods()).log.some((l) => l.text.includes("thins out where the ground climbs past the tree line"))).toBe(true);
  });
});

describe("map-gen landmarks", () => {
  const places = (extra: MapPlace[] = [], sea = false): MapPlace[] => [
    { id: "city", name: "Collis Regis", type: "city", x: 50, y: 50 }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 }, { id: "south", name: "Southwick", type: "town", x: 40, y: 85 },
    ...(sea ? [{ id: "sea", name: "Sea", type: "sea" as const, x: 44, y: 50, reach: 10 }] : []), ...extra,
  ];
  const roads = [{ id: "r", fromId: "city", toId: "far" }, { id: "r2", fromId: "city", toId: "south" }];
  type Wanted = [string, PlaceType, number, number, number?];
  /** A city with landmarks at spots given in the city view's own px. */
  function scene(wanted: Wanted[], { seed = 3, sea = false } = {}) {
    const base: MapInput = { seed, widthKm: 400, places: places([], sea), roads }, view = buildCity(base, "city")!;
    const extra = wanted.map(([name, type, x, y, reach], k): MapPlace => {
      const [wx, wy] = toWorld(view, x / 10, y / 7);
      return { id: `l${k}`, name, type, parentId: "city", x: +wx.toFixed(6), y: +wy.toFixed(6), ...(reach ? { reach } : {}) };
    });
    const input = { ...base, places: places(extra, sea) };
    return { input, city: buildCity(input, "city", view.zoom)! };
  }
  const all: Wanted[] = [["Keep", "castle", 380, 260], ["Cathedral", "temple", 640, 300], ["Market", "market", 520, 470], ["Green", "park", 330, 470], ["Gate", "gate", 500, 40]];
  const nearCoast = (city: NonNullable<ReturnType<typeof buildCity>>, p: Pt) => Math.min(...city.coast.flatMap(({ points }) => points.slice(1).map((q, i) => segDist(p[0], p[1], ...points[i], ...q))));

  it("accepts the new inside types everywhere types are listed", () => {
    for (const type of ["market", "harbour", "park", "gate"] as const) expect(placeTypes).toContain(type);
    expect(rankOf("market", 0, false, "city")).toBe(1);
    expect(ranksOf([{ id: "c", type: "city" }, { id: "g", type: "gate", parentId: "c" }], "city").g).toBe(1);
  });

  it("claims ground that no block, house or garden covers, and ends main streets at its edge", () => {
    for (const seed of [3, 5]) {
      const { city } = scene(all, { seed });
      expect(city.landmarks.map(({ kind }) => kind).sort()).toEqual(["castle", "gate", "market", "park", "temple"]);
      for (const { id, area, kind } of city.landmarks) {
        for (const block of [...city.blocks, ...city.gardens]) expect(overlaps(area, block), `${id} overlaps a block`).toBe(false);
        for (const house of city.buildings) for (const p of house.points) expect(polygonContains(area, p), `${id} holds a house`).toBe(false);
        if (kind === "gate") continue;
        for (const gate of city.gates) for (const p of gate.street ?? []) expect(polygonContains(grow(area, 0.96), p), `${id} holds a street`).toBe(false);
      }
    }
  });

  it("draws a castle as a keep, towers and a curtain wall with a gatehouse, and a temple with a square", () => {
    const { city } = scene(all);
    const castle = city.landmarks.find(({ kind }) => kind === "castle")!;
    expect(castle.buildings.filter(({ kind }) => kind === "keep")).toHaveLength(1);
    expect(castle.buildings.some(({ kind }) => kind === "gatehouse")).toBe(true);
    expect(castle.walls).toHaveLength(1);
    expect(castle.walls[0].length).toBeGreaterThanOrEqual(4);
    expect(castle.walls[0].length).toBeLessThanOrEqual(6);
    expect(castle.towers.length).toBeGreaterThanOrEqual(4);
    for (const corner of castle.walls[0]) expect(castle.towers.some(({ x, y }) => Math.hypot(x - corner[0], y - corner[1]) < 0.2)).toBe(true);
    for (const p of [...castle.walls[0], ...castle.ground[0]]) expect(polygonContains(castle.area, p)).toBe(true);
    expect(castle.ground).toHaveLength(1);
    const temple = city.landmarks.find(({ kind }) => kind === "temple")!;
    expect(temple.ground).toHaveLength(1);
    expect(temple.buildings.length).toBeGreaterThanOrEqual(2);
    const bazaar = city.landmarks.find(({ kind }) => kind === "market")!;
    expect(bazaar.buildings.every(({ kind }) => kind === "stall" || kind === "hall")).toBe(true);
    expect(bazaar.buildings.filter(({ kind }) => kind === "stall").length).toBeGreaterThanOrEqual(6);
    expect(city.landmarks.find(({ kind }) => kind === "park")!.trees.length).toBeGreaterThan(3);
  });

  it("snaps a gate to the city wall and counts it as a gate with a street", () => {
    const { city } = scene(all);
    const gate = city.landmarks.find(({ kind }) => kind === "gate")!, entry = city.gates.find(({ landmark }) => landmark === gate.id)!;
    expect(nearestOnOutline(city.wall, gate.x, gate.y).d).toBeLessThan(1.5);
    expect(entry).toBeDefined();
    expect(entry.street?.length).toBeGreaterThan(1);
    expect(city.labels.some(({ kind, id }) => kind === "gate" && id === gate.id)).toBe(false);
  });

  it("puts a harbour on the water, or a small dock at the city's edge when there is none", () => {
    const { city } = scene([["Old Harbour", "harbour", 255, 358]], { sea: true });
    const harbour = city.landmarks[0];
    expect(city.areas.water.length).toBeGreaterThan(300);
    const quay = harbour.lines.find(({ kind }) => kind === "quay")!;
    expect(Math.min(...quay.points.map((p) => nearCoast(city, p)))).toBeLessThan(14);
    expect(harbour.buildings.filter(({ kind }) => kind === "pier").length).toBeGreaterThanOrEqual(3);
    const dry = scene([["Dry Dock", "harbour", 400, 300]]).city;
    expect(dry.log.some(({ text }) => text.includes("small dock"))).toBe(true);
    expect(dry.landmarks[0].buildings.filter(({ kind }) => kind === "pier")).toHaveLength(1);
    expect(nearestOnOutline(dry.wall, dry.landmarks[0].x, dry.landmarks[0].y).d).toBeLessThan(dry.landmarks[0].r);
  });

  it("sizes a landmark from its reach, with a default for each type", () => {
    const small = scene([["Keep", "castle", 500, 350, 3]]).city.landmarks[0], big = scene([["Keep", "castle", 500, 350, 10]]).city.landmarks[0], plain = scene([["Keep", "castle", 500, 350]]).city.landmarks[0];
    expect(small.r).toBeLessThan(plain.r);
    expect(plain.r).toBe(landmarkRadius("castle"));
    expect(plain.r).toBe(landmarkSize.castle * 12);
    expect(big.r).toBe(120);
  });

  it("draws a castle that is the opened settlement at the centre", () => {
    const input: MapInput = { seed: 3, widthKm: 400, places: [{ id: "keep", name: "Hohenkeep", type: "castle", x: 50, y: 50 }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 }], roads: [{ id: "r", fromId: "keep", toId: "far" }] };
    const city = buildCity(input, "keep")!;
    expect(city).not.toBeNull();
    expect(city.landmarks[0]).toMatchObject({ id: "keep", kind: "castle", x: 500, y: 350 });
    expect(city.blocks.length).toBeGreaterThan(20);
    expect(city.markers[0]).toMatchObject({ id: "keep", box: city.landmarks[0].r });
  });

  it("shows a castle inside a city, and gives every landmark a label centred on a box the size of its footprint", () => {
    const { city } = scene(all);
    for (const l of city.landmarks) {
      const marker = city.markers.find(({ id }) => id === l.id)!, label = city.labels.find(({ id }) => id === l.id)!;
      expect(marker.box).toBe(l.r);
      expect(label.at).toBeUndefined();
      expect(label.x).toBe(l.x);
      expect(label.room).toBeCloseTo(l.r, 0);
    }
  });

  it("keeps places put far off in the world inside the city's sheet", () => {
    const inside = (c: NonNullable<ReturnType<typeof buildCity>>) => c.markers.every(({ x, y }) => x >= 0 && x <= c.width && y >= 0 && y <= c.height);
    const far: MapInput = { seed: 4, widthKm: 400, places: [
      { id: "port", name: "Port", type: "port", x: 50, y: 50 },
      ...[[37, 48], [46, 47], [43, 43], [40, 54], [90, 90]].map(([x, y], k): MapPlace => ({ id: `b${k}`, name: `Hall ${k}`, type: k % 2 ? "building" : "market", parentId: "port", x, y })),
      { id: "ward", name: "Ward", type: "district", parentId: "port", x: 47, y: 55 },
    ] };
    const c = buildCity(far, "port")!;
    expect(c.markers.map(({ id }) => id)).toEqual(expect.arrayContaining(["b0", "b1", "b4"]));
    expect(inside(c)).toBe(true);
    for (const l of c.landmarks) expect(l.x >= 0 && l.x <= c.width && l.y >= 0 && l.y <= c.height).toBe(true);
    expect(c.log.some(({ text }) => text.includes("nearest edge"))).toBe(true);
    // the author's own demo
    const demo = { seed: 1, widthKm: 400, places: [{ id: "lh", name: "Lantern Harbor", type: "port" as const, x: 42, y: 50 }, { id: "o", name: "Office", type: "building" as const, parentId: "lh", x: 40, y: 54 }, { id: "g", name: "Gate", type: "gate" as const, parentId: "lh", x: 37, y: 48 }] };
    expect(inside(buildCity(demo, "lh")!)).toBe(true);
  });

  it("is deterministic, and leaves a city without landmarks as it was", () => {
    const a = scene(all).city, b = scene(all).city;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const { landmarks, ...rest } = buildCity({ seed: 3, widthKm: 400, places: places(), roads }, "city")!;
    expect(landmarks).toEqual([]);
    expect(rest.gates.every((gate) => !gate.landmark)).toBe(true);
  });
});
