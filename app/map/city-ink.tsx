import { memo, useMemo, type SVGProps } from "react";
import type { CityMap, Glyph, Landmark, Pt } from "../../lib/map-gen";
import { roofOf } from "../../lib/map-gen/buildings";
import { CITY_RIPPLES, type CityShore } from "../../lib/map-gen/city-shore";
import { LIGHT, ROOFS, roofPaths, roofSlopes } from "../../lib/map-style";
import { crownIcon, firIcon, shrubIcon } from "../../lib/map-style/trees";
import { landmarkIcon } from "../../lib/map-style/houses";
import { hash2 } from "../../lib/map-gen/noise";
import { curve, shapes } from "./sheet";

/** What a city sheet is drawn with, in ink and wash: roofs seen from above and their shadows, the walls and towers, the water, the landmarks. */

type CityMapSquare = CityMap["squares"][number];
const f = (v: number) => Math.round(v * 10) / 10;
export const polys = (list: Pt[][]) => list.map((pts) => `M${pts.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}Z`).join("");
const lineOf = (points: Pt[], closed?: boolean) => `M${points.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}${closed ? "Z" : ""}`;
/** Draws each of these as one path, if there is anything to draw. */
export const Merged = ({ className, d, ...rest }: { className: string; d: string } & SVGProps<SVGPathElement>) => d ? <path className={className} d={d} {...rest} /> : null;
export const group = <T,>(list: T[], key: (item: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const item of list) groups.set(key(item), [...groups.get(key(item)) ?? [], item]);
  return [...groups];
};

/** The shadow of a building falls away from the light, a little: down and to the right. */
const SHADOW: [number, number] = [-LIGHT[0] * 1.5, -LIGHT[1] * 1.5];
const shadowAt = `translate(${SHADOW[0].toFixed(2)} ${SHADOW[1].toFixed(2)})`;

/** The houses of the blocks: the yards behind them, their shadows, then each kind of roof as a lit and a shaded slope, each one path. */
export const Roofs = memo(function Roofs({ buildings, courtyards }: { buildings: { points: Pt[]; ridge: [Pt, Pt]; tone: number }[]; courtyards: Pt[][] }) {
  const paths = useMemo(() => roofPaths(buildings), [buildings]), yards = useMemo(() => polys(courtyards), [courtyards]);
  return (
    <>
      <Merged className="yard" d={yards} />
      <Merged className="roof-shadow" d={paths.foot} transform={shadowAt} />
      {ROOFS.map((_, k) => <Merged key={`s${k}`} className="roof roof-shade" data-tone={k} d={paths.shade[k]} />)}
      {ROOFS.map((_, k) => <Merged key={`l${k}`} className="roof roof-lit" data-tone={k} d={paths.lit[k]} />)}
    </>
  );
});

/** The coast, ripples and glaze of a city's water, over the water's flat colour; `rivers` draws its ribbons. */
export const CityWater = memo(function CityWater({ shore }: { shore: CityShore }) {
  const glaze = useMemo(() => polys(shore.glaze), [shore]);
  const ripples = useMemo(() => CITY_RIPPLES.map((level) => shore.ripples.filter((r) => r.level === level).map(({ points, closed }) => (closed ? curve.closed : curve.open)(points)).join("")), [shore]);
  const coast = useMemo(() => ({
    line: shore.coast.map(({ points, closed }) => lineOf(points, closed)).join(""),
    shade: shore.coast.map(({ shade }) => polys(shade)).join(""),
    rim: shore.coast.map(({ rim, closed }) => lineOf(rim, closed)).join(""),
  }), [shore]);
  return (
    <>
      <Merged className="glaze" d={glaze} />
      {ripples.map((d, level) => <Merged key={level} className={`rip rip-${level}`} d={d} />)}
      <Merged className="coast-rim" d={coast.rim} />
      <Merged className="coast-shade" d={coast.shade} />
      <Merged className="coast" d={coast.line} />
    </>
  );
});

/** A river as a filled ribbon with a fine ink bank each side. */
export const CityRivers = memo(function CityRivers({ shore }: { shore: CityShore }) {
  const river = useMemo(() => polys(shore.rivers.map(({ fill }) => fill)), [shore]);
  const banks = useMemo(() => shore.rivers.map(({ banks: [a, b] }) => lineOf(a) + lineOf(b)).join(""), [shore]);
  return <><Merged className="rv-fill" d={river} /><Merged className="rv-bank" d={banks} /></>;
});

