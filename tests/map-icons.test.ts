import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadIconSize } from "../app/map/map-canvas";
import { MapDefs } from "../app/map/map-defs";
import { Markers, typeIcons } from "../app/map/sheet";
import { buildCity, buildWorld, type MapInput } from "../lib/map-gen";
import { iconScale, labelScale, rankOf } from "../lib/map-gen/detail";
import { placeTypes } from "../lib/schema/place-types";

afterEach(() => vi.restoreAllMocks());

describe("map icon size", () => {
  it("restores valid browser preferences and defaults to normal size when absent", () => {
    const removeItem = vi.fn();
    for (const value of ["25", "75", "100", "200"]) {
      expect(loadIconSize({ getItem: () => value, removeItem })).toBe(Number(value));
    }
    expect(loadIconSize({ getItem: () => null, removeItem })).toBe(100);
    expect(removeItem).not.toHaveBeenCalled();
  });

  it("keeps icons near their screen size when zooming, matching text and respecting the slider", () => {
    for (const zoom of [0.5, 1, 2, 4, 8, 12]) {
      const screenSize = iconScale(zoom, 100) * zoom;
      expect(screenSize).toBeCloseTo(labelScale(zoom) * zoom);
      expect(screenSize).toBeGreaterThan(0.8);
      expect(screenSize).toBeLessThan(1.5);
      expect(iconScale(zoom, 25)).toBeCloseTo(iconScale(zoom, 100) / 4);
      expect(iconScale(zoom, 200)).toBeCloseTo(iconScale(zoom, 100) * 2);
    }
  });

  it("reports and removes corrupt or unsupported saved sizes", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const value of ["invalid", "", "Infinity", "0", "24", "201", "72", "75.5"]) {
      const removeItem = vi.fn();
      expect(loadIconSize({ getItem: () => value, removeItem })).toBe(100);
      expect(removeItem).toHaveBeenCalledWith("atlas-map-icon-size");
    }
    expect(warning).toHaveBeenCalledTimes(8);
  });

  it("scales each symbol inside its anchored, ranked marker rather than moving its map position", () => {
    const markup = renderToStaticMarkup(createElement("svg", null, createElement(Markers, { markers: [
      { id: "city", icon: "g-keep", x: 123.45, y: 234.56, scale: 1 },
      { id: "castle", icon: "g-castle", x: 600, y: 400, scale: 0.8 },
    ], ranks: { city: 1, castle: 2 } })));
    expect(markup).toContain('<g transform="translate(123.45 234.56) scale(1)" data-id="city" data-rank="1"><use class="place-icon" href="#g-keep"');
    expect(markup).toContain('<g transform="translate(600 400) scale(0.8)" data-id="castle" data-rank="2"><use class="place-icon" href="#g-castle"');
  });
});

describe("place type glyphs", () => {
  const sights = ["poi", "monument", "fountain", "statue"] as const;

  it("draws every place type with a glyph that MapDefs defines", () => {
    const defs = renderToStaticMarkup(createElement(MapDefs));
    for (const type of placeTypes) expect(defs, type).toContain(`id="${typeIcons[type]}"`);
    for (const type of sights) expect(typeIcons[type]).toBe(`g-${type}`);
  });

  it("keeps the sight glyphs to plain shapes with their colours as attributes", () => {
    const defs = renderToStaticMarkup(createElement(MapDefs));
    for (const type of sights) {
      const glyph = defs.match(new RegExp(`<g id="g-${type}">(.*?)</g>`))![1];
      expect(glyph).not.toContain("class=");
      expect([...glyph.matchAll(/<(\w+)/g)].map((m) => m[1]).every((tag) => ["path", "rect", "circle", "ellipse"].includes(tag))).toBe(true);
    }
  });

  it("places sights as markers on the world map and in the city view", () => {
    const input: MapInput = { seed: 7, widthKm: 400, places: [
      { id: "vell", name: "Vell", type: "city", x: 50, y: 50 },
      ...sights.map((type, i) => ({ id: `in-${type}`, name: `Inner ${type}`, type, parentId: "vell", x: 49 + i * 0.6, y: 50.5 })),
      { id: "stone", name: "Old Stone", type: "monument" as const, x: 20, y: 30 },
    ] };
    const world = buildWorld(input);
    for (const type of sights) expect(world.markers).toContainEqual(expect.objectContaining({ id: `in-${type}`, icon: `g-${type}` }));
    expect(world.markers).toContainEqual(expect.objectContaining({ id: "stone", icon: "g-monument", scale: 1 }));
    expect(world.labels).toContainEqual(expect.objectContaining({ id: "stone", text: "Old Stone", kind: "inner" }));
    const city = buildCity(input, "vell")!;
    for (const type of sights) expect(city.markers).toContainEqual(expect.objectContaining({ id: `in-${type}`, icon: `g-${type}` }));
    }, 30_000);

  it("shows a point of interest a step before the monuments on the world map, and with the buildings in a city", () => {
    expect(rankOf("poi")).toBeLessThan(rankOf("monument"));
    for (const type of sights) expect(rankOf(type, 0, false, "city")).toBe(1);
  });
});
