import { describe, expect, it } from "vitest";
import { canvasSize, compileGlyph, inView, IDENTITY, MAX_PIXELS, MAX_SIDE, multiply, parseTransform, visibleView, covers, type ElementLike, type Matrix } from "../app/map/glyph-canvas";

/** An element tree as a plain object, with the attributes as SVG writes them. */
const el = (tagName: string, attrs: Record<string, string | number> = {}, ...children: ElementLike[]): ElementLike => ({
  tagName, children, getAttribute: (name) => (name in attrs ? String(attrs[name]) : null),
});
/** Paths are kept as their data, since `Path2D` is only in the browser. */
const compile = (root: ElementLike, defs: Record<string, ElementLike> = {}) => compileGlyph(root, (id) => defs[id], (d) => d);
const near = (m: Matrix, expected: Matrix) => m.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 6));

describe("transform attribute", () => {
  it("reads translate, scale, rotate and matrix, applied left to right outermost first", () => {
    near(parseTransform("translate(3 4)"), [1, 0, 0, 1, 3, 4]);
    near(parseTransform("translate(3)"), [1, 0, 0, 1, 3, 0]);
    near(parseTransform("scale(2)"), [2, 0, 0, 2, 0, 0]);
    near(parseTransform("scale(2,3)"), [2, 0, 0, 3, 0, 0]);
    near(parseTransform("rotate(90)"), [0, 1, -1, 0, 0, 0]);
    near(parseTransform("matrix(1 2 3 4 5 6)"), [1, 2, 3, 4, 5, 6]);
    near(parseTransform(undefined), IDENTITY);
    // translate then scale: the point (1, 1) is scaled first, then moved
    near(parseTransform("translate(10 20) scale(2)"), [2, 0, 0, 2, 10, 20]);
    // rotating 90 degrees about (1, 0) leaves (1, 0) where it is
    const [a, b, c, d, e, f] = parseTransform("rotate(90 1 0)");
    expect([a * 1 + c * 0 + e, b * 1 + d * 0 + f]).toEqual([expect.closeTo(1, 6), expect.closeTo(0, 6)]);
  });

  it("multiplies so the right one applies first", () => {
    near(multiply([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 5, 0]), [2, 0, 0, 2, 10, 0]);
  });
});

