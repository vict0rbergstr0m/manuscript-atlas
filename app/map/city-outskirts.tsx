import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CityField, Outskirts, Pt } from "../../lib/map-gen";
import { furrows } from "../../lib/map-style";
import { LIGHT } from "../../lib/map-style";
import { Merged, polys } from "./city-ink";
import { shapes } from "./sheet";

/**
 * The land outside a city's walls, in ink and wash: strips and fields in flat soft tones with the furrows across them, the hedgerows round groups of them
 * and round gardens and orchards (thin opaque lines), the orchards' trees as little discs, and the mill. Each kind is one path, so the whole of it is a
 * dozen paths however many strips there are. (The houses are roofs like the city's, see `Roofs`; their gardens are drawn with the city's gardens.)
 */
const n1 = (v: number) => Math.round(v * 10) / 10;
const line = (points: Pt[]) => `M${points.map(([x, y]) => `${n1(x)},${n1(y)}`).join("L")}`;

/** How far apart the furrows are: close in a strip, wide in a far field. */
const SPACING = { strip: 2.4, far: 4.8 };

/** What the picture of the outskirts may cost: at most this many pixels, and at most this many per sheet unit (enough for a furrow when zoomed in). */
const MAX_PIXELS = 9_000_000, MAX_RESOLUTION = 4;
type Drawn = { tones: string[]; furrow: string; hedges: string; plots: string; shade: string; crowns: string; lit: string };
type Picture = { href: string; x: number; y: number; width: number; height: number };

/**
 * The outskirts painted once into a picture, as the paths would draw them, with the colours read from the stylesheet. Thousands of furrows, hedges and
 * crowns as live paths were redrawn at every frame of a pan (they tripled the slow frames on a big city); a picture is uploaded once and only moved.
 * Null until it is painted, and where a canvas is missing.
 */
function usePicture(drawn: Drawn, box: { x: number; y: number; width: number; height: number } | null, probe: React.RefObject<SVGGElement | null>) {
  const [picture, setPicture] = useState<Picture | null>(null);
  useEffect(() => {
    const element = probe.current;
    if (!box || !element || typeof document === "undefined") return;
    let href: string | null = null, live = true;
    const style = getComputedStyle(element), css = (name: string) => style.getPropertyValue(name).trim() || "#000";
    const resolution = Math.min(MAX_RESOLUTION, Math.sqrt(MAX_PIXELS / (box.width * box.height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(box.width * resolution);
    canvas.height = Math.ceil(box.height * resolution);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(resolution, 0, 0, resolution, -box.x * resolution, -box.y * resolution);
    const fill = (d: string, color: string, alpha: number) => { if (!d) return; context.globalAlpha = alpha; context.fillStyle = color; context.fill(new Path2D(d)); };
    const stroke = (d: string, color: string, alpha: number, width: number) => {
      if (!d) return;
      context.globalAlpha = alpha; context.strokeStyle = color; context.lineWidth = width; context.lineCap = "round"; context.lineJoin = "round";
      context.stroke(new Path2D(d));
    };
    const toneColors = ["--map-farm-stubble", "--map-farm-crop", "--map-farm-plough", "--map-farm-young"].map(css), fades = [0.9, 0.66, 0.42];
    drawn.tones.forEach((d, k) => fill(d, toneColors[Math.floor(k / 3)], fades[k % 3]));
    fill(drawn.plots, css("--map-farm-young"), 0.75);
    stroke(drawn.furrow, css("--map-farm-furrow"), 0.5, 0.45);
    stroke(drawn.hedges, css("--map-farm-hedge"), 1, 0.8);
    fill(drawn.shade, css("--map-ink-umber"), 0.18);
    fill(drawn.crowns, css("--map-wash-forest"), 1);
    stroke(drawn.crowns, css("--map-wash-forest-edge"), 1, 0.3);
    fill(drawn.lit, "#a4be78", 1);
    canvas.toBlob((blob) => {
      if (!live || !blob) return;
      href = URL.createObjectURL(blob);
      setPicture({ href, ...box });
    });
    return () => { live = false; if (href) URL.revokeObjectURL(href); setPicture(null); };
  }, [drawn, box, probe]);
  return picture;
}

export const OutskirtsGround = memo(function OutskirtsGround({ fields, outskirts }: { fields: CityField[]; outskirts: Outskirts }) {
  const drawn = useMemo((): Drawn => {
    const tones: string[][] = Array.from({ length: 12 }, () => []);
    let furrow = "";
    for (const { points, tone, angle, far, fade = 0, meadow } of fields) {
      tones[(tone % 4) * 3 + fade].push(`${line(points)}Z`);
      if (!meadow) for (const [a, b] of furrows(points, angle, far ? SPACING.far : SPACING.strip)) furrow += `M${n1(a[0])},${n1(a[1])}L${n1(b[0])},${n1(b[1])}`;
    }
    const crowns = [...outskirts.orchards.flatMap(({ trees }) => trees), ...outskirts.copses];
    return {
      tones: tones.map((list) => list.join("")),
      furrow,
      hedges: outskirts.hedges.map(line).join(""),
      plots: polys(outskirts.orchards.map(({ plot }) => plot)),
      shade: crowns.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x + 0.7, y + 0.9, 1.6)).join(""),
      crowns: crowns.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x, y, 1.5)).join(""),
      lit: crowns.map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x + LIGHT[0] * 0.5, y + LIGHT[1] * 0.5, 0.8)).join(""),
    };
  }, [fields, outskirts]);
  // the box round everything drawn, with a margin for the hedges and crowns
  const box = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const take = ([x, y]: Pt) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
    for (const { points } of fields) points.forEach(take);
    outskirts.hedges.forEach((h) => h.forEach(take));
    outskirts.orchards.forEach(({ plot }) => plot.forEach(take));
    outskirts.copses.forEach(take);
    return x1 > x0 ? { x: Math.floor(x0 - 4), y: Math.floor(y0 - 4), width: Math.ceil(x1 - x0 + 8), height: Math.ceil(y1 - y0 + 8) } : null;
  }, [fields, outskirts]);
  const probe = useRef<SVGGElement>(null), picture = usePicture(drawn, box, probe);
  if (picture) return <g ref={probe} className="out-picture"><image href={picture.href} x={picture.x} y={picture.y} width={picture.width} height={picture.height} preserveAspectRatio="none" /></g>;
  return (
    <g ref={probe}>
      {drawn.tones.map((d, tone) => <Merged key={tone} className="out-fill" data-tone={Math.floor(tone / 3)} data-fade={tone % 3} d={d} />)}
      <Merged className="out-plot" d={drawn.plots} />
      <Merged className="out-furrow" d={drawn.furrow} />
      <Merged className="out-hedge" d={drawn.hedges} />
      <Merged className="out-tree-shade" d={drawn.shade} />
      <Merged className="out-tree" d={drawn.crowns} />
      <Merged className="out-tree-lit" d={drawn.lit} />
    </g>
  );
});

