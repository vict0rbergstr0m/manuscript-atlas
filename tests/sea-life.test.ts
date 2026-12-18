import { describe, expect, it } from "vitest";
import { buildWorld, cartouchePlace, cartoucheSize, FRAME_INSET, labelBox, OPEN_SEA, rhumbLines, rhumbOrigin, seaLife, lakeAt, shoreAt, titleLines, type Box } from "../lib/map-gen";
import { coastInput, countryInput } from "../app/map/lab/scenes";

const coast = buildWorld(coastInput), country = buildWorld(countryInput);
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe("seaLife", () => {
  it("stands in open sea, far from every shore", () => {
    const life = seaLife(coast, []);
    expect(life.length).toBeGreaterThan(0);
    for (const { x, y } of life) {
      expect(shoreAt(coast.relief, x, y)).toBeGreaterThan(OPEN_SEA);
      expect(lakeAt(coast.relief, x, y)).toBe(false);
      expect(x).toBeGreaterThan(FRAME_INSET);
      expect(x).toBeLessThan(coast.width - FRAME_INSET);
    }
  });
  it("is the same every time, and keeps to the seed", () => {
    expect(seaLife(coast, [])).toEqual(seaLife(buildWorld(coastInput), []));
    const other = buildWorld({ ...coastInput, seed: 77 });
    expect(seaLife(other, [])).not.toEqual(seaLife(coast, []));
  });
  it("has at most four ships and two creatures, and leaves a map without sea alone", () => {
    const life = seaLife(coast, []);
    expect(life.filter(({ icon }) => icon.startsWith("g-ship")).length).toBeLessThanOrEqual(4);
    expect(life.filter(({ icon }) => !icon.startsWith("g-ship")).length).toBeLessThanOrEqual(2);
    expect(seaLife(country, [])).toEqual([]);
  });
  it("keeps clear of what it is told to avoid, such as the cartouche", () => {
    const free = seaLife(coast, []), first = free[0];
    const block: Box = { x0: first.x - 60, y0: first.y - 60, x1: first.x + 60, y1: first.y + 60 };
    const moved = seaLife(coast, [block]);
    for (const { x, y } of moved) expect(overlaps({ x0: x - 5, y0: y - 5, x1: x + 5, y1: y + 5 }, block)).toBe(false);
    const { box } = cartouchePlace(coast, 2);
    for (const { x, y } of seaLife(coast, [box])) expect(overlaps({ x0: x - 5, y0: y - 5, x1: x + 5, y1: y + 5 }, box)).toBe(false);
  });
  it("keeps its creatures apart", () => {
    const life = seaLife(coast, []);
    for (const a of life) for (const b of life) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(100);
  });
});

describe("cartouchePlace", () => {
  it("picks the same corner for the same world and title, inside the sheet and the frame", () => {
    for (const world of [coast, country]) for (const lines of [1, 2]) {
      const a = cartouchePlace(world, lines), b = cartouchePlace(world, lines), { w, h } = cartoucheSize(lines);
      expect(a).toEqual(b);
      expect(a.box.x1 - a.box.x0).toBe(w);
      expect(a.box.y1 - a.box.y0).toBe(h);
      expect(a.box.x0).toBeGreaterThanOrEqual(FRAME_INSET);
      expect(a.box.x1).toBeLessThanOrEqual(world.width - FRAME_INSET);
      expect(a.box.y1).toBeLessThanOrEqual(world.height - FRAME_INSET);
    }
  });
  it("keeps off the names when a corner is free of them", () => {
    for (const world of [coast, country]) {
      const { box } = cartouchePlace(world, 2), clear = world.labels.filter((label) => !overlaps(box, labelBox(label)));
      expect(clear.length).toBe(world.labels.length);
    }
  });
});

describe("titleLines", () => {
  it("keeps a short title on one line and splits a long one near the middle", () => {
    expect(titleLines("Reverence")).toEqual(["Reverence"]);
    expect(titleLines("  The   Tragedy of Gabriel ")).toEqual(["The Tragedy", "of Gabriel"]);
    expect(titleLines("Supercalifragilisticexpialidocious")).toHaveLength(1);
  });
});

describe("rhumbs", () => {
  it("run from one point in the sea to the frame, sixteen of them, and only where there is sea", () => {
    const origin = rhumbOrigin(coast);
    expect(origin).not.toBeNull();
    expect(shoreAt(coast.relief, origin![0], origin![1])).toBeGreaterThan(OPEN_SEA);
    const lines = rhumbLines(origin!, coast.width, coast.height);
    expect(lines).toHaveLength(16);
    for (const [from, [x, y]] of lines) {
      expect(from).toEqual([Math.round(origin![0] * 10) / 10, Math.round(origin![1] * 10) / 10]);
      expect(x).toBeGreaterThanOrEqual(FRAME_INSET - 0.2);
      expect(x).toBeLessThanOrEqual(coast.width - FRAME_INSET + 0.2);
      expect(y).toBeGreaterThanOrEqual(FRAME_INSET - 0.2);
      expect(y).toBeLessThanOrEqual(coast.height - FRAME_INSET + 0.2);
    }
    expect(rhumbOrigin(country)).toBeNull();
  });
});
