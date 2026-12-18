import { curveBasis, curveCatmullRom, curveCatmullRomClosed, line } from "d3-shape";
import type { CSSProperties, SVGProps } from "react";
import type { Glyph, Label, Marker, Pt, Spot } from "../../lib/map-gen";
import type { PlaceType } from "../../lib/schema/place-types";
import { typeset } from "../../lib/map-gen/label-axis";
import { LIGHT, palette } from "../../lib/map-style";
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

const f2 = (v: number) => Math.round(v * 100) / 100;
/** One point of the rose: its tip `length` out at `degrees` clockwise from north, `half` wide at the middle; the half toward the light (`LIGHT`) is the lit one. */
function rosePoint(degrees: number, length: number, half: number) {
  const a = (degrees * Math.PI) / 180, tx = Math.sin(a), ty = -Math.cos(a), px = Math.cos(a), py = Math.sin(a);
  // The side whose normal is more toward the light is lit.
  const sign = -px * LIGHT[0] - py * LIGHT[1] >= px * LIGHT[0] + py * LIGHT[1] ? -1 : 1;
  const tip = `${f2(tx * length)} ${f2(ty * length)}`, lit = `${f2(sign * px * half)} ${f2(sign * py * half)}`, shade = `${f2(-sign * px * half)} ${f2(-sign * py * half)}`;
  return { lit: `M0 0L${lit}L${tip}Z`, shade: `M0 0L${shade}L${tip}Z`, outline: `M${lit}L${tip}L${shade}L0 0Z` };
}
const winds = Array.from({ length: 16 }, (_, k) => k * 22.5);
const cardinals = winds.filter((_, k) => k % 4 === 0).map((d) => rosePoint(d, 27, 4.8));
const northPoint = cardinals[0], otherCardinals = cardinals.slice(1);
const quarters = winds.filter((_, k) => k % 4 === 2).map((d) => rosePoint(d, 18.5, 3.2));
/** The eight minor winds: thin lines between the points. */
const minors = winds.filter((_, k) => k % 2 === 1).map((d) => { const a = (d * Math.PI) / 180; return `M${f2(Math.sin(a) * 5)} ${f2(-Math.cos(a) * 5)}L${f2(Math.sin(a) * 17)} ${f2(-Math.cos(a) * 17)}`; }).join("");
/** The ring's ticks: every 5.6 degrees, longer at each wind. */
const ticks = Array.from({ length: 64 }, (_, k) => { const a = (k * 2 * Math.PI) / 64, out = k % 4 === 0 ? 33 : 31.4; return `M${f2(Math.sin(a) * 29.2)} ${f2(-Math.cos(a) * 29.2)}L${f2(Math.sin(a) * out)} ${f2(-Math.cos(a) * out)}`; }).join("");
/** A fleur-de-lis standing on the ring at north: a tall petal, two curled ones, and the band that ties them. */
const fleur = "M0 -48.5C-3.2 -44.6-3 -40.6 0 -37.2C3 -40.6 3.2 -44.6 0 -48.5Z"
  + "M-1.1 -38.2C-3.6 -42.4-9 -42.6-9.6 -38.6C-9.9 -35.8-7 -34.4-5 -35.6C-6.6 -36.6-6.4 -38.4-4.8 -38.4C-3.8 -38.4-2.6 -37.4-1.6 -35.4Z"
  + "M1.1 -38.2C3.6 -42.4 9 -42.6 9.6 -38.6C9.9 -35.8 7 -34.4 5 -35.6C6.6 -36.6 6.4 -38.4 4.8 -38.4C3.8 -38.4 2.6 -37.4 1.6 -35.4Z"
  + "M-3.4 -35.6H3.4V-34H-3.4Z";

/** The compass rose, drawn on its own so it can stay in a corner of the view while the sheet zooms: sixteen winds, the four cardinal points and the four between them each split into a lit and a shaded half, a ring marked in degrees, and a fleur-de-lis at north with its point in red. */
export function Compass() {
  const ink = palette.ink.base, line = (width: number) => ({ stroke: ink, strokeWidth: width, strokeLinejoin: "round" as const });
  return (
    <svg className="atlas-sheet map-compass" viewBox="-37 -52 74 88" aria-hidden="true">
      <circle r="33.6" fill={palette.paper.base} opacity=".82" />
      <circle r="29.2" fill={palette.paper.light} opacity=".7" {...line(1)} />
      <circle r="26.6" fill="none" {...line(0.45)} />
      <path d={ticks} fill="none" {...line(0.5)} />
      <path d={minors} fill="none" {...line(0.5)} strokeLinecap="round" />
      {quarters.map((point, index) => <g key={index}>
        <path d={point.lit} fill={palette.paper.light} />
        <path d={point.shade} fill={palette.ink.umber} />
        <path d={point.outline} fill="none" {...line(0.6)} />
      </g>)}
      {otherCardinals.map((point, index) => <g key={index}>
        <path d={point.lit} fill={palette.paper.light} />
        <path d={point.shade} fill={palette.ink.umber} />
        <path d={point.outline} fill="none" {...line(0.8)} />
      </g>)}
      <path d={northPoint.lit} fill={palette.accent.base} />
      <path d={northPoint.shade} fill={palette.accent.hot} />
      <path d={northPoint.outline} fill="none" {...line(0.8)} />
      <circle r="1.7" fill={palette.paper.light} {...line(0.6)} />
      <path d={fleur} fill={ink} />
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
