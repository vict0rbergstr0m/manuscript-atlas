import { describe, expect, it } from "vitest";
import { leave, reconcile, startTracking, type Item } from "../app/map/marker-motion";

const item = (key: string, x = 10, y = 20): Item<string> => ({ key, value: key, spot: { x, y, offsetX: 0, offsetY: -28 } });
const keys = (t: { entries: { key: string; exiting: boolean }[] }) => t.entries.map((e) => `${e.key}${e.exiting ? "!" : ""}`);

describe("marker motion", () => {
  it("shows the first set without an entrance", () => {
    expect(startTracking([item("a")]).entries).toMatchObject([{ key: "a", fresh: false, exiting: false }]);
  });

  it("keeps the entry of a marker that stays, so its element and move carry on", () => {
    const first = startTracking([item("a", 1, 1)]);
    const next = reconcile(first, [item("a", 50, 50)]);
    expect(next.entries[0]).toMatchObject({ key: "a", fresh: false, exiting: false });
  });

  it("brings a newcomer in fresh, with nowhere to come from", () => {
    const next = reconcile(startTracking([item("a")]), [item("a"), item("b")]);
    expect(next.entries[1]).toMatchObject({ key: "b", fresh: true, from: undefined });
  });

  it("keeps a leaver, exiting, with what it last showed", () => {
    const next = reconcile(startTracking([item("a"), item("b")]), [item("b")]);
    expect(keys(next)).toEqual(["a!", "b"]);
    expect(next.entries[0].value).toBe("a");
  });

  it("keeps the order markers were first shown in, so none is moved in the page", () => {
    let t = startTracking([item("a"), item("b"), item("c")]);
    t = reconcile(t, [item("c"), item("d"), item("a"), item("b")]);
    expect(keys(t)).toEqual(["a", "b", "c", "d"]);
  });

  it("sends a returning marker from the last spot it stood at", () => {
    let t = startTracking([item("a", 5, 6)]);
    t = reconcile(t, [item("b")]);
    t = leave(t, "a");
    t = reconcile(t, [item("a", 70, 80)]);
    expect(t.entries.find((e) => e.key === "a")).toMatchObject({ fresh: true, from: { x: 5, y: 6, offsetX: 0, offsetY: -28 } });
  });

  it("turns a marker around that comes back while it is leaving", () => {
    let t = reconcile(startTracking([item("a")]), []);
    expect(t.entries[0].exiting).toBe(true);
    t = reconcile(t, [item("a", 9, 9)]);
    expect(t.entries[0]).toMatchObject({ key: "a", exiting: false, fresh: false });
    expect(leave(t, "a")).toBe(t);
  });

  it("removes a leaver once it is done, and only that", () => {
    const t = reconcile(startTracking([item("a"), item("b")]), [item("b")]);
    expect(keys(leave(t, "a"))).toEqual(["b"]);
    expect(leave(t, "b")).toBe(t);
  });
});