/** The mill, drawn over the roofs: a windmill's round tower with its four sails seen from above, or a watermill's wheel against the bank (its roof is among the houses'). */
export const Mill = memo(function Mill({ mill }: { mill: NonNullable<Outskirts["mill"]> }) {
  const d = useMemo(() => {
    const { x, y, angle } = mill;
    if (mill.kind === "water") {
      const wheel = mill.wheel ?? [];
      const slats = wheel.length === 4 ? [0.25, 0.5, 0.75].map((t) => `M${n1(wheel[0][0] + (wheel[1][0] - wheel[0][0]) * t)},${n1(wheel[0][1] + (wheel[1][1] - wheel[0][1]) * t)}L${n1(wheel[3][0] + (wheel[2][0] - wheel[3][0]) * t)},${n1(wheel[3][1] + (wheel[2][1] - wheel[3][1]) * t)}`).join("") : "";
      return { wheel: wheel.length ? `${line(wheel)}Z` : "", slats, sails: "", spars: "", shadow: "", tower: "", roof: "" };
    }
    let sails = "", spars = "";
    for (let k = 0; k < 4; k++) {
      const a = ((angle + k * 90) * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      sails += `M${n1(x + ux * 1.6 + px * 0.2)},${n1(y + uy * 1.6 + py * 0.2)}L${n1(x + ux * 7.4 + px * 0.2)},${n1(y + uy * 7.4 + py * 0.2)}L${n1(x + ux * 7.4 + px * 1.8)},${n1(y + uy * 7.4 + py * 1.8)}L${n1(x + ux * 2.4 + px * 1.8)},${n1(y + uy * 2.4 + py * 1.8)}Z`;
      spars += `M${n1(x)},${n1(y)}L${n1(x + ux * 7.4)},${n1(y + uy * 7.4)}`;
    }
    return { wheel: "", slats: "", sails, spars, shadow: shapes.disc({ x: 0, y: 0 }, x + 1.5, y + 1.9, 2.5), tower: shapes.disc({ x: 0, y: 0 }, x, y, 2.3), roof: shapes.disc({ x: 0, y: 0 }, x + LIGHT[0] * 0.2, y + LIGHT[1] * 0.2, 1.4) };
  }, [mill]);
  return (
    <>
      <Merged className="mill-wheel" d={d.wheel} />
      <Merged className="mill-slats" d={d.slats} />
      <Merged className="roof-shadow" d={d.shadow} />
      <Merged className="mill-sail" d={d.sails} />
      <Merged className="mill-spar" d={d.spars} />
      <Merged className="mill-tower" d={d.tower} />
      <Merged className="mill-roof" d={d.roof} />
    </>
  );
});
