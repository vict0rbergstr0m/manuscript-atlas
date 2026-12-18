import { memo, useMemo } from "react";
import type { Pt, Spot, World } from "../../lib/map-gen";
import { wallRuns } from "../../lib/map-gen/walls";
import { ROAD_STYLE, furrows, palette, polyPath, roadKey, roadLines } from "../../lib/map-style";
import type { RoadClass } from "../../lib/map-gen/traffic";
import { curve, shapes } from "./sheet";

/** What the world map's roads, bridges, fields and walls are drawn with, in ink on the sheet (the houses are glyphs, on the canvas above). */

const ORDER: RoadClass[] = ["path", "track", "road", "king"];

/** The roads, by class: the quiet ones first so that a king's road crosses them. A king's road is two ink lines with paper between. */
export const Roads = memo(function Roads({ roads }: { roads: World["roads"] }) {
  const drawn = useMemo(() => {
    const by = new Map<RoadClass, string[]>();
    for (const { points, junctionIndex, class: cls, fromId, toId } of roads) {
      const d = polyPath(roadLines(points, junctionIndex, cls, roadKey(fromId, toId)));
      by.set(cls, [...by.get(cls) ?? [], d]);
    }
    return ORDER.flatMap((cls) => by.has(cls) ? [[cls, by.get(cls)!.join("")] as const] : []);
  }, [roads]);
  return drawn.map(([cls, d]) => (
    <g key={cls}>
      {ROAD_STYLE[cls].case && <path className="road" data-class={cls} data-part="case" d={d} />}
      <path className="road" data-class={cls} d={d} />
    </g>
  ));
});

/** A bridge where a road crosses a river: a deck of paper in a ink frame with its rails and planks, as long and wide as the class of road asks. */
export const RoadBridges = memo(function RoadBridges({ bridges }: { bridges: Spot[] }) {
  if (!bridges.length) return null;
  const decks = bridges.map((b) => { const s = b.scale ?? 1, l = 7 * s + 2, w = 2.6 * s + 1.8; return shapes.box(b, -l / 2, -w / 2, l, w); }).join("");
  const rails = bridges.map((b) => { const s = b.scale ?? 1, l = 7 * s + 2, w = 2.6 * s + 1.8; return shapes.lines(b, [[-l / 2, -w / 2], [l / 2, -w / 2]], [[-l / 2, w / 2], [l / 2, w / 2]]); }).join("");
  const planks = bridges.map((b) => {
    const s = b.scale ?? 1, l = 7 * s + 2, w = 2.6 * s + 1.8, lines: [number, number][][] = [];
    for (let x = -l / 2 + 1.6; x < l / 2 - 0.8; x += 1.7) lines.push([[x, -w / 2], [x, w / 2]]);
    return shapes.lines(b, ...lines);
  }).join("");
  return (
    <>
      <path className="bridge-deck" d={decks} />
      <path className="bridge-plank" d={planks} />
      <path className="bridge-rail" d={rails} />
    </>
  );
});

/** Farmland: patches in four tones with a hedge's thin line round each and furrows across it. */
export const Fields = memo(function Fields({ fields, spacing = 2.1, className = "fields" }: { fields: { points: readonly Pt[]; tone: number; angle: number }[]; /** How far apart the furrows are; a city sheet is drawn larger than the world, so it asks for more. */ spacing?: number; className?: string }) {
  const drawn = useMemo(() => {
    const tones: string[][] = [[], [], [], []];
    let lines = "", outline = "";
    for (const { points, tone, angle } of fields) {
      tones[tone % 4].push(`M${points.map(([x, y]) => `${x} ${y}`).join("L")}Z`);
      outline += `M${points.map(([x, y]) => `${x} ${y}`).join("L")}Z`;
      for (const [a, b] of furrows(points, angle, spacing)) lines += `M${Math.round(a[0] * 10) / 10} ${Math.round(a[1] * 10) / 10}L${Math.round(b[0] * 10) / 10} ${Math.round(b[1] * 10) / 10}`;
    }
    return { tones: tones.map((list) => list.join("")), lines, outline };
  }, [fields, spacing]);
  if (!fields.length) return null;
  return (
    <g className={className}>
      {drawn.tones.map((d, tone) => d && <path key={tone} className="field-fill" data-tone={tone} d={d} />)}
      <path className="field-furrow" d={drawn.lines} />
      <path className="field-hedge" d={drawn.outline} />
    </g>
  );
});

/** The ground of each settlement: its ring in a paler paper, so the roofs read against the wash, and its wall where it has one, of ink with round towers and a gap at each gate. */
export const Settlements = memo(function Settlements({ world }: { world: World }) {
  const { grounds, runs, towers, palisades } = useMemo(() => {
    const grounds: string[] = [], runs: string[] = [], towers: string[] = [], palisades: string[] = [];
    for (const [id, { ring }] of Object.entries(world.settlements)) if (ring && ring.length > 2 && !world.walls.some((wall) => wall.placeId === id && wall.kind === "wall")) grounds.push(curve.closed(ring));
    for (const { placeId, kind, scale = 1, gates, towers: round } of world.walls) {
      const ring = world.settlements[placeId]?.ring ?? [];
      if (ring.length < 3) continue;
      if (kind === "wall") {
        grounds.push(curve.closed(ring));
        for (const run of wallRuns(ring, gates, 5 * scale)) runs.push(curve.open(run));
        for (const [x, y] of round) towers.push(shapes.disc({ x: 0, y: 0 }, x, y, 1.5 * scale));
      } else palisades.push(curve.closed(ring));
    }
    return { grounds: grounds.join(""), runs: runs.join(""), towers: towers.join(""), palisades: palisades.join("") };
  }, [world]);
  return (
    <>
      <path className="settle-ground" d={grounds} />
      {palisades && <path className="pal" d={palisades} />}
      {runs && <><path className="town-wall-case" d={runs} /><path className="town-wall" d={runs} /></>}
      {towers && <path className="town-tower" d={towers} />}
    </>
  );
});
