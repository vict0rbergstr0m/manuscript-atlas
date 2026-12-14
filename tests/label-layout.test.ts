import { describe, expect, it, vi } from "vitest";
import { boxOf, GAP, loadLabelSize, placeLabels, SHRINK, slotBox, type LabelSpec, type Rect } from "../app/map/label-layout";

const icon = (x: number, y: number, r = 10): Rect => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
const spec = (id: string, anchor: Rect, extra: Partial<LabelSpec> = {}): LabelSpec => ({ id, w: 60, h: 14, ascent: 11, rank: 2, anchor, ...extra });
const touch = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const one = (s: LabelSpec, obstacles: Rect[] = []) => placeLabels([s], [...obstacles, s.anchor!].filter(Boolean))[0];

describe("label placing", () => {
  it("puts a label right beside its icon when that is free", () => {
    const a = icon(100, 100), p = one(spec("a", a));
    expect(p).toMatchObject({ shown: true, align: "start", x: a.x1 + GAP, y: 100 - 7 + 11 });
    expect(p).not.toHaveProperty("leader");
  });

  it("falls back to the left, then above, then below when the sides are blocked", () => {
    const a = icon(100, 100), right = { x0: 112, y0: 92, x1: 190, y1: 108 }, left = { x0: 10, y0: 92, x1: 88, y1: 108 };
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

  it("hides a label whose near slots are all taken, rather than sending it far off", () => {
    const a = icon(200, 200);
    // a block round the icon covers every near slot, with room beyond it
    const p = one(spec("a", a), [{ x0: a.x0 - 15, y0: a.y0 - 15, x1: a.x1 + 15, y1: a.y1 + 15 }]);
    expect(p.shown).toBe(false);
  });

  it("keeps every shown icon label within a gap of its icon", () => {
    const specs = Array.from({ length: 40 }, (_, i) => spec(`i${i}`, icon((i % 8) * 50 + 25, Math.floor(i / 8) * 40 + 25, 8), { w: 44 }));
    const out = placeLabels(specs, specs.map((s) => s.anchor!));
    expect(out.filter((p) => p.shown).length).toBeGreaterThan(10);
    out.forEach((p, i) => {
      if (!p.shown) return;
      const a = specs[i].anchor!, dx = Math.max(a.x0 - p.box.x1, p.box.x0 - a.x1, 0), dy = Math.max(a.y0 - p.box.y1, p.box.y0 - a.y1, 0);
      expect(Math.max(dx, dy)).toBeLessThanOrEqual(GAP + 1e-9);
      expect(p).not.toHaveProperty("leader");
    });
  });

  it("shrinks an icon's name to 0.85 when only that fits, and hides it past that", () => {
    const a = icon(100, 100), wall = (x0: number, x1: number): Rect => ({ x0, y0: 0, x1, y1: 400 });
    // left of the icon is blocked at 20; right gives 60 * 0.85 = 51 but not 60
    const above = { x0: 0, y0: 0, x1: 400, y1: 80 }, below = { x0: 0, y0: 120, x1: 400, y1: 400 };
    const fit = (room: number) => one(spec("a", a, { font: 14 }), [above, below, wall(0, 90), wall(115 + room, 400)]);
    expect(fit(60)).toMatchObject({ shown: true, scale: 1 });
    expect(fit(52)).toMatchObject({ shown: true, scale: 0.85, align: "start" });
    expect(fit(52).box.x1 - fit(52).box.x0).toBeCloseTo(51);
    expect(fit(40).shown).toBe(false);
    // and not below the floor
    expect(one(spec("a", a, { font: 9 }), [above, below, wall(0, 90), wall(115 + 52, 400)]).shown).toBe(false);
  });

  it("gives a forced label its best near slot even when it overlaps", () => {
    const a = icon(100, 100), p = placeLabels([spec("a", a, { force: true })], [a, { x0: -500, y0: -500, x1: 500, y1: 500 }])[0];
    expect(p).toMatchObject({ shown: true, scale: 1, align: "start" });
    expect(p.box).toEqual(slotBox(a, 60, 14, "right", GAP));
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

describe("places without an icon", () => {
  const foot = (id: string, x: number, y: number, r: number, extra: Partial<LabelSpec> = {}): LabelSpec => {
    const s = 0.3 * r;
    return { id, w: 50, h: 14, ascent: 11, rank: 2, late: true, scales: SHRINK, font: 15, centres: [{ x, y }, { x, y: y - s }, { x, y: y + s }, { x: x - s, y }, { x: x + s, y }], ...extra };
  };

  it("centres the name on the place, and its own footprint does not block it", () => {
    // the footprint is no obstacle: only icons are, and this place has none
    const p = placeLabels([foot("keep", 100, 100, 30)], [icon(300, 300)])[0];
    expect(p).toMatchObject({ shown: true, align: "middle", scale: 1, x: 100 });
    expect((p.box.x0 + p.box.x1) / 2).toBe(100);
    expect((p.box.y0 + p.box.y1) / 2).toBe(100);
  });

  it("tries spots inside the footprint, then shrinks, then hides, never leaving it", () => {
    const r = 60, centreHit = { x0: 98, y0: 98, x1: 102, y1: 102 };
    const p = placeLabels([foot("keep", 100, 100, r)], [centreHit])[0];
    expect(p.shown).toBe(true);
    const cx = (p.box.x0 + p.box.x1) / 2, cy = (p.box.y0 + p.box.y1) / 2;
    expect(Math.hypot(cx - 100, cy - 100)).toBeLessThanOrEqual(0.3 * r + 1e-9);
    // a block over the whole footprint: nothing fits at any size
    expect(placeLabels([foot("keep", 100, 100, r)], [{ x0: 20, y0: 20, x1: 180, y1: 180 }])[0].shown).toBe(false);
    // 50 wide, between blocks 48 apart: only 0.85 (42.5) fits at the centre, the other spots being blocked too
    const tight = [{ x0: 0, y0: 0, x1: 76, y1: 200 }, { x0: 124, y0: 0, x1: 200, y1: 200 }];
    expect(placeLabels([foot("keep", 100, 100, r)], tight)[0]).toMatchObject({ shown: true, scale: 0.85 });
    expect(placeLabels([foot("keep", 100, 100, r, { font: 9 })], tight)[0].shown).toBe(false);
  });

  it("is placed after the names of icons, and a forced one stays centred", () => {
    const a = icon(130, 100), name = spec("icon", a, { rank: 5 });
    const out = placeLabels([foot("keep", 100, 100, 30, { rank: 0 }), name], [a]);
    expect(out[1].box).toEqual(slotBox(a, 60, 14, "right", GAP));
    const forced = placeLabels([foot("keep", 100, 100, 30, { force: true })], [{ x0: 40, y0: 40, x1: 160, y1: 160 }])[0];
    expect(forced).toMatchObject({ shown: true, x: 100 });
  });
});

describe("area labels", () => {
  const area = (id: string, x: number, y: number, extra: Partial<LabelSpec> = {}): LabelSpec =>
    ({ id, w: 100, h: 14, ascent: 11, rank: 2, centres: [{ x, y }], late: true, scales: SHRINK, font: 12, ...extra });

  it("come after the labels of icons, which keep their spot", () => {
    const a = icon(100, 100), name = spec("icon", a, { rank: 5 });
    const out = placeLabels([area("district", 160, 100, { rank: 1 }), name], [a]);
    expect(out[1].box).toEqual(slotBox(a, 60, 14, "right", GAP));
    expect(out[1].shown).toBe(true);
    // the area's name wanted the same ground, and found none free at any size
    expect(out[0].shown).toBe(false);
  });

  it("never overlap, and the bigger area keeps its spot", () => {
    const specs = [area("small", 100, 100, { area: 100 }), area("big", 110, 100, { area: 900 }), area("far", 400, 300)];
    const out = placeLabels(specs, []);
    expect(out[1]).toMatchObject({ shown: true, scale: 1 });
    expect(out[0].shown).toBe(false);
    expect(out[2].shown).toBe(true);
    const shown = out.filter((p) => p.shown);
    for (const [i, p] of shown.entries()) for (const q of shown.slice(i + 1)) expect(touch(p.box, q.box)).toBe(false);
  });

  it("shrink before they hide, and no further than the floor", () => {
    // a 100 wide name has 90 between two icons: free only at 0.85
    const blocks = [{ x0: 0, y0: 90, x1: 55, y1: 110 }, { x0: 145, y0: 90, x1: 200, y1: 110 }];
    expect(placeLabels([area("a", 100, 100)], blocks)[0]).toMatchObject({ shown: true, scale: 0.85 });
    // and at the floor, no smaller size is tried
    const tight = [{ x0: 0, y0: 90, x1: 65, y1: 110 }, { x0: 135, y0: 90, x1: 200, y1: 110 }];
    expect(placeLabels([area("a", 100, 100)], tight)[0].shown).toBe(false);
    expect(placeLabels([area("a", 100, 100, { font: 9 })], tight)[0].shown).toBe(false);
    expect(placeLabels([area("a", 100, 100, { font: 11 })], blocks)[0]).toMatchObject({ shown: true, scale: 0.85 });
  });

  it("move to another spot of the area when the first is taken", () => {
    const out = placeLabels([area("a", 100, 100, { centres: [{ x: 100, y: 100 }, { x: 100, y: 160 }] })], [{ x0: 40, y0: 80, x1: 160, y1: 120 }]);
    expect(out[0]).toMatchObject({ shown: true, scale: 1 });
    expect(out[0].box.y0).toBeGreaterThan(120);
  });

  it("scale with the reader's label size, so bigger names crowd out earlier", () => {
    const size = { w: 100, h: 14, ascent: 11 };
    expect(boxOf(size, 1.5)).toEqual({ w: 150, h: 21, ascent: 16.5 });
    const gap = [{ x0: 0, y0: 90, x1: 40, y1: 110 }, { x0: 160, y0: 90, x1: 200, y1: 110 }];
    const at = (unit: number) => placeLabels([{ id: "a", ...boxOf(size, unit), ascent: 11 * unit, rank: 1, centres: [{ x: 100, y: 100 }], late: true }], gap)[0];
    expect(at(1).shown).toBe(true);
    expect(at(1.5).shown).toBe(false);
  });

  it("stay in view of a lot of labels quickly", () => {
    const specs = Array.from({ length: 600 }, (_, i) => spec(`i${i}`, icon((i % 30) * 40 + 20, Math.floor(i / 30) * 40 + 20, 6), { w: 50 }));
    specs.push(...Array.from({ length: 40 }, (_, i) => area(`a${i}`, (i % 8) * 150 + 60, Math.floor(i / 8) * 150 + 60)));
    const start = performance.now();
    placeLabels(specs, specs.flatMap((s) => (s.anchor ? [s.anchor] : [])));
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("label size", () => {
  const store = (value: string | null) => ({ getItem: () => value, removeItem: vi.fn() });
  it("is 100% unless a valid size was saved", () => {
    expect(loadLabelSize(store(null))).toBe(100);
    expect(loadLabelSize(store("130"))).toBe(130);
    expect(loadLabelSize(store("70"))).toBe(70);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const bad of ["65", "165", "115", "abc"]) {
      const s = store(bad);
      expect(loadLabelSize(s)).toBe(100);
      expect(s.removeItem).toHaveBeenCalledWith("atlas-map-label-size");
    }
  });
});