/** A wall as a band of stone: its cast shadow, an ink edge, the shaded stone, the lit stone a little to the north-west of it so that the shade is left on the south-east side, then the line of the parapet. */
export function WallBand({ d, width, light = false }: { d: string; width: number; light?: boolean }) {
  const lean = Math.max(0.5, width * 0.09);
  return (
    <g className={light ? "wall-band light" : "wall-band"}>
      <path className="wb-shadow" d={d} strokeWidth={width + 0.8} transform={`translate(${(width * 0.17).toFixed(2)} ${(width * 0.2).toFixed(2)})`} />
      <path className="wb-edge" d={d} strokeWidth={width} />
      <path className="wb-shade" d={d} strokeWidth={width * 0.78} />
      <path className="wb-lit" d={d} strokeWidth={width * 0.5} transform={`translate(${-lean.toFixed(2)} ${-lean.toFixed(2)})`} />
      <path className="wb-top" d={d} strokeWidth={Math.max(0.7, width * 0.18)} strokeDasharray={`${(width * 0.26).toFixed(2)} ${(width * 0.17).toFixed(2)}`} />
    </g>
  );
}

/** Round towers seen from above: the shaded stone with its ink outline, the lit half toward the light, a roof on top. Each layer is one path. */
export const Towers = memo(function Towers({ towers }: { towers: { x: number; y: number; r: number }[] }) {
  const layers = useMemo(() => {
    const disc = (x: number, y: number, r: number) => shapes.disc({ x: 0, y: 0 }, x, y, r);
    return {
      shadow: towers.map(({ x, y, r }) => disc(x + r * 0.22, y + r * 0.26, r)).join(""),
      base: towers.map(({ x, y, r }) => disc(x, y, r)).join(""),
      lit: towers.map(({ x, y, r }) => disc(x + LIGHT[0] * r * 0.16, y + LIGHT[1] * r * 0.16, r * 0.8)).join(""),
      roof: towers.map(({ x, y, r }) => disc(x + LIGHT[0] * r * 0.08, y + LIGHT[1] * r * 0.08, r * 0.5)).join(""),
    };
  }, [towers]);
  if (!towers.length) return null;
  return <><path className="tw-shadow" d={layers.shadow} /><path className="tw-base" d={layers.base} /><path className="tw-lit" d={layers.lit} /><path className="tw-roof" d={layers.roof} /></>;
});

const pyramid = (points: Pt[]): [Pt[][], Pt[][]] => {
  const c: Pt = [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length], lit: Pt[][] = [], shade: Pt[][] = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length], mx = (p[0] + q[0]) / 2 - c[0], my = (p[1] + q[1]) / 2 - c[1];
    (mx * LIGHT[0] + my * LIGHT[1] > 0 ? lit : shade).push([p, q, c]);
  });
  return [lit, shade];
};

const inwards = (poly: Pt[], k: number): Pt[] => {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  return poly.map(([x, y]): Pt => [cx + (x - cx) * k, cy + (y - cy) * k]);
};
/** The roofs of a landmark's hall: a plain quad is one pitched roof, the temple's cross is a nave and a transept. */
const hallRoofs = (points: Pt[]): Pt[][] => points.length === 12
  ? [[points[0], points[5], points[6], points[11]], [points[2], points[3], points[8], points[9]]]
  : [points];

/** Stalls as two-tone awnings, red and cream by turns: the lit and shaded slope of each, and their footprints. */
const stallLayers = (quads: Pt[][]) => {
  const lit: Pt[][][] = [[], []], shade: Pt[][][] = [[], []];
  quads.forEach((points, i) => { const [a, b] = roofSlopes(roofOf(points, 0)); lit[i % 2].push(a); shade[i % 2].push(b); });
  return { lit, shade };
};

