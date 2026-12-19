import { memo, useMemo } from "react";
import { cartoucheSize, FRAME_INSET, rhumbLines, titleLines, type Box } from "../../lib/map-gen";
import { roundLength } from "../../lib/map-gen/travel";
import { palette } from "../../lib/map-style";

/**
 * What goes round and onto the sheet itself: the neatline frame, the title cartouche and the faint rhumb lines. All of it is still SVG, drawn once
 * with the sheet and zooming with it; nothing here changes while the view moves.
 */

const INK = palette.ink.base, PAPER = palette.paper.light;
const n1 = (v: number) => Math.round(v * 100) / 100;

/** A row of `count` equal segments between `from` and `to`, as the rectangles of every other one. */
function segments(from: number, to: number, nominal: number, across: (a: number, b: number) => string) {
  const count = Math.max(2, Math.round((to - from) / nominal)), step = (to - from) / count;
  let dark = "", light = "";
  for (let i = 0; i < count; i++) {
    const rect = across(n1(from + i * step), n1(from + (i + 1) * step));
    if (i % 2 === 0) dark += rect; else light += rect;
  }
  return { dark, light };
}

/** A corner block: a square with a small rosette of eight rays in it. */
function Corner({ x, y }: { x: number; y: number }) {
  const rays = Array.from({ length: 8 }, (_, k) => {
    const a = (k * Math.PI) / 4, r0 = 1.6, r1 = k % 2 ? 3.4 : 4.8;
    return `M${n1(Math.cos(a) * r0)} ${n1(Math.sin(a) * r0)}L${n1(Math.cos(a) * r1)} ${n1(Math.sin(a) * r1)}`;
  }).join("");
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={-6.4} y={-6.4} width={12.8} height={12.8} fill={PAPER} stroke={INK} strokeWidth={1} />
      <rect x={-4.6} y={-4.6} width={9.2} height={9.2} fill="none" stroke={INK} strokeWidth={0.4} />
      <path d={rays} stroke={INK} strokeWidth={0.55} strokeLinecap="round" fill="none" />
      <circle r={1.3} fill={INK} />
    </g>
  );
}

/**
 * The neatline of a world map: a thick rule outside, a thin one inside, and between them a band cut into alternate dark and light lengths like the
 * degree border of an old map, with a small block at each corner. A length is `segmentKm` of the map (the nearest 1, 2 or 5 times a power of ten that
 * makes it about 28 px), so the band reads as a scale along the edge. It is drawn over the sheet's darker edge, in the outer `FRAME_INSET` px.
 */
export const WorldFrame = memo(function WorldFrame({ width, height, kmPerPx }: { width: number; height: number; kmPerPx?: number }) {
  const d = useMemo(() => {
    const km = kmPerPx ? roundLength(28 * kmPerPx) : undefined, nominal = km && kmPerPx ? km / kmPerPx : 28;
    const lo = 5.6, hi = 12.2, a = FRAME_INSET - 1, top = segments(a, width - a, nominal, (x0, x1) => `M${x0} ${lo}H${x1}V${hi}H${x0}Z`);
    const bottom = segments(a, width - a, nominal, (x0, x1) => `M${x0} ${height - hi}H${x1}V${height - lo}H${x0}Z`);
    const left = segments(a, height - a, nominal, (y0, y1) => `M${lo} ${y0}H${hi}V${y1}H${lo}Z`);
    const right = segments(a, height - a, nominal, (y0, y1) => `M${width - hi} ${y0}H${width - lo}V${y1}H${width - hi}Z`);
    return { dark: top.dark + bottom.dark + left.dark + right.dark, light: top.light + bottom.light + left.light + right.light };
  }, [width, height, kmPerPx]);
  return (
    <g className="map-frame" aria-hidden="true">
      {/* The paper under the band, so the darker edge of the sheet does not show through it. */}
      <path d={`M0 0H${width}V${height}H0Z M${FRAME_INSET - 1.5} ${FRAME_INSET - 1.5}V${height - FRAME_INSET + 1.5}H${width - FRAME_INSET + 1.5}V${FRAME_INSET - 1.5}Z`} fillRule="evenodd" fill={palette.paper.base} />
      <path d={d.light} fill={PAPER} />
      <path d={d.dark} fill={INK} />
      <rect x={5.6} y={5.6} width={width - 11.2} height={height - 11.2} fill="none" stroke={INK} strokeWidth={0.7} />
      <rect x={12.2} y={12.2} width={width - 24.4} height={height - 24.4} fill="none" stroke={INK} strokeWidth={0.7} />
      <rect x={3} y={3} width={width - 6} height={height - 6} fill="none" stroke={INK} strokeWidth={2.4} />
      <rect x={14.4} y={14.4} width={width - 28.8} height={height - 28.8} fill="none" stroke={INK} strokeWidth={1.1} />
      {[[9, 9], [width - 9, 9], [9, height - 9], [width - 9, height - 9]].map(([x, y]) => <Corner key={`${x},${y}`} x={x} y={y} />)}
    </g>
  );
});

