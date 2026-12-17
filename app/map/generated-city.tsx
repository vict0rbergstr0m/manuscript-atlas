import { memo, useMemo, type ReactNode, type SVGProps } from "react";
import type { CityMap, Landmark } from "../../lib/map-gen";
import { tintColors } from "../../lib/schema/tints";
import { GlyphCanvas, type View } from "./glyph-canvas";
import { curve, Glyphs, Labels, Markers, shapes, Sheet } from "./sheet";

const f = (v: number) => Math.round(v * 10) / 10;
const polys = (list: [number, number][][]) => list.map((pts) => `M${pts.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}Z`).join("");

type Spot = { x: number; y: number; angle: number };
/** What the gates of a wall are drawn with, each kind in one path: the passage, then the towers beside it. */
const gateBox = (gates: Spot[], x: number, y: number, w: number, h: number) => gates.map((gate) => shapes.box(gate, x, y, w, h)).join("");
const gateTowers = (gates: Spot[], offset: number, r: number) => gates.map((gate) => shapes.disc(gate, 0, -offset, r) + shapes.disc(gate, 0, offset, r)).join("");
const discs = (list: { x: number; y: number; r: number }[]) => list.map(({ x, y, r }) => shapes.disc({ x: 0, y: 0 }, x, y, r)).join("");
const group = <T,>(list: T[], key: (item: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const item of list) groups.set(key(item), [...groups.get(key(item)) ?? [], item]);
  return [...groups];
};
/** Draws each of these as one path, if there is anything to draw. */
const Merged = ({ className, d, ...rest }: { className: string; d: string } & SVGProps<SVGPathElement>) => d ? <path className={className} d={d} {...rest} /> : null;

/** A landmark from the ground up: cleared ground, lines, walls, buildings, towers, then trees. Roofs and cobbles are hatched patterns.
 * Parts of a kind share one path: a market is a handful of elements, not a hundred. */
const LandmarkShape = memo(function LandmarkShape({ landmark: l }: { landmark: Landmark }) {
  const line = (points: [number, number][], closed?: boolean) => `M${points.map(([x, y]) => `${f(x)},${f(y)}`).join("L")}${closed ? "Z" : ""}`;
  return (
    <g className={`lm lm-${l.kind}`} data-landmark={l.id}>
      <Merged className="lm-ground" d={polys(l.ground)} />
      {group(l.lines, ({ kind }) => kind).map(([kind, lines]) => <Merged key={kind} className={`lm-${kind}`} d={lines.map(({ points, closed }) => line(points, closed)).join("")} />)}
      {group(l.dots, ({ kind }) => kind).map(([kind, dots]) => <Merged key={kind} className={`lm-${kind}`} d={discs(dots)} />)}
      <Merged className="cwall" strokeWidth="5" d={polys(l.walls)} />
      <Merged className="cwall2" strokeWidth="2" d={polys(l.walls)} />
      {group(l.buildings, ({ kind }) => kind).map(([kind, buildings]) => <Merged key={kind} className={`lm-b lm-${kind}`} d={polys(buildings.map(({ points }) => points))} />)}
      <Merged className="tower" d={discs(l.towers)} />
      <Glyphs glyphs={l.trees} />
    </g>
  );
});

/** The ground, water, streets and bridges: under the glyphs. */
const CityBase = memo(function CityBase({ city, borders }: { city: CityMap; borders: boolean }) {
  const coast = city.coast.map(({ points, closed }) => (closed ? curve.closed : curve.open)(points)).join("");
  const rivers = city.rivers.map(({ points, width }, index) => <path key={index} className="river" strokeWidth={width} d={curve.basis(points)} />);
  const streets = city.gates.filter(({ street }) => street);
  const decks = city.bridges.filter(({ scale }) => scale !== undefined) as (Spot & { scale: number })[];
  return (
    <>
      {[0.06, 0.07].map((opacity, index) => <path key={index} className="ht" opacity={opacity} d={city.areas.hill[index]} />)}
      {group(city.fields, ({ pattern }) => `${pattern}`).map(([pattern, fields]) => <path key={pattern} className="fld" fill={`url(#fld${pattern})`} d={polys(fields.map(({ points }) => points))} />)}
      <path className="water" d={city.areas.water} />
      {city.areas.lake && <path className="water lake" d={city.areas.lake} />}
      <path className="sh1" d={coast} />
      <path className="sh2" d={coast} />
      {!city.water && rivers}
      <path className="coast" d={coast} />
      {city.roads.map(({ points, junctionIndex }, index) => (
        <g key={index}><path className="croadE" d={curve.road(points, junctionIndex)} /><path className="croad" d={curve.road(points, junctionIndex)} /></g>
      ))}
      <Merged className="pier" d={city.piers.map(({ x, y, angle, scale }) => shapes.box({ x, y, angle }, 0, -3, 30 * (scale ?? 1), 6)).join("")} />
      <path className="ground" fillRule="evenodd" d={[city.wall, ...city.holes].map((loop) => curve.closed(loop)).join("")} />
      {/* water the author chose runs over the ground, through the walls */}
      {city.water && rivers}
      <Merged className="wquay" d={city.water?.quays.map((points) => curve.open(points)).join("") ?? ""} />
      {borders && city.districts.map(({ id, rings, tint }, index) => (
        <g key={id} className="dtint">
          <clipPath id={`dtc${index}`}><path clipRule="evenodd" d={polys(rings)} /></clipPath>
          <path className="dfill" fill={tintColors[tint].fill} fillRule="evenodd" d={polys(rings)} />
          <g clipPath={`url(#dtc${index})`} fill="none" stroke={tintColors[tint].fill}>
            <path strokeWidth="26" opacity=".05" d={polys(rings)} />
            <path strokeWidth="12" opacity=".07" d={polys(rings)} />
          </g>
        </g>
      ))}
      <path className="garden" d={polys(city.gardens)} />
      <path className="blk" d={polys(city.blocks)} />
      <path className="lot" d={city.lots.map(([a, b]) => `M${f(a[0])},${f(a[1])}L${f(b[0])},${f(b[1])}`).join("")} />
      {borders && city.districts.map(({ id, inner, tint, walled }) => <path key={id} className="dline" data-walled={walled} stroke={tintColors[tint].line} d={polys(inner)} />)}
      {city.plan?.rings?.map((points, index) => (
        <g key={`ring${index}`}><path className="cringE" d={curve.basis(points)} /><path className="cring" d={curve.basis(points)} /></g>
      ))}
      {streets.map(({ street }, index) => (
        <g key={index}><path className="croadE" strokeWidth="11" d={curve.basis(street!)} /><path className="croad" strokeWidth="8" d={curve.basis(street!)} /></g>
      ))}
      <Merged className="pier" d={city.bridges.filter(({ scale }) => scale === undefined).map((bridge) => shapes.box(bridge, -12, -7, 24, 14)).join("")} />
      {/* an inked deck with a parapet along each side and a post at every corner */}
      <Merged className="bdeck" d={decks.map((bridge) => shapes.box(bridge, -12 * bridge.scale, -6, 24 * bridge.scale, 12)).join("")} />
      <Merged className="bpara" d={decks.map((bridge) => shapes.lines(bridge, [[-12 * bridge.scale, -6], [12 * bridge.scale, -6]], [[-12 * bridge.scale, 6], [12 * bridge.scale, 6]])).join("")} />
      <Merged className="bpost" d={decks.map((bridge) => shapes.lines(bridge, [[-12 * bridge.scale, -8], [-12 * bridge.scale, 8]], [[12 * bridge.scale, -8], [12 * bridge.scale, 8]])).join("")} />
    </>
  );
});