describe("compiling a glyph", () => {
  it("makes a path of a path, with its own colours and line, and no fill where the fill is none", () => {
    const ops = compile(el("g", {}, el("path", { d: "M0 0L1 1", fill: "none", stroke: "#123456", "stroke-width": "1.5", "stroke-linejoin": "round", "stroke-linecap": "round" })));
    expect(ops).toEqual([{ path: "M0 0L1 1", transform: IDENTITY, fill: undefined, stroke: "#123456", lineWidth: 1.5, lineJoin: "round", lineCap: "round", fillAlpha: 1, strokeAlpha: 1 }]);
  });

  it("fills black and does not stroke what sets neither, as SVG does", () => {
    const [op] = compile(el("g", {}, el("path", { d: "M0 0h1v1z" })));
    expect(op.fill).toBe("#000000");
    expect(op.stroke).toBeUndefined();
    expect(op.lineWidth).toBe(1);
    expect(op.lineJoin).toBe("miter");
  });

  it("draws nothing for a shape with neither fill nor stroke", () => {
    expect(compile(el("g", {}, el("path", { d: "M0 0h1v1z", fill: "none" })))).toEqual([]);
  });

  it("turns a rect, a circle and an ellipse into paths around the same area", () => {
    const [rect, circle, ellipse] = compile(el("g", { fill: "#aaa" },
      el("rect", { x: -2, y: -1, width: 4, height: 2 }), el("circle", { cx: 1, cy: 2, r: 3 }), el("ellipse", { cy: 8, rx: 4, ry: 1.3 })));
    expect(rect.path).toBe("M-2 -1h4v2h-4Z");
    expect(circle.path).toBe("M-2 2a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z");
    expect(ellipse.path).toBe("M-4 8a4 1.3 0 1 0 8 0a4 1.3 0 1 0 -8 0Z");
    expect(compile(el("g", {}, el("circle", { r: 0 })))).toEqual([]);
  });

  it("inherits from the groups above, and what a shape sets wins", () => {
    const ops = compile(el("g", { stroke: "#111", "stroke-width": 2, "stroke-linejoin": "round", "fill-opacity": ".25" },
      el("g", { fill: "#222" }, el("path", { d: "A" }), el("path", { d: "B", stroke: "#333", "stroke-width": ".5" })),
      el("path", { d: "C", fill: "none" })));
    expect(ops.map(({ path, fill, stroke, lineWidth, lineJoin, fillAlpha }) => ({ path, fill, stroke, lineWidth, lineJoin, fillAlpha }))).toEqual([
      { path: "A", fill: "#222", stroke: "#111", lineWidth: 2, lineJoin: "round", fillAlpha: 0.25 },
      { path: "B", fill: "#222", stroke: "#333", lineWidth: 0.5, lineJoin: "round", fillAlpha: 0.25 },
      { path: "C", fill: undefined, stroke: "#111", lineWidth: 2, lineJoin: "round", fillAlpha: 0.25 },
    ]);
  });

  it("multiplies opacity down the groups, and keeps stroke opacity apart from fill opacity", () => {
    const [op] = compile(el("g", { opacity: ".5" }, el("path", { d: "A", fill: "#000", stroke: "#000", "fill-opacity": ".4", "stroke-opacity": ".8", opacity: ".5" })));
    expect(op.fillAlpha).toBeCloseTo(0.1);
    expect(op.strokeAlpha).toBeCloseTo(0.2);
  });

  it("follows a use to what it refers to, moved by its x, y and transform, with the style it sets", () => {
    const tree = el("g", { id: "g-tree" }, el("path", { d: "T", fill: "#0a0" }));
    const house = el("g", { id: "g-house", stroke: "#000" }, el("rect", { width: 2, height: 2 }));
    const ops = compile(el("g", { id: "g-district" },
      el("use", { href: "#g-tree", x: 3, y: -4 }),
      el("use", { href: "#g-house", transform: "scale(2)", x: 1, y: 1, fill: "#c00" }),
      el("use", { href: "#nothing" })), { "g-tree": tree, "g-house": house });
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ path: "T", fill: "#0a0" });
    near(ops[0].transform, [1, 0, 0, 1, 3, -4]);
    expect(ops[1]).toMatchObject({ fill: "#c00", stroke: "#000" });
    // scale(2) then translate(1 1): a point moves by (1, 1) first, then doubles
    near(ops[1].transform, [2, 0, 0, 2, 2, 2]);
  });

  it("applies a transform on a group to what is in it, and stops a glyph that refers to itself", () => {
    const [op] = compile(el("g", { transform: "translate(5 0)" }, el("g", { transform: "scale(3)" }, el("path", { d: "A" }))));
    near(op.transform, [3, 0, 0, 3, 5, 0]);
    const loop = el("g", { id: "loop" }, el("path", { d: "A" }), el("use", { href: "#loop" }));
    expect(compile(loop, { loop }).length).toBeLessThan(20);
  });
});

