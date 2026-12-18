import { curveBasis, curveCatmullRom, curveCatmullRomClosed, line } from "d3-shape";
import type { CSSProperties, SVGProps } from "react";
import type { Glyph, Label, Marker, Pt, Spot } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";
import { typeset } from "../../lib/map-gen/label-axis";
import { palette } from "../../lib/map-style";
import { usePaperImage } from "./grain";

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

/** Paper; whatever it holds is clipped to the sheet. The grain is the terrain's background (see `useGrain`); the stains and the darker edge are a picture over it (see `usePaperImage`). A sheet drawn in several layers (the glyphs between them are a `GlyphCanvas`) has the paper only in its lowest. */
export function Sheet({ width, height, children, paper = true, plain = false, ...rest }: { width: number; height: number; paper?: boolean; /** Without the paper's stains and darker edge. */ plain?: boolean } & Omit<SVGProps<SVGSVGElement>, "width" | "height">) {
  const stains = usePaperImage(width, height, paper && !plain);
  return (
    <svg className="atlas-sheet" viewBox={`0 0 ${width} ${height}`} {...rest}>
      {paper && <rect width={width} height={height} className="paper" />}
      {stains && <image href={stains} x={0} y={0} width={width} height={height} preserveAspectRatio="none" />}
      {paper ? <g clipPath="url(#map-clip)">{children}</g> : children}
    </svg>
  );
}

/** The compass, drawn on its own so it can stay in a corner of the view while the sheet zooms. */
export function Compass() {
  return (
    <svg className="atlas-sheet map-compass" viewBox="-30 -38 60 68" aria-hidden="true">
      <circle r="24" fill={palette.paper.base} stroke={palette.ink.base} strokeWidth="1" />
      <path d="M0-21L5 0L0 21L-5 0Z" fill={palette.paper.base} stroke={palette.ink.base} strokeWidth="1" />
      <path d="M0-21L5 0H-5Z" fill={palette.accent.base} />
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
  return labels.map(({ id, text, x, y, kind, size, warn, at, around, alt, room, mid, tilt, sub }, index) => (
    <text key={`${id}:${index}`} className={`lbl ${labelClass[kind]}${warn ? " warn" : ""}`} x={x} y={y}
      style={size && !classSized.has(kind) || tilt ? { ...(size && !classSized.has(kind) ? { "--fs": size } : {}), ...(tilt ? { "--tilt": `${tilt}deg` } : {}) } as CSSProperties : undefined}
      data-sub={sub} data-tilt={tilt}
      data-id={kind === "gate" ? `gate:${id}` : id} data-rank={kind === "gate" ? 1 : ranks[id] ?? 0}
      // Where the canvas sets the label from: its first spot, the icon it sits beside, the area it stays out of, other spots.
      data-kind={kind} data-x={x} data-y={y} data-room={room} data-mid={mid ? "" : undefined} data-pick={kind === "gate" ? undefined : ""} data-at={at?.join(",")} data-around={around?.join(",")} data-alt={alt?.map((p) => p.join(",")).join(" ")}>{typeset(text)}</text>
  ));
}
