import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadIconSize } from "../app/map/map-canvas";
import { Markers } from "../app/map/sheet";
import { iconScale, labelScale } from "../lib/map-gen/detail";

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