/** What stands in the squares: the stalls of a market under striped awnings, its hall on pillars, and the cross or well at the middle of a square. Each kind is one path. */
export const SquareFurniture = memo(function SquareFurniture({ squares }: { squares: CityMapSquare[] }) {
  const parts = useMemo(() => {
    const stalls: Pt[][] = [], halls: Pt[][] = [], pillars: Pt[] = [], wells: { x: number; y: number; r: number }[] = [], crosses: Pt[][] = [];
    for (const q of squares) {
      stalls.push(...(q.stalls ?? []));
      if (q.hall) halls.push(q.hall);
      pillars.push(...(q.pillars ?? []));
      if (q.centre?.kind === "well") wells.push(q.centre);
      if (q.centre?.kind === "cross") crosses.push([[q.centre.x - q.centre.r, q.centre.y], [q.centre.x + q.centre.r, q.centre.y]], [[q.centre.x, q.centre.y - q.centre.r], [q.centre.x, q.centre.y + q.centre.r * 1.25]]);
    }
    const layers = stallLayers(stalls), roofs = halls.map((quad) => roofSlopes(roofOf(quad, 0)));
    return { layers, stalls, halls, roofs, pillars, wells, crosses };
  }, [squares]);
  const { layers, stalls, halls, roofs, pillars, wells, crosses } = parts;
  return (
    <>
      <Merged className="sq-pillar" d={pillars.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x, y, 0.7)).join("")} />
      <Merged className="lm-kerb" d={wells.map(({ x, y, r }) => shapes.disc({ x: 0, y: 0 }, x, y, r + 1.4)).join("")} />
      <Merged className="lm-well" d={wells.map(({ x, y, r }) => shapes.disc({ x: 0, y: 0 }, x, y, r)).join("")} />
      <Merged className="lm-cross" d={crosses.map((points) => lineOf(points)).join("")} />
      <Merged className="roof-shadow" d={polys([...stalls, ...halls])} transform={shadowAt} />
      <Merged className="roof roof-shade lm-stall" data-stall="shade" d={polys(layers.shade[0])} />
      <Merged className="roof roof-lit lm-stall" data-stall="lit" d={polys(layers.lit[0])} />
      <Merged className="roof roof-shade lm-stall" data-stall="shade-alt" d={polys(layers.shade[1])} />
      <Merged className="roof roof-lit lm-stall" data-stall="lit-alt" d={polys(layers.lit[1])} />
      <Merged className="roof roof-shade lm-roof" data-tone={0} d={polys(roofs.map(([, b]) => b))} />
      <Merged className="roof roof-lit lm-roof" data-tone={0} d={polys(roofs.map(([a]) => a))} />
    </>
  );
});

/** Which roofs a kind of landmark has: an index of `ROOFS`. */
const ROOF_OF: Partial<Record<Landmark["kind"], number>> = { castle: 1, temple: 1, harbour: 3, market: 0 };

/**
 * A landmark from the ground up: cleared ground, lines, walls, then its buildings as roofs with their shadows, towers, and the trees (which the
 * glyph canvas draws, see `landmarkGlyphs`). Parts of a kind share one path.
 */
