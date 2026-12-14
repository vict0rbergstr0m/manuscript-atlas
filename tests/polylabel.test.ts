import { describe, expect, it } from "vitest";
import type { Pt } from "../lib/map-gen/geometry";
import { townInput } from "./city-plan-fixtures";
import { districtSize } from "../lib/map-gen/labels";
import { buildCity, buildWorld } from "../lib/map-gen";
import { poleDistance, polylabel, poles } from "../lib/map-gen/polylabel";
import { chain } from "../lib/map-gen/geometry";
import { cellsWhere, component, edgeSegs, makeMesh } from "../lib/map-gen/mesh";

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

describe("polylabel", () => {
  it("finds the centre of a square, and its distance to the edge", () => {
    const p = polylabel([rect(0, 0, 100, 100)]);
    expect(p.x).toBeCloseTo(50, 0);
    expect(p.y).toBeCloseTo(50, 0);
    expect(p.room).toBeCloseTo(50, 0);
  });

  it("puts the point of a C shape in its thick part, not in the hollow", () => {
    // a spine 40 wide along the left, with two thin arms 10 thick
    const c: Pt[] = [[0, 0], [100, 0], [100, 10], [40, 10], [40, 90], [100, 90], [100, 100], [0, 100]];
    const p = polylabel([c]);
    expect(poleDistance([c], p.x, p.y)).toBeCloseTo(p.room, 5);
    expect(p.x).toBeCloseTo(20, 0);
    // anywhere along the spine is as good
    expect(p.y).toBeGreaterThan(20);
    expect(p.y).toBeLessThan(80);
    expect(p.room).toBeCloseTo(20, 0);
  });

  it("finds the thick arm of an L shape", () => {
    const l: Pt[] = [[0, 0], [60, 0], [60, 20], [20, 20], [20, 100], [0, 100]];
    const p = polylabel([l]);
    // the widest ground is the corner, where a circle reaches 20 / (1 + 1/sqrt 2) = 11.7 from the edges
    expect(p.room).toBeGreaterThan(10.7);
    expect(p.room).toBeLessThan(11.8);
    expect(p.x).toBeLessThan(25);
    expect(p.y).toBeLessThan(25);
  });

  it("treats a ring inside another as a hole, and picks the largest of separate pieces", () => {
    const hollow = polylabel([rect(0, 0, 100, 100), rect(30, 30, 70, 70)]);
    // in a corner of the ring: 30 / (1 + sqrt 2) * sqrt 2 = 17.6 from the walls and the hole's corner
    expect(hollow.room).toBeGreaterThan(16.5);
    expect(hollow.room).toBeLessThan(17.7);
    expect(hollow.x < 30 && hollow.y < 30 || hollow.x > 70 && hollow.y < 30 || hollow.x < 30 && hollow.y > 70 || hollow.x > 70 && hollow.y > 70).toBe(true);
    expect(poleDistance([rect(0, 0, 100, 100), rect(30, 30, 70, 70)], 50, 50)).toBeLessThan(0);
    const two = polylabel([rect(0, 0, 20, 20), rect(100, 0, 160, 60)]);
    expect(two.x).toBeCloseTo(130, 0);
    expect(two.room).toBeCloseTo(30, 0);
  });

  it("gives more places along a long shape, each with room, apart from each other", () => {
    const strip = rect(0, 0, 300, 40), found = poles([strip], 4);
    expect(found[0].room).toBeCloseTo(20, 0);
    expect(found.length).toBeGreaterThan(1);
    for (const [i, p] of found.entries()) {
      expect(p.room).toBeGreaterThanOrEqual(10);
      for (const q of found.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(20);
    }
  });

  it("returns nothing to work with for an empty shape", () => {
    expect(polylabel([]).room).toBe(0);
  });
});

describe("a district's font", () => {
  it("fits the ground and stays between 9 and 15 px", () => {
    expect(districtSize("Gang quarter", 3)).toBe(9);
    expect(districtSize("Gang quarter", 500)).toBe(15);
    expect(districtSize("Gang quarter")).toBe(9);
    // text spans about 3.2 times the room
    expect(districtSize("Gang quarter", 30) * 12 * 0.59).toBeCloseTo(96, -1);
    expect(districtSize("Market foodline streets and infirmary", 20)).toBe(9);
  });
});

describe("district names on a map", () => {
  it("sit on their ground at a fitted size in a city", () => {
    const city = buildCity(townInput(3), "city")!, names = city.labels.filter(({ kind }) => kind === "district");
    expect(names.map(({ id }) => id).sort()).toEqual(["new", "old"]);
    for (const label of names) {
      expect(label.size).toBeGreaterThanOrEqual(9);
      expect(label.size).toBeLessThanOrEqual(15);
      expect(label.room).toBeGreaterThan(0);
    }
  });

  it("stay at their marker, smallest, when they belong to no city", () => {
    const input = townInput(3);
    input.places.push({ id: "lost", name: "Lost Quarter", type: "district", x: 20, y: 70 } as never);
    const label = buildWorld(input).labels.find(({ id }) => id === "lost");
    expect(label).toMatchObject({ kind: "district", size: 9, warn: true });
  });
});

describe("a district's main area", () => {
  it("is the ground joined to its seed: a far run or a corridor to it does not take the name", () => {
    const mesh = makeMesh(5, 40, 28), at = (cx: number, cy: number, r: number) => (i: number) => Math.hypot(mesh.pts[i][0] - cx, mesh.pts[i][1] - cy) < r;
    const home = at(250, 300, 70), far = at(750, 300, 130);
    // the district holds a small home, a corridor (a thin strip) to a bigger far run, and a separate run at the top
    const strip = (i: number) => Math.abs(mesh.pts[i][1] - 300) < 24 && mesh.pts[i][0] > 250 && mesh.pts[i][0] < 750;
    const top = at(250, 60, 80);
    const own = (i: number) => home(i) || far(i) || strip(i) || top(i);
    const seed = mesh.del.find(250, 300);
    const joined = component(mesh, seed, own), main = component(mesh, seed, (i) => own(i) && !strip(i) && !far(i));
    expect(joined.has(mesh.del.find(750, 300))).toBe(true);
    expect(joined.has(mesh.del.find(250, 60))).toBe(false);
    expect(main.has(mesh.del.find(750, 300))).toBe(false);
    expect(main.has(seed)).toBe(true);
    // the pole of all of the district's ground is in the far run; of the main area, at home
    const rings = (run: Set<number>) => chain(edgeSegs(mesh, (p, q) => run.has(p) !== run.has(q)).map(({ seg }) => seg)).map((line) => line.pts);
    const everything = new Set(cellsWhere(mesh.n, own));
    expect(polylabel(rings(everything)).x).toBeGreaterThan(600);
    const pole = polylabel(rings(main));
    expect(Math.hypot(pole.x - 250, pole.y - 300)).toBeLessThan(70);
    expect(main.has(mesh.del.find(pole.x, pole.y))).toBe(true);
    for (const spot of poles(rings(main), 4)) expect(main.has(mesh.del.find(spot.x, spot.y))).toBe(true);
  });
});

describe("a landmark's name on a city map", () => {
  it("is centred on its footprint, with spots inside it, and the marker has no icon", () => {
    const input = townInput(3);
    input.places.push({ id: "tem", name: "Temple of Dawn", type: "temple", parentId: "city" } as never, { id: "mkt", name: "Grain Market", type: "market", parentId: "city" } as never);
    const city = buildCity(input, "city")!, kinds = ["tem", "mkt"];
    for (const id of kinds) {
      const marker = city.markers.find((m) => m.id === id)!, label = city.labels.find((l) => l.id === id)!;
      expect(marker.icon).toBe("");
      expect(label.at).toBeUndefined();
      expect(label.room).toBe(marker.box);
      expect(label.mid).toBe(true);
      expect(label.x).toBeCloseTo(marker.x, 0);
      expect(label.y).toBeCloseTo(marker.y, 0);
      expect(label.alt!.length).toBeGreaterThan(0);
      for (const [x, y] of label.alt!) expect(Math.hypot(x - marker.x, y - marker.y)).toBeLessThanOrEqual(0.3 * marker.box! + 0.2);
    }
  });
});
