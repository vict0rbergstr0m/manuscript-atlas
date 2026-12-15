import { curveBasis, curveCatmullRom, curveCatmullRomClosed, line } from "d3-shape";
import { memo, type CSSProperties, type SVGProps } from "react";
import type { Glyph, Label, Marker, Pt, Spot } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";

/** The pieces of a drawn sheet, shared by the world map and, later, city maps. */

const openLine = line().curve(curveCatmullRom.alpha(0.5));
const closedLine = line().curve(curveCatmullRomClosed.alpha(0.5)).digits(9);
const basisLine = line().curve(curveBasis);
/** Path data for a smooth curve through the points. */
export const curve = {
  open: (points: Pt[]) => openLine(points) ?? "",
  closed: (points: Pt[]) => closedLine(points) ?? "",
  basis: (points: Pt[]) => basisLine(points) ?? "",
  road: (points: Pt[], junctionIndex?: number) => junctionIndex === undefined ? basisLine(points) ?? ""
    : (basisLine(points.slice(0, junctionIndex + 1)) ?? "") + (basisLine(points.slice(junctionIndex)) ?? ""),
};

/** The glyph each type is drawn with, in the map and in lists. Types that do not draw show a house. */
export const typeIcons: Record<PlaceType, string> = {
  realm: "g-realm", region: "g-region",
  land: "g-land", sea: "g-sea", lake: "g-lake", forest: "g-tree", mountains: "g-peak", hills: "g-hill", marsh: "g-tuft",
  city: "g-keep", town: "g-town", village: "g-village", port: "g-anchor", castle: "g-castle",
  crossroads: "g-crossroads",
  district: "g-district", inn: "g-inn", temple: "g-temple", market: "g-market", harbour: "g-harbour", park: "g-park", gate: "g-gate", building: "g-house", room: "g-house",
  poi: "g-poi", monument: "g-monument", fountain: "g-fountain", statue: "g-statue",
};

export function TypeIcon({ type }: { type: PlaceType }) {
  return <svg className="atlas-sheet type-icon" viewBox="-13 -13 26 26" aria-hidden="true"><use href={`#${typeIcons[type]}`} /></svg>;
}

/** Paper with grain; whatever it holds is clipped to the sheet. A sheet drawn in several layers (see `GlyphTiles`) has the paper only in its lowest. */
export function Sheet({ width, height, children, paper = true, ...rest }: { width: number; height: number; paper?: boolean } & Omit<SVGProps<SVGSVGElement>, "width" | "height">) {
  return (
    <svg className="atlas-sheet" viewBox={`0 0 ${width} ${height}`} {...rest}>
      {paper && <>
        <rect width={width} height={height} className="paper" />
        <rect width={width} height={height} filter="url(#map-grain)" opacity=".35" />
      </>}
      {paper ? <g clipPath="url(#map-clip)">{children}</g> : children}
    </svg>
  );
}

/** The compass, drawn on its own so it can stay in a corner of the view while the sheet zooms. */
export function Compass() {
  return (
    <svg className="atlas-sheet map-compass" viewBox="-30 -38 60 68" aria-hidden="true">
      <circle r="24" fill="#efe6d2" stroke="#3b2f23" strokeWidth="1" />
      <path d="M0-21L5 0L0 21L-5 0Z" fill="#efe6d2" stroke="#3b2f23" strokeWidth="1" />
      <path d="M0-21L5 0H-5Z" fill="#b3261e" />
      <text className="lbl" y="-28" style={{ fontSize: 14 }}>N</text>
    </svg>
  );
}

/** Path data for shapes drawn at a spot, so that many of one style share one <path> instead of one element each. */
const n2 = (v: number) => Math.round(v * 100) / 100;
type At = { x: number; y: number; angle?: number };
const turn = ({ x, y, angle = 0 }: At, dx: number, dy: number): [number, number] => {
  const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
  return [n2(x + dx * c - dy * s), n2(y + dx * s + dy * c)];
};
export const shapes = {
  /** A circle of radius `r` at (cx, cy), measured from the spot (turned with its angle). */
  disc: (at: At, cx: number, cy: number, r: number) => {
    const [x, y] = turn(at, cx, cy), r2 = n2(r);
    return `M${n2(x - r2)},${y}a${r2},${r2} 0 1,0 ${n2(2 * r2)},0a${r2},${r2} 0 1,0 ${n2(-2 * r2)},0Z`;
  },
  /** A rectangle from (x0, y0), `w` wide and `h` tall, measured from the spot. */
  box: (at: At, x0: number, y0: number, w: number, h: number) =>
    `M${turn(at, x0, y0)}L${turn(at, x0 + w, y0)}L${turn(at, x0 + w, y0 + h)}L${turn(at, x0, y0 + h)}Z`,
  /** Open lines through points measured from the spot. */
  lines: (at: At, ...lines: [number, number][][]) => lines.map((line) => `M${line.map(([dx, dy]) => turn(at, dx, dy)).join("L")}`).join(""),
};

