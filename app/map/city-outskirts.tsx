import { memo, useMemo } from "react";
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

export const OutskirtsGround = memo(function OutskirtsGround({ fields, outskirts }: { fields: CityField[]; outskirts: Outskirts }) {
  const drawn = useMemo(() => {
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
  return (
    <>
      {drawn.tones.map((d, tone) => <Merged key={tone} className="out-fill" data-tone={Math.floor(tone / 3)} data-fade={tone % 3} d={d} />)}
      <Merged className="out-plot" d={drawn.plots} />
      <Merged className="out-furrow" d={drawn.furrow} />
      <Merged className="out-hedge" d={drawn.hedges} />
      <Merged className="out-tree-shade" d={drawn.shade} />
      <Merged className="out-tree" d={drawn.crowns} />
      <Merged className="out-tree-lit" d={drawn.lit} />
    </>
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