/** The simpler frame of a city sheet: a thick rule and a thin one inside it. */
export const CityFrame = memo(function CityFrame({ width, height }: { width: number; height: number }) {
  return (
    <g className="map-frame" aria-hidden="true">
      <path d={`M0 0H${width}V${height}H0Z M7 7V${height - 7}H${width - 7}V7Z`} fillRule="evenodd" fill={palette.paper.base} />
      <rect x={3.2} y={3.2} width={width - 6.4} height={height - 6.4} fill="none" stroke={INK} strokeWidth={2.2} />
      <rect x={7.4} y={7.4} width={width - 14.8} height={height - 14.8} fill="none" stroke={INK} strokeWidth={0.7} />
    </g>
  );
});

/** The cut of a title that must fit the panel: `chars` letters across about `room` units, in small capitals (which run about 0.66 em a letter). */
const fit = (chars: number, room: number, most: number) => Math.max(11, Math.min(most, room / (Math.max(chars, 1) * 0.66)));
const clip = (text: string, most: number) => text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;

/**
 * The title panel: a ribbon of paper with its ends folded back and swallow-tailed, inked, with a shade on its lower right (the light is from the
 * upper left) and a shadow cast on the sea under it. The title is set in small capitals, the line below in italic. `box` is where it stands on the
 * sheet (its size comes from `cartoucheSize`).
 */
