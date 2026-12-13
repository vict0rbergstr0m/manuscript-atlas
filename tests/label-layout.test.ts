import { describe, expect, it } from "vitest";
import { GAP, placeLabels, type LabelSpec, type Rect } from "../app/map/label-layout";

const icon = (x: number, y: number, r = 10): Rect => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
const spec = (id: string, anchor: Rect, extra: Partial<LabelSpec> = {}): LabelSpec => ({ id, w: 60, h: 14, ascent: 11, rank: 2, anchor, ...extra });
const touch = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const one = (s: LabelSpec, obstacles: Rect[] = []) => placeLabels([s], [...obstacles, s.anchor!].filter(Boolean))[0];

describe("label placing", () => {
  it("puts a label right beside its icon when that is free", () => {
    const a = icon(100, 100), p = one(spec("a", a));
    expect(p).toMatchObject({ shown: true, align: "start", x: a.x1 + GAP, y: 100 - 7 + 11 });
    expect(p.leader).toBeUndefined();
  });

  it("falls back to the left, then above, then below when the sides are blocked", () => {
    const a = icon(100, 100), right = { x0: 112, y0: 80, x1: 190, y1: 120 }, left = { x0: 10, y0: 80, x1: 88, y1: 120 };
    expect(one(spec("a", a), [right]).align).toBe("end");
    const above = one(spec("a", a), [right, left]);
    expect(above.align).toBe("middle");
    expect(above.box.y1).toBeLessThan(a.y0);
    expect(one(spec("a", a), [right, left, { x0: 60, y0: 60, x1: 140, y1: 87 }]).box.y0).toBeGreaterThan(a.y1);
  });

  it("never overlaps a placed label or an icon, and a lower rank gives way", () => {
    // two icons close together: both want the right side
    const specs = [spec("far", icon(100, 100), { rank: 3 }), spec("near", icon(100, 118), { rank: 1 }), spec("third", icon(140, 109), { rank: 2 })];
    const icons = specs.map((s) => s.anchor!);
    const out = placeLabels(specs, icons);
    expect(out[1].shown).toBe(true);
    const shown = out.filter((p) => p.shown);
    expect(shown.length).toBeGreaterThan(1);
    for (const [i, p] of shown.entries()) {
      for (const other of icons) expect(touch(p.box, other)).toBe(false);
      for (const q of shown.slice(i + 1)) expect(touch(p.box, q.box)).toBe(false);
    }
  });

  it("uses a leader at the far ring when the near slots are taken", () => {
    const a = icon(200, 200);
    // a block round the icon covers every near slot, with room beyond it
    const p = one(spec("a", a), [{ x0: a.x0 - 15, y0: a.y0 - 15, x1: a.x1 + 15, y1: a.y1 + 15 }]);
    expect(p.shown).toBe(true);
    expect(p.leader).toBeDefined();
    const [from, to] = p.leader!;
    expect(from.x >= a.x0 && from.x <= a.x1 && from.y >= a.y0 && from.y <= a.y1).toBe(true);
    expect(to.x >= p.box.x0 && to.x <= p.box.x1 && to.y >= p.box.y0 && to.y <= p.box.y1).toBe(true);
  });

  it("hides a label with no room, or outside the bounds, but keeps a forced one", () => {
    const a = icon(30, 30), wall = { x0: -500, y0: -500, x1: 500, y1: 500 };
    expect(placeLabels([spec("a", a)], [wall])[0].shown).toBe(false);
    expect(placeLabels([spec("a", a, { force: true })], [wall])[0].shown).toBe(true);
    // a tight sheet leaves no spot beside it
    expect(placeLabels([spec("a", a)], [a], { x0: 0, y0: 0, x1: 50, y1: 50 })[0].shown).toBe(false);
  });

  it("places the best rank first, then weight, then the larger area, the same every time", () => {
    // one free spot of two: the better one takes it
    const a = icon(100, 100), b = icon(100, 100);
    const specs = [spec("low", a, { rank: 3 }), spec("high", b, { rank: 1 })];
    const block = [{ x0: 0, y0: 0, x1: 200, y1: 78 }, { x0: 0, y0: 122, x1: 200, y1: 200 }, { x0: 0, y0: 0, x1: 88, y1: 200 }, { x0: 180, y0: 0, x1: 400, y1: 200 }];
    const out = placeLabels(specs, [a, ...block]);
    expect(out.map((p) => p.shown)).toEqual([false, true]);
    expect(placeLabels([...specs].reverse(), [a, ...block]).map((p) => p.shown)).toEqual([true, false]);
    const tie = [spec("q", a, { weight: 4 }), spec("p", a, { weight: 2 })];
    expect(placeLabels(tie, [a, ...block]).map((p) => p.shown)).toEqual([false, true]);
  });

  it("tries an area's other centres and hides it when none is free", () => {
    const hill: LabelSpec = { id: "h", w: 80, h: 16, ascent: 12, rank: 2, centres: [{ x: 100, y: 100 }, { x: 300, y: 100 }] };
    const icons = [icon(100, 100)];
    const p = placeLabels([hill], icons)[0];
    expect(p).toMatchObject({ shown: true, align: "middle", x: 300 });
    expect(placeLabels([hill], [...icons, icon(300, 100)])[0].shown).toBe(false);
    expect(placeLabels([{ ...hill, keep: true }], [...icons, icon(300, 100)])[0]).toMatchObject({ shown: true, x: 100 });
  });

  it("gives no label to a place without a shown icon: it has no spec to place", () => {
    expect(placeLabels([], [icon(0, 0)])).toEqual([]);
  });
});
