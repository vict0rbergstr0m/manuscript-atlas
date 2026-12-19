import { memo, useCallback, useMemo, useRef } from "react";
import type { CityField, Outskirts, Pt } from "../../lib/map-gen";
import { furrows, LIGHT, SHADOW } from "../../lib/map-style";
import { Merged, polys } from "./city-ink";
import { usePicture, type Box, type Ink } from "./ink-picture";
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

type Drawn = { tones: string[]; furrow: string; hedges: string; plots: string; shadow: string; crowns: string; lit: string; spark: string; /** The land the houses, gardens and fields stand on, to be washed with rough grass. */ rough: string; roughHouses: string; walls: string; wallInside: string };

/** The rough grass the bare ground between the suburb, the fields and the wall is washed with: wide strokes round what stands there, widest and faintest first, so that its edge fades. */
const ROUGH = { fields: [[15, 0.26], [9, 0.3]], houses: [[12, 0.28], [6.5, 0.3]], walls: [[31, 0.3], [23, 0.3]] } as const;

/**
 * The outskirts painted once into a picture, as the paths would draw them, with the colours read from the stylesheet. Thousands of furrows, hedges and
 * crowns as live paths were redrawn at every frame of a pan (they tripled the slow frames on a big city); a picture is uploaded once and only moved
 * (see `usePicture`). Null until it is painted, and where a canvas is missing.
 */
function usePaintedOutskirts(drawn: Drawn, box: Box | null, probe: React.RefObject<SVGGElement | null>) {
  const paint = useCallback(({ context, css, fill, stroke, tile }: Ink) => {
    // rough grass first, under everything: round the fields and the houses, and in a band along the wall, but not inside the wall
    const grass = css("--map-farm-rough"), tuft = css("--map-farm-tuft");
    const tufts = tile(7, 7, (c) => {
      c.strokeStyle = tuft; c.globalAlpha = 0.55; c.lineWidth = 0.4; c.lineCap = "round";
      c.beginPath(); c.moveTo(1.4, 2.4); c.lineTo(1.9, 1.1); c.moveTo(2.2, 2.4); c.lineTo(2.9, 1.3); c.moveTo(5, 6.2); c.lineTo(5.3, 5); c.moveTo(5.8, 6.2); c.lineTo(6.4, 5.1); c.stroke();
    });
    for (const [width, alpha] of ROUGH.fields) stroke(drawn.rough, grass, alpha, width);
    for (const [width, alpha] of ROUGH.houses) stroke(drawn.roughHouses, grass, alpha, width);
    for (const [width, alpha] of ROUGH.walls) stroke(drawn.walls, grass, alpha, width);
    if (tufts) { stroke(drawn.rough, tufts, 1, 8); stroke(drawn.roughHouses, tufts, 1, 7); stroke(drawn.walls, tufts, 1, 24); }
    context.save();
    context.globalCompositeOperation = "destination-out";
    fill(drawn.wallInside, "#000", 1);
    context.restore();
    const toneColors = ["--map-farm-stubble", "--map-farm-crop", "--map-farm-plough", "--map-farm-young"].map(css), fades = [0.9, 0.66, 0.42];
    drawn.tones.forEach((d, k) => fill(d, toneColors[Math.floor(k / 3)], fades[k % 3]));
    fill(drawn.plots, css("--map-farm-young"), 0.75);
    stroke(drawn.furrow, css("--map-farm-furrow"), 0.5, 0.45);
    stroke(drawn.hedges, css("--map-farm-hedge"), 1, 0.8);
    // the orchard trees as the city's are drawn: a shadow on the ground away from the light, the shaded crown, the lit crown toward the light and a glint, in an ink outline
    fill(drawn.shadow, css("--map-ink-umber"), 0.24);
    fill(drawn.crowns, css("--map-forest-crown-mid-shade"), 1);
    stroke(drawn.crowns, css("--map-ink"), 0.7, 0.3);
    fill(drawn.lit, css("--map-forest-crown-mid-lit"), 1);
    fill(drawn.spark, css("--map-forest-crown-edge-lit"), 0.9);
  }, [drawn]);
  return usePicture(paint, box, probe);
}

const disc = (x: number, y: number, r: number) => shapes.disc({ x: 0, y: 0 }, x, y, r);
const closed = (loops: Pt[][]) => loops.map((points) => `${line(points)}Z`).join("");