describe("what is in the view", () => {
  const view = { x0: 100, y0: 100, x1: 200, y1: 200 };
  it("keeps a glyph whose reach touches the view, by its scale", () => {
    expect(inView({ x: 150, y: 150, scale: 1 }, view)).toBe(true);
    expect(inView({ x: 70, y: 150, scale: 1 }, view)).toBe(false); // 22 away at the most
    expect(inView({ x: 70, y: 150, scale: 2 }, view)).toBe(true); // 42 away
    expect(inView({ x: 150, y: 250, scale: 1 }, view)).toBe(false);
    expect(inView({ x: 150, y: 215, scale: 1 }, view)).toBe(true);
  });

  it("covers the viewport and half of it more on each side, clipped to the sheet and rounded outward", () => {
    const sheet = { width: 1000, height: 800 };
    // zoom 1, the sheet at 1 px per unit in a 400 x 300 viewport, centred
    expect(visibleView({ x: 0, y: 0, width: 1000, height: 800, viewport: { width: 400, height: 300 }, sheet })).toEqual({ x0: 100, y0: 100, x1: 900, y1: 700 });
    // zoomed to 4 px per unit and moved: the view is a small part of the sheet
    const zoomed = visibleView({ x: -1000, y: 200, width: 4000, height: 3200, viewport: { width: 400, height: 300 }, sheet });
    expect(zoomed.x0 % 50).toBe(0);
    expect(zoomed.x1 - zoomed.x0).toBeLessThanOrEqual(200 + 2 * 50);
    // not measured yet: the whole sheet
    expect(visibleView({ x: 0, y: 0, width: 0, height: 0, viewport: { width: 0, height: 0 }, sheet })).toEqual({ x0: 0, y0: 0, x1: 1000, y1: 800 });
    // the whole viewport inside the margin: never past the sheet
    const small = visibleView({ x: 0, y: 0, width: 200, height: 160, viewport: { width: 400, height: 300 }, sheet });
    expect(small).toEqual({ x0: 0, y0: 0, x1: 1000, y1: 800 });
  });

  it("does not change for a move that stays inside the same rounded edges", () => {
    const at = (x: number) => visibleView({ x, y: 0, width: 4000, height: 3200, viewport: { width: 400, height: 300 }, sheet: { width: 1000, height: 800 } });
    expect(at(-1001)).toEqual(at(-1003));
  });
});

describe("canvas size", () => {
  it("is the area at the screen's resolution when that fits", () => {
    expect(canvasSize(100, 50, 2, 2)).toMatchObject({ width: 400, height: 200, resolution: 4 });
  });

  it("is reduced to the limits, the same in both directions", () => {
    const wide = canvasSize(1000, 100, 20, 1);
    expect(wide.width).toBeLessThanOrEqual(MAX_SIDE);
    expect(wide.width / wide.height).toBeCloseTo(10, 0);
    const big = canvasSize(1000, 800, 10, 2);
    expect(big.width * big.height).toBeLessThanOrEqual(MAX_PIXELS);
    expect(big.width).toBeLessThanOrEqual(MAX_SIDE);
    expect(big.width / big.height).toBeCloseTo(1.25, 1);
    expect(big.resolution).toBeLessThan(20);
    const huge = canvasSize(1e5, 1e5, 100, 3);
    expect(huge.width * huge.height).toBeLessThanOrEqual(MAX_PIXELS);
    expect(huge.width).toBeGreaterThanOrEqual(1);
  });
});

describe("keeping the drawn canvas", () => {
  const at = { x: 0, y: 0, width: 1000, height: 700, viewport: { width: 1000, height: 700 }, sheet: { width: 1000, height: 700 } };
  it("takes no margin when asked for none, and the margined view covers the bare one", () => {
    const bare = visibleView({ ...at, width: 4000, height: 2800, margin: 0 }), wide = visibleView({ ...at, width: 4000, height: 2800 });
    expect(bare.x1 - bare.x0).toBeLessThan(wide.x1 - wide.x0);
    expect(covers(wide, bare)).toBe(true);
    expect(covers(bare, wide)).toBe(false);
  });
  it("still covers what a small pan shows, but not a pan past the margin", () => {
    const zoomed = { ...at, width: 4000, height: 2800 }, drawn = visibleView(zoomed);
    expect(covers(drawn, visibleView({ ...zoomed, x: 200, margin: 0 }))).toBe(true);
    expect(covers(drawn, visibleView({ ...zoomed, x: 1500, margin: 0 }))).toBe(false);
  });
});