/** The walls, gates, landmarks, markers and labels: over the glyphs. */
const CityTop = memo(function CityTop({ city }: { city: CityMap }) {
  const wall = curve.closed(city.wall);
  const gates = city.gates.filter(({ landmark }) => !landmark);
  return (
    <>
      {city.walled && city.plan?.wall === "palisade" && <>
        <path className="cpal" d={wall} />
        <path className="cpost" d={wall} />
        <Merged className="gate" d={gateBox(gates, -4, -8, 8, 16)} />
        <Merged className="cpostcap" d={gates.map((gate) => shapes.disc(gate, 0, -9, 2.6) + shapes.disc(gate, 0, 9, 2.6)).join("")} />
      </>}
      {city.walled && city.plan?.wall !== "palisade" && <>
        {city.plan?.outer && <>
          <path className="owall" d={curve.closed(city.plan.outer.points)} />
          <path className="owall2" d={curve.closed(city.plan.outer.points)} />
          <Merged className="tower" d={city.plan.outer.towers.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x, y, 4.5)).join("")} />
          <Merged className="gate" d={gateBox(city.plan.outer.gates, -4, -7, 8, 14)} />
          <Merged className="tower" d={gateTowers(city.plan.outer.gates, 8.5, 3.4)} />
        </>}
        <path className="cwall" d={wall} />
        <path className="cwall2" d={wall} />
        <Merged className="tower" d={city.towers.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x, y, 7)).join("")} />
        <Merged className="gate" d={gateBox(gates, -7, -11, 14, 22)} />
        <Merged className="tower" d={gateTowers(gates, 13, 6)} />
      </>}
      {city.landmarks.map((landmark) => <LandmarkShape key={landmark.id} landmark={landmark} />)}
      {city.innerWalls.map(({ points, closed, gates, towers }, line) => {
        const d = (closed ? curve.closed : curve.open)(points);
        return (
        <g key={line}>
          <path className="iwall" d={d} />
          <path className="iwall2" d={d} />
          <Merged className="tower" d={towers.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x, y, 4.5)).join("")} />
          <Merged className="gate" d={gateBox(gates, -4, -7, 8, 14)} />
          <Merged className="tower" d={gateTowers(gates, 8.5, 3.5)} />
        </g>
        );
      })}
      <Markers markers={city.markers} ranks={city.ranks} />
      <Labels labels={city.labels} ranks={city.ranks} />
    </>
  );
});

/** A city as an inked sheet. `children` draw on top, for rings and handles. */
export function GeneratedCity({ city, borders = true, painted = true, view, pixelScale, children, ...rest }: {
  city: CityMap; children?: ReactNode;
  /** The part of the sheet to draw the glyphs over (its units), and the screen px per unit; see `GlyphCanvas`. */
  view?: View; pixelScale?: number;
  /** Draw the districts' tints and borders. */
  borders?: boolean;
  /** The stained paper; off, the sheet is plain (the lab's before and after). */
  painted?: boolean;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "children">) {
  const layers = useMemo(() => [city.glyphs], [city]);
  return (
    <>
      <Sheet width={city.width} height={city.height} plain={!painted} {...rest}><CityBase city={city} borders={borders} /></Sheet>
      <GlyphCanvas layers={layers} width={city.width} height={city.height} view={view} pixelScale={pixelScale} />
      <Sheet width={city.width} height={city.height} paper={false} aria-hidden="true">
        <CityTop city={city} />
        {children}
      </Sheet>
    </>
  );
}
