import { curveBasis, curveCatmullRom, curveCatmullRomClosed, line } from "d3-shape";
import type { CSSProperties, SVGProps } from "react";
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
};

export function TypeIcon({ type }: { type: PlaceType }) {
  return <svg className="atlas-sheet type-icon" viewBox="-13 -13 26 26" aria-hidden="true"><use href={`#${typeIcons[type]}`} /></svg>;
}

/** Paper with grain; whatever it holds is clipped to the sheet. */
export function Sheet({ width, height, children, ...rest }: { width: number; height: number } & Omit<SVGProps<SVGSVGElement>, "width" | "height">) {
  return (
    <svg className="atlas-sheet" viewBox={`0 0 ${width} ${height}`} {...rest}>
      <rect width={width} height={height} className="paper" />
      <rect width={width} height={height} filter="url(#map-grain)" opacity=".35" />
      <g clipPath="url(#map-clip)">{children}</g>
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

export function Houses({ houses }: { houses: Spot[] }) {
  return houses.map((house, index) => <use key={index} href="#g-house" transform={place({ ...house, scale: house.scale ?? 1 })} />);
}

/** A bridge: two short strokes across the road. */
export function Bridges({ bridges }: { bridges: Spot[] }) {
  const f = (v: number) => Math.round(v * 10) / 10;
  return bridges.map(({ x, y, angle }, index) => {
    const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180), px = -s * 5, py = c * 5;
    const d = `M${f(x - c * 4 + px)},${f(y - s * 4 + py)}L${f(x + c * 4 + px)},${f(y + s * 4 + py)}M${f(x - c * 4 - px)},${f(y - s * 4 - py)}L${f(x + c * 4 - px)},${f(y + s * 4 - py)}`;
    return <path key={index} className="bridge" d={d} />;
  });
}

const labelClass: Record<Label["kind"], string> = {
  sea: "sea", terrain: "terr", city: "city", settlement: "set", inner: "small", district: "dist", gate: "small", realm: "realm", region: "region",
};

/** Kinds whose font size the stylesheet sets; the others use the label's own size. */
const classSized = new Set<Label["kind"]>(["city", "settlement", "inner", "district", "gate"]);

/** Gate labels are about the place a road leads to, so they key apart from that place's own. */
export function Labels({ labels, ranks }: { labels: Label[]; ranks: Record<string, number> }) {
  return labels.map(({ id, text, x, y, kind, size, warn, at, around, alt }, index) => (
    <text key={`${id}:${index}`} className={`lbl ${labelClass[kind]}${warn ? " warn" : ""}`} x={x} y={y}
      style={size && !classSized.has(kind) ? { "--fs": size } as CSSProperties : undefined}
      data-id={kind === "gate" ? `gate:${id}` : id} data-rank={kind === "gate" ? 1 : ranks[id] ?? 0}
      // Where the canvas sets the label from: its first spot, the icon it sits beside, the area it stays out of, other spots.
      data-kind={kind} data-x={x} data-y={y} data-at={at?.join(",")} data-around={around?.join(",")} data-alt={alt?.map((p) => p.join(",")).join(" ")}>{text}</text>
  ));
}
