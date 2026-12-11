import { curveBasis, curveCatmullRom, curveCatmullRomClosed, line } from "d3-shape";
import type { SVGProps } from "react";
import type { Glyph, Label, Marker, Pt, Spot } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";

/** The pieces of a drawn sheet, shared by the world map and, later, city maps. */

const openLine = line().curve(curveCatmullRom.alpha(0.5));
const closedLine = line().curve(curveCatmullRomClosed.alpha(0.5));
const basisLine = line().curve(curveBasis);
/** Path data for a smooth curve through the points. */
export const curve = {
  open: (points: Pt[]) => openLine(points) ?? "",
  closed: (points: Pt[]) => closedLine(points) ?? "",
  basis: (points: Pt[]) => basisLine(points) ?? "",
};

/** The glyph each type is drawn with, in the map and in lists. Types that do not draw show a house. */
export const typeIcons: Record<PlaceType, string> = {
  realm: "g-realm", region: "g-region",
  sea: "g-sea", lake: "g-lake", forest: "g-tree", mountains: "g-peak", hills: "g-hill", marsh: "g-tuft",
  city: "g-keep", town: "g-town", village: "g-village", port: "g-anchor", castle: "g-castle",
  district: "g-district", inn: "g-inn", temple: "g-temple", building: "g-house", room: "g-house",
};

export function TypeIcon({ type }: { type: PlaceType }) {
  return <svg className="atlas-sheet type-icon" viewBox="-13 -13 26 26" aria-hidden="true"><use href={`#${typeIcons[type]}`} /></svg>;
}

/** Paper with grain; whatever it holds is clipped to the sheet. `bar` is a scale-bar length in km and in sheet pixels. */
export function Sheet({ width, height, bar, children, ...rest }: {
  width: number; height: number; bar?: { km: number; px: number };
} & Omit<SVGProps<SVGSVGElement>, "width" | "height">) {
  return (
    <svg className="atlas-sheet" viewBox={`0 0 ${width} ${height}`} {...rest}>
      <rect width={width} height={height} className="paper" />
      <rect width={width} height={height} filter="url(#map-grain)" opacity=".35" />
      <g clipPath="url(#map-clip)">{children}</g>
      <Compass x={width - 56} y={height - 58} />
      {bar && <ScaleBar x={24} y={height - 30} {...bar} />}
    </svg>
  );
}

export function Compass({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="24" fill="#efe6d2" stroke="#3b2f23" strokeWidth="1" />
      <path d="M0-21L5 0L0 21L-5 0Z" fill="#efe6d2" stroke="#3b2f23" strokeWidth="1" />
      <path d="M0-21L5 0H-5Z" fill="#b3261e" />
      <text className="lbl" y="-28" fontSize="14">N</text>
    </g>
  );
}

export function ScaleBar({ x, y, km, px }: { x: number; y: number; km: number; px: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M0 0H${px}M0-4V4M${px / 2}-3V3M${px}-4V4`} stroke="#3b2f23" strokeWidth="1.4" fill="none" />
      <text className="lbl" x={px / 2} y="-9" fontSize="12" fontStyle="italic">{km} km</text>
    </g>
  );
}

const place = ({ x, y, scale, angle }: { x: number; y: number; scale: number; angle?: number }) =>
  `translate(${x} ${y}) scale(${scale})${angle ? ` rotate(${angle})` : ""}`;

export function Glyphs({ glyphs }: { glyphs: Glyph[] }) {
  return glyphs.map((glyph, index) => <use key={index} href={`#${glyph.icon}`} transform={place(glyph)} />);
}

export function Markers({ markers }: { markers: Marker[] }) {
  return markers.map((marker) => <use key={marker.id} href={`#${marker.icon}`} transform={place(marker)} />);
}

export function Houses({ houses }: { houses: Spot[] }) {
  return houses.map((house, index) => <use key={index} href="#g-house" transform={place({ ...house, scale: 1 })} />);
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

export function Labels({ labels }: { labels: Label[] }) {
  return labels.map(({ id, text, x, y, kind, size, warn }, index) => (
    <text key={`${id}:${index}`} className={`lbl ${labelClass[kind]}${warn ? " warn" : ""}`} x={x} y={y} fontSize={size}>{text}</text>
  ));
}