const place = ({ x, y, scale, angle }: { x: number; y: number; scale: number; angle?: number }) =>
  `translate(${x} ${y}) scale(${scale})${angle ? ` rotate(${angle})` : ""}`;

export function Glyphs({ glyphs }: { glyphs: Glyph[] }) {
  return glyphs.map((glyph, index) => <use key={index} href={`#${glyph.icon}`} transform={place(glyph)} />);
}

/** `ranks` says when each place's marker shows (see detail.ts); the canvas fades it by zoom with CSS, so this layer need not redraw. */
export function Markers({ markers, ranks }: { markers: Marker[]; ranks: Record<string, number> }) {
  return markers.map((marker) => <g key={marker.id} transform={place(marker)} data-id={marker.id} data-rank={ranks[marker.id] ?? 0}>
    {marker.icon && <use className="place-icon" href={`#${marker.icon}`} />}
    {marker.box && <rect className="lm-box" x={-marker.box} y={-marker.box} width={marker.box * 2} height={marker.box * 2} />}
  </g>);
}

/** The glyphs of a sheet, stacked in bands of its height, each band an <svg> of its own over the sheet. Firefox hit-tests everything inside an element on each
 * pointer event, thousands of shapes for the trees of a crowded map, but passes by the elements the pointer is not over, so this keeps the cost to a band.
 * The glyphs lie sorted by y, so the bands stack as the glyphs did. Like the sheet, this is only drawn: its bands answer no pointer. */
const BAND = 60;
function tiles(glyphs: Glyph[], width: number, height: number) {
  const bands = new Map<number, Glyph[]>();
  for (const glyph of glyphs) {
    const band = Math.max(0, Math.floor(glyph.y / BAND));
    bands.set(band, [...bands.get(band) ?? [], glyph]);
  }
  // A glyph reaches about 20 units from its place at scale 1.
  const reach = Math.ceil(glyphs.reduce((far, { scale }) => Math.max(far, scale), 1) * 20) + 2;
  return [...bands].sort(([a], [b]) => a - b).map(([band, inside]) => {
    const top = Math.max(0, band * BAND - reach), bottom = Math.min(height, (band + 1) * BAND + reach);
    return (
      <svg key={band} className="atlas-sheet" data-layer="glyphs" aria-hidden="true" viewBox={`0 ${top} ${width} ${bottom - top}`} style={{ top: `${top / height * 100}%`, height: `${(bottom - top) / height * 100}%` }}>
        <Glyphs glyphs={inside} />
      </svg>
    );
  });
}
export const GlyphTiles = memo(function GlyphTiles({ glyphs, width, height }: { glyphs: Glyph[]; width: number; height: number }) {
  return <>{tiles(glyphs, width, height)}</>;
});
/** The houses of a world, the same way: they are glyphs of g-house. */
export const HouseTiles = memo(function HouseTiles({ houses, width, height }: { houses: Spot[]; width: number; height: number }) {
  return <>{tiles(houses.map(({ x, y, angle, scale = 1 }): Glyph => ({ x, y, angle, scale, icon: "g-house" })), width, height)}</>;
});

/** A bridge: two short strokes across the road. */
export function Bridges({ bridges }: { bridges: Spot[] }) {
  if (!bridges.length) return null;
  return <path className="bridge" d={bridges.map((bridge) => shapes.lines(bridge, [[-4, -5], [4, -5]], [[-4, 5], [4, 5]])).join("")} />;
}

const labelClass: Record<Label["kind"], string> = {
  sea: "sea", terrain: "terr", city: "city", settlement: "set", inner: "small", district: "dist", gate: "small", realm: "realm", region: "region",
};

/** Kinds whose font size the stylesheet sets; the others use the label's own size. */
const classSized = new Set<Label["kind"]>(["city", "settlement", "inner", "gate"]);

/** Gate labels are about the place a road leads to, so they key apart from that place's own. */
export function Labels({ labels, ranks }: { labels: Label[]; ranks: Record<string, number> }) {
  return labels.map(({ id, text, x, y, kind, size, warn, at, around, alt, room, mid }, index) => (
    <text key={`${id}:${index}`} className={`lbl ${labelClass[kind]}${warn ? " warn" : ""}`} x={x} y={y}
      style={size && !classSized.has(kind) ? { "--fs": size } as CSSProperties : undefined}
      data-id={kind === "gate" ? `gate:${id}` : id} data-rank={kind === "gate" ? 1 : ranks[id] ?? 0}
      // Where the canvas sets the label from: its first spot, the icon it sits beside, the area it stays out of, other spots.
      data-kind={kind} data-x={x} data-y={y} data-room={room} data-mid={mid ? "" : undefined} data-pick={kind === "gate" ? undefined : ""} data-at={at?.join(",")} data-around={around?.join(",")} data-alt={alt?.map((p) => p.join(",")).join(" ")}>{text}</text>
  ));
}
