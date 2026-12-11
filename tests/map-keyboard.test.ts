import { describe, expect, it } from "vitest";
import { selectionForDelete } from "../app/map/map-keyboard";

const key = { key: "Delete", defaultPrevented: false, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

describe("map Delete key", () => {
  it("uses the multi-selection in preference to a previously selected item", () => {
    expect(selectionForDelete(key, false, true, new Set(["a", "b"]), "old")).toEqual(new Set(["a", "b"]));
    expect(selectionForDelete(key, false, true, new Set(), "a")).toEqual(new Set(["a"]));
    expect(selectionForDelete(key, false, true, new Set(), undefined, "road")).toEqual(new Set(["road"]));
    expect(selectionForDelete(key, false, true, new Set())).toBeUndefined();
  });

  it("does not remove things while editing text, saving, or using modified and repeated keys", () => {
    const selected = new Set(["a"]);
    expect(selectionForDelete(key, true, true, selected)).toBeUndefined();
    expect(selectionForDelete(key, false, false, selected)).toBeUndefined();
    for (const change of [{ key: "Backspace" }, { repeat: true }, { defaultPrevented: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }]) {
      expect(selectionForDelete({ ...key, ...change }, false, true, selected)).toBeUndefined();
    }
  });
});
