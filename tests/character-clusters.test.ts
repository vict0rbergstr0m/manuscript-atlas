import { describe, expect, it } from "vitest";
import { DOT, LIFT, clusterKey, layoutClusters, ringRadius } from "../app/map/character-clusters";

const at = (id: string, x = 10, y = 20, status = "known", name = id) => ({ id, x, y, status, name });
const people = (n: number) => Array.from({ length: n }, (_, i) => at(`c${String(i).padStart(2, "0")}`));
const dist = (a: { offsetX: number; offsetY: number }, b: { offsetX: number; offsetY: number }) => Math.hypot(a.offsetX - b.offsetX, a.offsetY - b.offsetY);

describe("character clusters", () => {
  it("puts a lone character just above the place", () => {
    const { dots, clusters } = layoutClusters([at("a")]);
    expect(dots).toMatchObject([{ offsetX: 0, offsetY: -LIFT, shown: true, folded: false }]);
    expect(clusters[0]).toMatchObject({ badge: 0, collapsed: false, open: false });
    expect(LIFT).toBeGreaterThan(DOT / 2);
  });

  it("stacks two or three as overlapping coins, earlier ones in front", () => {
    const { dots, clusters } = layoutClusters(people(3));
    expect(dots.map((dot) => dot.offsetX)).toEqual([-0.6 * DOT, 0, 0.6 * DOT]);
    expect(dots.every((dot) => dot.offsetY === -LIFT && dot.shown && dot.folded)).toBe(true);
    expect(dots.map((dot) => dot.z)).toEqual([3, 2, 1]);
    expect(dots[1].offsetX - dots[0].offsetX).toBeLessThan(DOT);
    expect(clusters[0]).toMatchObject({ collapsed: true, badge: 0 });
  });

  it("shows three of six and counts the other three", () => {
    const { dots, clusters } = layoutClusters(people(6));
    expect(dots.filter((dot) => dot.shown)).toHaveLength(3);
    expect(dots.filter((dot) => !dot.shown).every((dot) => dot.z === 0)).toBe(true);
    expect(clusters[0].badge).toBe(3);
  });

  it("keeps clusters at different spots apart", () => {
    const { clusters } = layoutClusters([at("a", 1, 1), at("b", 1, 1), at("c", 2, 2)]);
    expect(clusters.map((cluster) => [cluster.id, cluster.items.length])).toEqual([[clusterKey(1, 1), 2], [clusterKey(2, 2), 1]]);
  });

  it("fans an open cluster into a ring from the top without overlaps", () => {
    for (let n = 2; n <= 12; n++) {
      const { dots, clusters } = layoutClusters(people(n), { openId: clusterKey(10, 20) });
      expect(clusters[0]).toMatchObject({ open: true, collapsed: false });
      expect(dots.every((dot) => dot.shown && !dot.folded)).toBe(true);
      expect(dots[0].offsetX).toBeCloseTo(0);
      expect(dots[0].offsetY).toBeCloseTo(-ringRadius(n));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(dist(dots[i], dots[j])).toBeGreaterThanOrEqual(DOT + 4 - 1e-9);
      for (const dot of dots) expect(Math.hypot(dot.offsetX, dot.offsetY)).toBeGreaterThanOrEqual(LIFT - 1e-9);
    }
  });

  it("opens only the chosen cluster", () => {
    const { clusters } = layoutClusters([...people(2), at("x", 50, 50), at("y", 50, 50)], { openId: clusterKey(10, 20) });
    expect(clusters.map((cluster) => cluster.open)).toEqual([true, false]);
  });

  it("opens every cluster of two or more when zoomed in, and leaves a lone one alone", () => {
    const { dots, clusters } = layoutClusters([at("a", 1, 1), at("b", 1, 1), at("c", 2, 2)], { zoomed: true });
    expect(clusters.map((cluster) => cluster.open)).toEqual([true, false]);
    expect(dots.find((dot) => dot.item.id === "c")).toMatchObject({ offsetX: 0, offsetY: -LIFT });
  });

  it("puts known before last known, then names in order", () => {
    const { clusters } = layoutClusters([at("1", 1, 1, "last-known", "Ada"), at("2", 1, 1, "known", "Zed"), at("3", 1, 1, "known", "Bo")]);
    expect(clusters[0].items.map((item) => item.name)).toEqual(["Bo", "Zed", "Ada"]);
  });
});
