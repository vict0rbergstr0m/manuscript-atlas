import { describe, expect, it } from "vitest";
import { DOUBLE_MS, labelClick, placeOfLabel } from "../app/map/label-click";
import { Labels } from "../app/map/sheet";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

describe("clicking a label", () => {
  it("selects the place of the label's own id, but not a gate's note", () => {
    expect(placeOfLabel("collis")).toBe("collis");
    expect(placeOfLabel("gate:collis")).toBeUndefined();
    expect(placeOfLabel(undefined)).toBeUndefined();
  });

  it("opens the place on a second click on it in quick succession, not on another place's", () => {
    expect(labelClick(undefined, "a", 1000).open).toBe(false);
    expect(labelClick({ id: "a", time: 1000 }, "a", 1000 + DOUBLE_MS).open).toBe(true);
    expect(labelClick({ id: "a", time: 1000 }, "a", 1000 + DOUBLE_MS + 1).open).toBe(false);
    expect(labelClick({ id: "a", time: 1000 }, "b", 1100).open).toBe(false);
  });

  it("marks every label but a gate's as one that takes the pointer, with its place's id", () => {
    const html = renderToStaticMarkup(createElement(Labels, { ranks: { d: 4 }, labels: [
      { id: "d", text: "Gang quarter", x: 1, y: 2, kind: "district", size: 11, room: 20 },
      { id: "t", text: "to Farton", x: 5, y: 6, kind: "gate" },
    ] }));
    expect(html).toMatch(/data-id="d"[^>]*data-pick=""/);
    expect(html).not.toMatch(/data-id="gate:t"[^>]*data-pick/);
  });
});