export const LandmarkShape = memo(function LandmarkShape({ landmark: l }: { landmark: Landmark }) {
  const parts = useMemo(() => {
    const tone = ROOF_OF[l.kind] ?? 0, lit: Pt[][] = [], shade: Pt[][] = [], foot: Pt[][] = [], stalls: Pt[][] = [];
    const steeple: { lit: Pt[][]; shade: Pt[][] } = { lit: [], shade: [] };
    const stone: Pt[][] = [], top: Pt[][] = [], gatehouse: Pt[][] = [], passage: Pt[][] = [], piers: Pt[][] = [];
    for (const { kind, points } of l.buildings) {
      if (kind === "hall") for (const quad of hallRoofs(points)) { const [a, b] = roofSlopes(roofOf(quad, tone)); lit.push(a); shade.push(b); foot.push(quad); }
      else if (kind === "stall") { stalls.push(points); foot.push(points); }
      else if (kind === "keep") {
        foot.push(points);
        if (l.kind === "temple") { const [a, b] = pyramid(points); steeple.lit.push(...a); steeple.shade.push(...b); }
        else { stone.push(points); top.push(inwards(points, 0.7)); }
      } else if (kind === "gatehouse") { gatehouse.push(points); foot.push(points); }
      else if (kind === "passage") passage.push(points);
      else if (kind === "pier") { piers.push(points); foot.push(points); }
    }
    return { lit, shade, stall: stallLayers(stalls), foot, steeple, stone, top, gatehouse, passage, piers };
  }, [l]);
  const wallPath = polys(l.walls);
  return (
    <g className={`lm lm-${l.kind}`} data-landmark={l.id}>
      <Merged className="lm-ground" d={polys(l.ground)} />
      <Merged className="lm-lawn" d={polys(l.lawn ?? [])} />
      {group(l.lines, ({ kind }) => kind).map(([kind, lines]) => <Merged key={kind} className={`lm-${kind}`} d={lines.map(({ points, closed }) => lineOf(points, closed)).join("")} />)}
      <Merged className="lm-grave" d={(l.graves ?? []).map(([x, y]) => `M${f(x - 0.7)},${f(y - 1)}h1.4v2h-1.4z`).join("")} />
      <Merged className="lm-crate" d={(l.crates ?? []).map(([x, y], i) => (i % 2 ? shapes.disc({ x: 0, y: 0 }, x, y, 1.1) : `M${f(x - 1)},${f(y - 1)}h2v2h-2z`)).join("")} />
      {wallPath && <WallBand d={wallPath} width={5} />}
      <Merged className="lm-pier" d={polys(parts.piers)} />
      <Merged className="roof-shadow" d={polys(parts.foot)} transform={shadowAt} />
      <Merged className="lm-stone" d={polys(parts.stone)} />
      <Merged className="lm-stone-top" d={polys(parts.top)} />
      <Merged className="lm-gatehouse" d={polys(parts.gatehouse)} />
      <Merged className="lm-passage" d={polys(parts.passage)} />
      <Merged className="roof roof-shade lm-roof" data-tone={ROOF_OF[l.kind] ?? 0} d={polys(parts.shade)} />
      <Merged className="roof roof-lit lm-roof" data-tone={ROOF_OF[l.kind] ?? 0} d={polys(parts.lit)} />
      <Merged className="roof roof-shade lm-stall" data-stall="shade" d={polys(parts.stall.shade[0])} />
      <Merged className="roof roof-lit lm-stall" data-stall="lit" d={polys(parts.stall.lit[0])} />
      <Merged className="roof roof-shade lm-stall" data-stall="shade-alt" d={polys(parts.stall.shade[1])} />
      <Merged className="roof roof-lit lm-stall" data-stall="lit-alt" d={polys(parts.stall.lit[1])} />
      <Merged className="roof roof-shade lm-spire" data-tone={1} d={polys(parts.steeple.shade)} />
      <Merged className="roof roof-lit lm-spire" data-tone={1} d={polys(parts.steeple.lit)} />
      {group(l.dots, ({ kind }) => kind).map(([kind, dots]) => <Merged key={kind} className={`lm-${kind}`} d={dots.map(({ x, y, r }) => shapes.disc({ x: 0, y: 0 }, x, y, r)).join("")} />)}
      <Towers towers={l.towers} />
    </g>
  );
});

/** The crowns the city sheet's trees are drawn with (the world's tree sprites), by what each was in the plan. */
const treeFor = (g: Glyph) => {
  const h = hash2(Math.round(g.x * 4), Math.round(g.y * 4), 23);
  switch (g.icon) {
    case "g-tree-c1": case "g-tree": return { ...g, icon: firIcon(Math.floor(h * 10)), scale: g.scale * 0.6 };
    case "g-tree-s": return { ...g, icon: shrubIcon(Math.floor(h * 6)), scale: g.scale * 0.6 };
    default: return { ...g, icon: crownIcon(Math.floor(h * 16)), scale: g.scale * 0.6 };
  }
};

/** What a landmark puts on the glyph canvas: a park's trees, the boats of a harbour's piers. */
export function landmarkGlyphs(landmarks: Landmark[]): Glyph[] {
  const out: Glyph[] = [];
  for (const l of landmarks) {
    for (const tree of l.trees) out.push(treeFor(tree));
    if (l.kind !== "harbour") continue;
    l.buildings.forEach(({ kind, points }, i) => {
      if (kind !== "pier" || points.length < 4) return;
      const [p0, p1, , p3] = points, len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), w = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
      const d: Pt = [(p1[0] - p0[0]) / len, (p1[1] - p0[1]) / len], nrm: Pt = [(p3[0] - p0[0]) / w, (p3[1] - p0[1]) / w];
      for (const side of [-1, 1]) {
        const h = hash2(i, side + 3, 71);
        if (h < 0.35) continue;
        const along = len * (0.35 + 0.45 * h), off = w / 2 + side * (w / 2 + 4.5);
        out.push({ x: f(p0[0] + d[0] * along + nrm[0] * off), y: f(p0[1] + d[1] * along + nrm[1] * off), icon: landmarkIcon("boat", Math.floor(h * 7) % 2), scale: 1 });
      }
    });
  }
  return out;
}