export const OutskirtsGround = memo(function OutskirtsGround({ fields, outskirts, walls }: { fields: CityField[]; outskirts: Outskirts; walls: Pt[][] }) {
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
      shadow: crowns.map(([x, y]) => disc(x + SHADOW[0] * 1.3, y + SHADOW[1] * 1.3, 1.6)).join(""),
      crowns: crowns.map(([x, y]) => disc(x, y, 1.6)).join(""),
      lit: crowns.map(([x, y]) => disc(x + LIGHT[0] * 0.3, y + LIGHT[1] * 0.3, 1.2)).join(""),
      spark: crowns.map(([x, y]) => disc(x + LIGHT[0] * 0.6, y + LIGHT[1] * 0.6, 0.5)).join(""),
      rough: closed(fields.map(({ points }) => points)),
      roughHouses: closed([...outskirts.gardens, ...outskirts.houses.map(({ points }) => points)]),
      walls: closed(walls),
      wallInside: closed(walls.slice(0, 1)),
    };
  }, [fields, outskirts, walls]);
  // the box round everything drawn, with a margin for the hedges, crowns and the rough grass round them
  const box = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const take = ([x, y]: Pt) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
    for (const { points } of fields) points.forEach(take);
    outskirts.hedges.forEach((h) => h.forEach(take));
    outskirts.orchards.forEach(({ plot }) => plot.forEach(take));
    outskirts.copses.forEach(take);
    outskirts.houses.forEach(({ points }) => points.forEach(take));
    walls.forEach((loop) => loop.forEach(take));
    return x1 > x0 ? { x: Math.floor(x0 - 18), y: Math.floor(y0 - 18), width: Math.ceil(x1 - x0 + 36), height: Math.ceil(y1 - y0 + 36) } : null;
  }, [fields, outskirts, walls]);
  const probe = useRef<SVGGElement>(null), picture = usePaintedOutskirts(drawn, box, probe);
  if (picture) return <g ref={probe} className="out-picture"><image href={picture.href} x={picture.x} y={picture.y} width={picture.width} height={picture.height} preserveAspectRatio="none" /></g>;
  return (
    <g ref={probe}>
      {drawn.tones.map((d, tone) => <Merged key={tone} className="out-fill" data-tone={Math.floor(tone / 3)} data-fade={tone % 3} d={d} />)}
      <Merged className="out-plot" d={drawn.plots} />
      <Merged className="out-furrow" d={drawn.furrow} />
      <Merged className="out-hedge" d={drawn.hedges} />
      <Merged className="out-tree-shade" d={drawn.shadow} />
      <Merged className="out-tree" d={drawn.crowns} />
      <Merged className="out-tree-lit" d={drawn.lit} />
    </g>
  );
});

/** The shadow of a mill falls the way every shadow on the sheet does: `k` units from the shape, away from the light. */
const away = (k: number) => `translate(${n1(SHADOW[0] * k)} ${n1(SHADOW[1] * k)})`;

/**
 * The mill, drawn over the roofs: a windmill's round tower with its cap and four lattice sails seen from above, or a watermill's wheel against the bank
 * (its roof is among the houses'). Each part is one path, lit and shaded the way the houses are.
 */
export const Mill = memo(function Mill({ mill }: { mill: NonNullable<Outskirts["mill"]> }) {
  const d = useMemo(() => {
    const { x, y, angle } = mill;
    if (mill.kind === "water") {
      const wheel = mill.wheel ?? [];
      const across = (t: number) => wheel.length === 4 ? `M${n1(wheel[0][0] + (wheel[1][0] - wheel[0][0]) * t)},${n1(wheel[0][1] + (wheel[1][1] - wheel[0][1]) * t)}L${n1(wheel[3][0] + (wheel[2][0] - wheel[3][0]) * t)},${n1(wheel[3][1] + (wheel[2][1] - wheel[3][1]) * t)}` : "";
      const slats = [0.14, 0.3, 0.46, 0.62, 0.78, 0.9].map(across).join("");
      return { wheel: wheel.length ? `${line(wheel)}Z` : "", slats, sails: "", lattice: "", spars: "", tower: "", towerLit: "", cap: "", capLit: "", hub: "" };
    }
    let sails = "", lattice = "", spars = "";
    for (let k = 0; k < 4; k++) {
      const a = ((angle + k * 90) * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux, at = (along: number, side: number) => `${n1(x + ux * along + px * side)},${n1(y + uy * along + py * side)}`;
      sails += `M${at(2.4, 0.2)}L${at(7.6, 0.2)}L${at(7.6, 2.1)}L${at(2.4, 2.1)}Z`;
      // the lattice: slats across the sail and a rail down its middle
      for (const along of [3.4, 4.5, 5.6, 6.7]) lattice += `M${at(along, 0.2)}L${at(along, 2.1)}`;
      lattice += `M${at(2.4, 1.15)}L${at(7.6, 1.15)}`;
      spars += `M${n1(x)},${n1(y)}L${at(7.8, 0)}`;
    }
    return {
      wheel: "", slats: "", sails, lattice, spars,
      tower: disc(x, y, 2.5), towerLit: disc(x + LIGHT[0] * 0.35, y + LIGHT[1] * 0.35, 1.85),
      cap: disc(x + LIGHT[0] * 0.1, y + LIGHT[1] * 0.1, 1.55), capLit: disc(x + LIGHT[0] * 0.5, y + LIGHT[1] * 0.5, 0.8), hub: disc(x, y, 0.45),
    };
  }, [mill]);
  return (
    <>
      {/* the shadows of the wheel, the sails and the tower, all away from the light */}
      <Merged className="mill-cast" d={d.wheel} transform={away(1.3)} />
      <Merged className="mill-cast" d={d.sails} transform={away(1.8)} />
      <Merged className="mill-cast" d={d.tower} transform={away(2.2)} />
      <Merged className="mill-wheel" d={d.wheel} />
      <Merged className="mill-slats" d={d.slats} />
      <Merged className="mill-sail" d={d.sails} />
      <Merged className="mill-lattice" d={d.lattice} />
      <Merged className="mill-spar" d={d.spars} />
      <Merged className="mill-tower" d={d.tower} />
      <Merged className="mill-tower-lit" d={d.towerLit} />
      <Merged className="mill-roof" d={d.cap} />
      <Merged className="mill-roof-lit" d={d.capLit} />
      <Merged className="mill-hub" d={d.hub} />
    </>
  );
});