export const Cartouche = memo(function Cartouche({ box, title, subtitle, scale = 1 }: { box: Box; title: string; subtitle?: string; /** How much smaller than the world map's it is drawn; `box` is the size it comes to. */ scale?: number }) {
  const lines = titleLines(title), { w, h } = cartoucheSize(lines.length);
  const px0 = 31, px1 = w - 31, py0 = 2, py1 = h - 15, mid = w / 2;
  const size = fit(Math.max(...lines.map((line) => line.length)), px1 - px0 - 22, lines.length > 1 ? 21 : 25);
  const gap = size * 1.08, caption = subtitle ? clip(subtitle, 38) : undefined;
  // The title block sits in the panel; with a caption the block moves up to make room for it.
  const blockHeight = gap * lines.length + (caption ? 13 : 5), top = py0 + ((py1 - py0) - blockHeight) / 2 + size * 0.86;
  const tail = (side: -1 | 1) => {
    const outer = side < 0 ? 1 : w - 1, inner = side < 0 ? px0 + 12 : px1 - 12, notch = outer - side * 12;
    return `M${outer} 14L${inner} 14V${h - 1}L${outer} ${h - 1}L${notch} ${(14 + h - 1) / 2}Z`;
  };
  const fold = (side: -1 | 1) => {
    const edge = side < 0 ? px0 : px1, inner = side < 0 ? px0 + 12 : px1 - 12;
    return `M${edge} ${py1}L${inner} ${py1}L${inner} ${h - 1}Z`;
  };
  return (
    <g className="map-cartouche" transform={`translate(${n1(box.x0)} ${n1(box.y0)})${scale === 1 ? "" : ` scale(${scale})`}`} aria-label={title} role="img">
      {/* the shadow on the sea, to the south-east */}
      <path d={`M${px0} ${py0}H${px1}V${py1}H${px0}Z ${tail(-1)} ${tail(1)}`} transform="translate(2.4 3.2)" fill={INK} opacity={0.18} />
      <path d={tail(-1)} fill={palette.paper.ground} stroke={INK} strokeWidth={1.1} strokeLinejoin="round" />
      <path d={tail(1)} fill={palette.paper.ground} stroke={INK} strokeWidth={1.1} strokeLinejoin="round" />
      <path d={`M${px0 + 12} 14V${py1}M${px1 - 12} 14V${py1}`} stroke={INK} strokeWidth={0.5} opacity={0.5} />
      <path d={fold(-1)} fill={INK} opacity={0.55} />
      <path d={fold(1)} fill={INK} opacity={0.55} />
      {/* the panel, a little wavier along the foot than the top, with the shade on its right and under */}
      <path d={`M${px0} ${py0}Q${mid} ${py0 - 1.6} ${px1} ${py0}V${py1}Q${mid} ${py1 + 2.2} ${px0} ${py1}Z`} fill={palette.paper.light} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
      <path d={`M${px1} ${py0}V${py1}Q${mid} ${py1 + 2.2} ${px0} ${py1}L${px0 + 5} ${py1 - 3.6}Q${mid} ${py1 - 1.2} ${px1 - 4.5} ${py1 - 4.2}V${py0 + 1.6}Z`} fill={palette.stain.base} opacity={0.3} />
      <path d={`M${px0 + 4} ${py0 + 4}Q${mid} ${py0 + 2.4} ${px1 - 4} ${py0 + 4}V${py1 - 4}Q${mid} ${py1 - 1.6} ${px0 + 4} ${py1 - 4}Z`} fill="none" stroke={INK} strokeWidth={0.55} opacity={0.75} />
      {lines.map((line, index) => (
        <text key={index} className="cartouche-title" x={mid} y={n1(top + index * gap)} style={{ fontSize: n1(size) }}>{line}</text>
      ))}
      {caption && <>
        <path d={`M${mid - 34} ${n1(top + (lines.length - 1) * gap + 5.4)}h68M${mid - 3} ${n1(top + (lines.length - 1) * gap + 4.2)}l3 2.4l3 -2.4`} fill="none" stroke={INK} strokeWidth={0.5} opacity={0.6} />
        <text className="cartouche-caption" x={mid} y={n1(top + (lines.length - 1) * gap + 15)}>{caption}</text>
      </>}
      {!caption && <path d={`M${mid - 30} ${n1(top + (lines.length - 1) * gap + 6)}h60M${mid - 3.2} ${n1(top + (lines.length - 1) * gap + 6)}l3.2 -2.6l3.2 2.6l-3.2 2.6z`} fill="none" stroke={INK} strokeWidth={0.55} opacity={0.65} />}
    </g>
  );
});

/** The sixteen winds as faint thin lines running from a point in the sea to the frame. */
export const Rhumbs = memo(function Rhumbs({ origin, width, height }: { origin: [number, number]; width: number; height: number }) {
  const d = useMemo(() => rhumbLines(origin, width, height).map(([[x0, y0], [x1, y1]]) => `M${x0} ${y0}L${x1} ${y1}`).join(""), [origin, width, height]);
  return (
    <g className="map-rhumbs" aria-hidden="true" fill="none" stroke={palette.sea.ripple} strokeLinecap="round">
      <path d={d} strokeWidth={0.55} opacity={0.17} />
      <circle cx={origin[0]} cy={origin[1]} r={3} strokeWidth={0.6} opacity={0.3} />
    </g>
  );
});
