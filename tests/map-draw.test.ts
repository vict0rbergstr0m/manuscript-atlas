import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GeneratedCity } from "../app/map/generated-city";
import { GeneratedMap } from "../app/map/generated-map";
import { buildCity, buildWorld, type MapInput } from "../lib/map-gen";
import { sample, townInput } from "./city-plan-fixtures";

vi.setConfig({ testTimeout: 60_000 });

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;
/** A town with everything drawn: outskirts, a wall with gates, a market, a temple and a castle. */
const crowded = (): MapInput => {
  const input = townInput(3), city = input.places.find(({ id }) => id === "city")!;
  Object.assign(city, { outskirts: "many", population: 60000 });
  for (const [i, type] of (["market", "temple", "castle", "park", "harbour"] as const).entries()) input.places.push({ id: `l${i}`, name: `L${i}`, type, parentId: "city" });
  input.places.push({ id: "forest", name: "Wood", type: "forest", x: 40, y: 40, reach: 8 });
  return input;
};

describe("the drawn map", () => {
  it("draws what repeats as one path to a style", () => {
    const city = buildCity(crowded(), "city")!, html = renderToStaticMarkup(createElement(GeneratedCity, { city }));
    expect(city.fields.length).toBeGreaterThan(3);
    expect(count(html, /<path class="fld"/g)).toBeLessThanOrEqual(3);
    expect(city.towers.length).toBeGreaterThan(1);
    // the wall's towers, its gates' towers and the outer wall's, but no circle each
    expect(count(html, /<path class="tw-base"/g)).toBeLessThanOrEqual(2 + city.landmarks.length);
    expect(count(html, /<(circle|rect) class="(tower|gate|pier|bdeck)"/g)).toBe(0);
    expect(count(html, /<path class="(gate|wquay|pier|bdeck|bpara|bpost)"/g)).toBeLessThanOrEqual(8);
    expect(count(html, /<path class="lm-ground"/g)).toBeLessThanOrEqual(city.landmarks.length);
  });

  it("draws the districts' tints under the houses and their borders, and leaves both out with borders off", () => {
    const city = buildCity(crowded(), "city")!, html = renderToStaticMarkup(createElement(GeneratedCity, { city })), off = renderToStaticMarkup(createElement(GeneratedCity, { city, borders: false }));
    expect(city.districts.length).toBeGreaterThan(0);
    expect(count(html, /<path class="dfill"/g)).toBe(city.districts.length);
    expect(count(html, /<path class="dline"/g)).toBe(city.districts.length);
    // in the ground's sheet, before the first of the glyph bands
    expect(html.indexOf('class="dfill"')).toBeLessThan(html.indexOf("<use"));
    expect(html.indexOf('class="dfill"')).toBeLessThan(html.indexOf('class="roof'));
    expect(off).not.toMatch(/dline|dfill/);
    expect(readFileSync("app/globals.css", "utf8")).toMatch(/\.dtint, \.atlas-sheet \.dline \{ pointer-events: none/);
  });

  it("draws the glyphs on one canvas layer (of tiles) between the ground and the top, not as shapes of their own", () => {
    const city = buildCity(crowded(), "city")!, html = renderToStaticMarkup(createElement(GeneratedCity, { city }));
    // the outskirts' houses are roofs now, not glyphs: the glyphs left outside the walls are trees and peaks
    expect(city.glyphs.length).toBeGreaterThan(20);
    expect(count(html, /<div [^>]*data-layer="glyphs"/g)).toBe(1);
    // the ground's sheet, the canvas, then the top: the landmarks' own trees are the only glyphs left as <use>
    const canvas = html.indexOf('data-layer="glyphs"'), top = html.lastIndexOf("<svg ");
    expect(html.indexOf('class="dtint"')).toBeLessThan(canvas);
    expect(canvas).toBeLessThan(top);
    expect(count(html.slice(0, canvas), /<use href="#g-/g)).toBe(0);
    expect(count(html, /<use href="#g-(tree|tree2|peak|hill)"/g)).toBeLessThan(city.glyphs.length);
  });

  it("draws the world's houses and glyphs on a canvas too, and keeps the pointer for what can be used", () => {
    const world = buildWorld(sample()), html = renderToStaticMarkup(createElement(GeneratedMap, { world }));
    expect(world.houses.length).toBeGreaterThan(10);
    expect(count(html, /<div [^>]*data-layer="glyphs"/g)).toBe(1);
    expect(count(html, /<use href="#g-house"/g)).toBe(0);
    expect(count(html, /<circle class="tower"/g)).toBe(0);
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/\.map-terrain > svg \{[^}]*pointer-events: none/);
    for (const name of ["handle", "blob-handle", "road-hit"]) expect(css, name).toMatch(new RegExp(`\\.atlas-sheet \\.${name} \\{[^}]*pointer-events: (visiblePainted|stroke)`));
  });
});
