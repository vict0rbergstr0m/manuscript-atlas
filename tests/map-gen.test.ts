import { polygonContains } from "d3-polygon";
import { describe, expect, it } from "vitest";
import { allowedArea, buildCity, buildWorld, clampInto, labelWidth, joinTarget, scaleBar, toCity, toWorld, travelDays, type MapInput, type MapPlace, type Pt } from "../lib/map-gen";
import { nearestOnOutline } from "../lib/map-gen/geometry";
import type { PlaceType } from "../lib/schema/place-types";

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

  it("raises an island under a settlement dropped in the sea", () => {
    const inp: MapInput = { seed: 5, widthKm: 400, places: [
      { id: "sea", name: "Deep Sea", type: "sea", x: 50, y: 50, reach: 30 },
      { id: "v", name: "Lonely", type: "village", x: 50, y: 50 },
    ] };
    const w = buildWorld(inp);
    expect(w.log.some((l) => l.text === "Lonely stood in open water, so an island was raised under it.")).toBe(true);
    expect(inWater(w.areas.water, 500, 350)).toBe(false);
    expect(inWater(w.areas.water, 380, 350)).toBe(true);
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
    expect(scaleBar(400)).toEqual({ km: 50, px: 125 });
  });

  it("builds the 16-place sample quickly", () => {
    const t0 = performance.now(), w = buildWorld(sample(123456));
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1000);
    expect(w.markers.length).toBeGreaterThan(5);
    expect(w.walls.some((x) => x.placeId === "vell" && x.kind === "wall")).toBe(true);
  });

  it("builds 60 places quickly once the mesh is warm", () => {
    const places: MapPlace[] = [];
    const kinds: PlaceType[] = ["sea", "forest", "mountains", "hills", "marsh", "lake"];
    for (let i = 0; i < 12; i++) places.push({ id: `t${i}`, name: `Terrain ${i}`, type: kinds[i % 6], x: 8 + ((i * 37) % 84), y: 8 + ((i * 53) % 84) });
    for (let i = 0; i < 12; i++) places.push({ id: `s${i}`, name: `Place ${i}`, type: (["city", "town", "village", "port", "castle"] as const)[i % 5], x: 5 + ((i * 29) % 90), y: 5 + ((i * 41) % 90) });
    for (let i = 0; i < 36; i++) places.push({ id: `i${i}`, name: `Inner ${i}`, type: (["district", "inn", "temple"] as const)[i % 3], parentId: i % 4 ? `s${(i * 5) % 12 & ~3}` : undefined, x: i % 4 === 1 ? undefined : 5 + ((i * 17) % 90), y: 5 + ((i * 23) % 90) });
    buildWorld({ seed: 31, widthKm: 400, places: places.slice(0, 3) });
    const t0 = performance.now();
    buildWorld({ seed: 31, widthKm: 400, places });
    expect(performance.now() - t0).toBeLessThan(1000);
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
});

describe("map-gen containment", () => {
  const base = (): MapInput => ({ seed: 11, widthKm: 400, places: [
    { id: "vell", name: "Vell", type: "city", x: 50, y: 50 },
    { id: "slum", name: "Northern slum", type: "district", parentId: "vell", x: 51, y: 48 },
    { id: "inn", name: "The Lantern", type: "inn", parentId: "vell" },
    { id: "other", name: "Merrow", type: "village", x: 80, y: 80 },
    { id: "free", name: "Wanderer", type: "inn", x: 52, y: 52 },
  ] });

  it("places a child with no position inside its parent's wall", () => {
    const w = buildWorld(base()), at = w.autoPlaced.inn, wall = w.walls.find((x) => x.placeId === "vell")!;
    expect(at).toBeDefined();
    expect(polygonContains(wall.points, [at.x * 10, at.y * 7])).toBe(true);
    expect(w.autoPlaced.slum).toBeUndefined();
    expect(w.markers.find((m) => m.id === "inn")).toMatchObject({ x: at.x * 10 });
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
