import { describe, expect, it } from "vitest";
import { inTextField, selectionForDelete, shortcutFor } from "../app/map/map-keyboard";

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

const press = (key: string, extra: Partial<Parameters<typeof shortcutFor>[0]> = {}) => ({ ...base, key, ...extra });
const base = { key: "", defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

describe("map shortcuts", () => {
  it("name what each key asks of the map", () => {
    const keys: [string, string | undefined][] = [["v", "select"], ["B", "box"], ["r", "road"], ["/", "search"], ["+", "zoom-in"], ["=", "zoom-in"], ["-", "zoom-out"], ["0", "reset"],
      ["ArrowLeft", "pan-left"], ["ArrowRight", "pan-right"], ["ArrowUp", "pan-up"], ["ArrowDown", "pan-down"], ["Backspace", "back"], ["?", "help"], ["x", undefined], ["Escape", undefined]];
    for (const [key, shortcut] of keys) expect(shortcutFor(press(key, key === "?" ? { shiftKey: true } : {}), false), key).toBe(shortcut);
  });

  it("undoes with Ctrl or Cmd+Z and redoes with Shift+Z or Ctrl+Y", () => {
    expect(shortcutFor(press("z", { ctrlKey: true }), false)).toBe("undo");
    expect(shortcutFor(press("z", { metaKey: true }), false)).toBe("undo");
    expect(shortcutFor(press("Z", { ctrlKey: true, shiftKey: true }), false)).toBe("redo");
    expect(shortcutFor(press("z", { metaKey: true, shiftKey: true }), false)).toBe("redo");
    expect(shortcutFor(press("y", { ctrlKey: true }), false)).toBe("redo");
    expect(shortcutFor(press("y", { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press("c", { ctrlKey: true }), false)).toBeUndefined();
  });

  it("leaves every key to a text field while one is being typed in", () => {
    for (const key of ["v", "b", "r", "/", "+", "-", "0", "ArrowLeft", "Backspace", "?"]) expect(shortcutFor(press(key), true), key).toBeUndefined();
    expect(shortcutFor(press("z", { ctrlKey: true }), true)).toBeUndefined();
    expect(shortcutFor(press("z", { ctrlKey: true, shiftKey: true }), true)).toBeUndefined();
    expect(shortcutFor(press("y", { ctrlKey: true }), true)).toBeUndefined();
  });

  it("does not take letters with Alt, or keys another handler already took", () => {
    expect(shortcutFor(press("v", { altKey: true }), false)).toBeUndefined();
    expect(shortcutFor(press("v", { defaultPrevented: true }), false)).toBeUndefined();
    expect(shortcutFor(press("v", { shiftKey: true }), false)).toBeUndefined();
  });

  it("leaves the arrows to something that scrolls", () => {
    expect(shortcutFor(press("ArrowDown"), false, true)).toBeUndefined();
    expect(shortcutFor(press("v"), false, true)).toBe("select");
  });

  it("finds a text field from where the key was pressed", () => {
    expect(inTextField(null)).toBe(false);
    expect(inTextField({} as EventTarget)).toBe(false);
  });
});

describe("open city", () => {
  it("is the O key", () => {
    expect(shortcutFor({ key: "o", defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, false)).toBe("open");
  });
});
