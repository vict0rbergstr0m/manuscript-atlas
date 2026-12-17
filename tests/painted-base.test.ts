import { describe, expect, it } from "vitest";
import { buildWorld } from "../lib/map-gen";
import { LIGHT, hillShade, paintBase } from "../lib/map-style";
import { coastInput } from "../app/map/lab/scenes";

/** A grid whose height is `f(col, row)`. */
const grid = (cols: number, rows: number, f: (c: number, r: number) => number) => Float32Array.from({ length: cols * rows }, (_, i) => f(i % cols, Math.floor(i / cols)));

describe("hillShade", () => {
  const cols = 24, rows = 24, at = (s: Float32Array, c: number, r: number) => s[r * cols + c];
  it("is zero on the flat and on water", () => {
    expect(hillShade(grid(cols, rows, () => 0.5), cols, rows, 4).every((v) => v === 0)).toBe(true);
    expect(hillShade(grid(cols, rows, (c) => -0.5 - c * 0.01), cols, rows, 4).every((v) => v === 0)).toBe(true);
  });
  it("lights a slope that rises away from the north-west light and shades one that rises towards it", () => {
    const towardsSouthEast = hillShade(grid(cols, rows, (c, r) => 0.5 + (c + r) * 0.01), cols, rows, 4);
    const towardsNorthWest = hillShade(grid(cols, rows, (c, r) => 0.5 - (c + r) * 0.01), cols, rows, 4);
    expect(at(towardsSouthEast, 12, 12)).toBeGreaterThan(0.2);
    expect(at(towardsNorthWest, 12, 12)).toBeLessThan(-0.1);
    // The light is the upper left, so a slope along the light's own line is the strongest, one across it nothing.
    expect(LIGHT[0]).toBeLessThan(0);
    expect(Math.abs(at(hillShade(grid(cols, rows, (c, r) => 0.5 + (c - r) * 0.01), cols, rows, 4), 12, 12))).toBeLessThan(1e-3);
  });
  it("stays within -1..1 and shades steep high ground more than the same slope on the plain", () => {
    const steep = (base: number) => at(hillShade(grid(cols, rows, (c, r) => base + (c + r) * 0.004), cols, rows, 4), 12, 12);
    expect(steep(0.9)).toBeGreaterThan(steep(0.35));
    expect(steep(0.9)).toBeLessThanOrEqual(1);
    expect(hillShade(grid(cols, rows, (c, r) => 2 * (c + r)), cols, rows, 4).every((v) => Math.abs(v) <= 1)).toBe(true);
  });
});

describe("the ground grid of a world", () => {
  const world = buildWorld(coastInput), { relief } = world;
  it("covers the sheet at the step it names", () => {
    expect(relief.step).toBe(4);
    expect(relief.cols).toBe(Math.ceil(world.width / 4) + 1);
    expect(relief.rows).toBe(Math.ceil(world.height / 4) + 1);
    for (const a of [relief.e, relief.forest, relief.marsh]) expect(a.length).toBe(relief.cols * relief.rows);
  });
  it("is sea in the west, where the input puts the sea, and land with forest in the middle", () => {
    const at = (x: number, y: number) => Math.round(y / 4) * relief.cols + Math.round(x / 4);
    expect(relief.e[at(30, 360)]).toBeLessThan(0);
    expect(relief.e[at(450, 380)]).toBeGreaterThan(0);
    expect(relief.forest[at(440, 385)]).toBeGreaterThan(0.3);
    expect(relief.marsh.every((v) => v === 0)).toBe(true);
  });
  it("is one object while the ground is unchanged, and survives a clone", () => {
    const moved = structuredClone(buildWorld({ ...coastInput, places: coastInput.places.map((p) => p.id === "merrow" ? { ...p, x: 40 } : p) }).relief);
    expect(buildWorld({ ...coastInput, places: [...coastInput.places] }).relief).toBe(relief);
    expect(moved.key).toBe(relief.key);
    expect(Buffer.compare(new Uint8Array(moved.e.buffer), new Uint8Array(relief.e.buffer))).toBe(0);
  });
});

describe("paintBase", () => {
  const world = buildWorld(coastInput), a = paintBase(world.relief, world.width, world.height), b = paintBase(world.relief, world.width, world.height);
  it("is the sheet's size and the same on every run", () => {
    expect([a.width, a.height]).toEqual([1000, 700]);
    expect(Buffer.compare(new Uint8Array(a.data.buffer), new Uint8Array(b.data.buffer))).toBe(0);
  });
  it("glazes the sea by its depth and washes the forest green", () => {
    const px = (x: number, y: number) => Array.from(a.data.slice((y * a.width + x) * 4, (y * a.width + x) * 4 + 4));
    // Far out the water is slate (blue over red), a stretch of the shallows is lighter and greener, and the glaze is a thin one.
    const deep = px(30, 360), shallow = world.relief.shore[Math.round(360 / 4) * world.relief.cols + Math.round(250 / 4)] > 0 ? px(250, 360) : deep;
    expect(deep[3]).toBeGreaterThan(40);
    expect(deep[3]).toBeLessThan(200);
    expect(deep[2]).toBeGreaterThan(deep[0]);
    expect(shallow[1]).toBeGreaterThan(shallow[0]);
    const [r, g, bl, alpha] = px(440, 385);
    expect(alpha).toBeGreaterThan(40);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(bl);
  });
});
