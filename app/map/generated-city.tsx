import { memo, useMemo, type ReactNode, type SVGProps } from "react";
import type { Box, CityMap, Glyph, Pt } from "../../lib/map-gen";
import { hash2 } from "../../lib/map-gen/noise";
import { LIGHT } from "../../lib/map-style";
import { houseIcon, HOUSE_VARIANTS } from "../../lib/map-style/houses";
import { peakIcon } from "../../lib/map-style/peaks";
import { crownIcon, firIcon } from "../../lib/map-style/trees";
import { tintColors } from "../../lib/schema/tints";
import { CityRivers, CityWater, Gatehouses, LandmarkShape, Merged, Roofs, SquareFurniture, Towers, WallBand, group, landmarkGlyphs, polys } from "./city-ink";
import { Paving } from "./city-paving";
import { CITY_TITLE_SCALE } from "./city-title";
import { Cartouche, CityFrame } from "./frame";
import { GlyphCanvas, type View } from "./glyph-canvas";
import { LifeCanvas } from "./life-canvas";
import { CLOSED, FogLayer, useFog, type ReaderView } from "./fog";
import type { Life } from "../../lib/map-gen/life";
import { cityLifeOf } from "../../lib/map-gen/city-life";
import { curve, Labels, Markers, shapes, Sheet } from "./sheet";
import { Mill, OutskirtsGround } from "./city-outskirts";
import "./relief-sprites";
import "./tree-sprites";
import "./town-sprites";
import "./life-sprites";

const f = (v: number) => Math.round(v * 10) / 10;

type Spot = { x: number; y: number; angle: number };
const round = (list: [number, number][], r: number) => list.map(([x, y]) => ({ x, y, r }));
/** The round towers a gate has either side of its passage, as discs at their places on the sheet. */
const gateDiscs = (gates: Spot[], offset: number, r: number) => gates.flatMap(({ x, y, angle }) => {
  const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
  return [-offset, offset].map((o) => ({ x: x - o * s, y: y + o * c, r }));
});

/** The outskirts' glyphs (made before the city sheet had its own look) drawn with the world's sprites: houses, crowns, firs and peaks. */
const sprite = (g: Glyph): Glyph => {
  const h = hash2(Math.round(g.x * 4), Math.round(g.y * 4), 17);
  switch (g.icon) {
    case "g-house": return { x: g.x, y: g.y, icon: houseIcon(Math.floor(h * HOUSE_VARIANTS)), scale: 1.15 };
    case "g-tree": return { x: g.x, y: g.y, icon: firIcon(Math.floor(h * 10)), scale: g.scale * 0.55 };
    case "g-tree2": return { x: g.x, y: g.y, icon: crownIcon(Math.floor(h * 16)), scale: g.scale * 0.5 };
    case "g-peak": return { x: g.x, y: g.y, icon: peakIcon(Math.floor(h * 16)), scale: g.scale * 0.9 };
    default: return g;
  }
};

/** The suburb's houses are drawn a fifth bigger than they are planned, so that they stand next to the city's poor houses and not under them. */
const SUBURB_HOUSE = 1.2;
const grow = ({ points, ridge, tone }: CityMap["buildings"][number], k: number): CityMap["buildings"][number] => {
  const n = points.length;
  let cx = 0, cy = 0;
  for (const [x, y] of points) { cx += x / n; cy += y / n; }
  const at = ([x, y]: Pt): Pt => [f(cx + (x - cx) * k), f(cy + (y - cy) * k)];
  return { points: points.map(at), ridge: [at(ridge[0]), at(ridge[1])], tone };
};

/** The ground, water, streets and houses: under the glyphs. */
const CityBase = memo(function CityBase({ city, borders }: { city: CityMap; borders: boolean }) {
  const roofs = useMemo(() => [...city.buildings, ...city.outskirts.houses.map((house) => grow(house, SUBURB_HOUSE)), ...(city.outskirts.mill?.body ? [city.outskirts.mill.body] : [])], [city.buildings, city.outskirts]);
  const gardens = useMemo(() => polys(city.gardens), [city.gardens]);
  const plots = useMemo(() => polys(city.outskirts.gardens), [city.outskirts]);
  /** The outlines of the walls, for the rough grass along them. */
  const walls = useMemo(() => [city.wall, ...(city.plan?.outer ? [city.plan.outer.points] : [])], [city.wall, city.plan]);
  const decks = city.bridges.filter(({ scale }) => scale !== undefined) as (Spot & { scale: number })[];
  const roadD = useMemo(() => city.roads.map(({ points, junctionIndex }) => curve.road(points, junctionIndex)), [city.roads]);
  const lanes = useMemo(() => ([2, 1, 0] as const).map((rank) => {
    const own = city.streets.filter((street) => street.rank === rank);
    return { rank, width: own[0]?.width ?? 6, d: own.map(({ points }) => curve.open(points)).join("") };
  }), [city.streets]);
  const squares = useMemo(() => polys(city.squares.map(({ points }) => points)), [city.squares]);
  const mud = useMemo(() => city.districts.filter(({ quarter }) => quarter === "poor").map(({ rings }) => polys(rings)).join(""), [city.districts]);
  /** The ground of ruined districts, and the heaps of fallen stone at the broken ends of their walls. */
  const ruins = useMemo(() => {
    const ground = city.districts.filter(({ ruined }) => ruined).map(({ rings }) => polys(rings)).join("");
    const ruined = new Set(city.districts.filter((d) => d.ruined).map(({ id }) => id));
    const nearWall = ([x, y]: Pt) => {
      let best = Infinity;
      for (let i = 0; i < city.wall.length; i++) {
        const [ax, ay] = city.wall[i], [bx, by] = city.wall[(i + 1) % city.wall.length], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        best = Math.min(best, Math.hypot(x - (ax + dx * t), y - (ay + dy * t)));
      }
      return best;
    };
    let heaps = "", breaks = "";
    for (const wall of city.innerWalls) {
      if (wall.closed || !ruined.has(wall.id) || wall.points.length < 2) continue;
      for (const [end, next] of [[wall.points[0], wall.points[1]], [wall.points[wall.points.length - 1], wall.points[wall.points.length - 2]]] as [Pt, Pt][]) {
        if (nearWall(end) < 10) continue;
        const len = Math.hypot(next[0] - end[0], next[1] - end[1]) || 1, ux = (next[0] - end[0]) / len, uy = (next[1] - end[1]) / len;
        // a heap of fallen stone spilling out from the broken end, and a few ragged strokes across the break
        for (let k = 0; k < 7; k++) {
          const h = hash2(Math.round(end[0] * 3) + k, Math.round(end[1] * 3), 57), g = hash2(Math.round(end[1] * 3) + k, Math.round(end[0] * 3), 58);
          heaps += shapes.disc({ x: 0, y: 0 }, f(end[0] - ux * (1 + k * 1.3) + (h - 0.5) * 5), f(end[1] - uy * (1 + k * 1.3) + (g - 0.5) * 5), 0.9 + 1.2 * h);
        }
        breaks += `M${f(end[0] - uy * 3.4)},${f(end[1] + ux * 3.4)}L${f(end[0] + ux * 1.2)},${f(end[1] + uy * 1.2)}L${f(end[0] + uy * 3.4)},${f(end[1] - ux * 3.4)}`;
      }
    }
    return { ground, heaps, breaks };
  }, [city.districts, city.innerWalls, city.wall]);
  const specks = useMemo(() => ({
    stones: (city.rubble?.stones ?? []).map(([x, y], i) => shapes.disc({ x: 0, y: 0 }, x, y, i % 3 ? 0.55 : 0.8)).join(""),
    weeds: (city.rubble?.weeds ?? []).map(([x, y]) => shapes.disc({ x: 0, y: 0 }, x, y, 0.5)).join(""),
    hedges: polys(city.hedges ?? []),
  }), [city.rubble, city.hedges]);
  const ground = [city.wall, ...city.holes].map((loop) => curve.closed(loop)).join("");
  return (
    <>
      {[0.06, 0.07].map((opacity, index) => <path key={index} className="ht" opacity={opacity} d={city.areas.hill[index]} />)}
      <OutskirtsGround fields={city.fields} outskirts={city.outskirts} walls={walls} />
      {/* the town's ground under the water, so a town without walls, whose outline is a loose oval, never tints the sea */}
      <path className="ground" data-quarter={city.character?.quarter} data-ruined={city.character?.ruined || undefined} fillRule="evenodd" d={ground} />
      <path className="water" d={city.areas.water} />
      {city.areas.lake && <path className="water lake" d={city.areas.lake} />}
      <CityWater shore={city.shore} />
      {!city.water && <CityRivers shore={city.shore} />}
      {roadD.map((d, index) => <g key={index}><path className="st-edge" strokeWidth="8.6" d={d} /><path className="st st-road" strokeWidth="7" d={d} /></g>)}
      <Merged className="pier" d={city.piers.map(({ x, y, angle, scale }) => shapes.box({ x, y, angle }, 0, -3, 30 * (scale ?? 1), 6)).join("")} />
      {/* poor quarters stand on muddy ground */}
      <Merged className="dmud" fillRule="evenodd" d={mud} />
      {/* ruined quarters stand on grey-brown rubble */}
      <Merged className="druin" fillRule="evenodd" d={ruins.ground} />
      {/* water the author chose runs over the ground, through the walls */}
      {city.water && <CityRivers shore={city.shore} />}
      <Merged className="wquay-band" d={city.water?.quays.map((points) => curve.open(points)).join("") ?? ""} />
      <Merged className="wquay" d={city.water?.quays.map((points) => curve.open(points)).join("") ?? ""} />
      {/* the streets: pale paving, edged by the house fronts along them (a kerb stroke under every street cost a third of the frames while panning a big city); the squares over the streets they open out of */}
      <Paving lanes={lanes} streets={city.streets} />
      {borders && city.districts.map(({ id, rings, tint }) => <path key={id} className="dfill" fill={tintColors[tint].fill} fillRule="evenodd" d={polys(rings)} />)}
      <Merged className="square" d={squares} />
      <Merged className="square-stipple" d={squares} />
      <SquareFurniture squares={city.squares} />
      <path className="garden" d={gardens} />
      <Merged className="garden garden-plot" d={plots} />
      {/* the hedged lawns of the rich quarters, under the roofs */}
      <Merged className="city-hedge" d={specks.hedges} />
      <Merged className="city-hedge-lit" d={specks.hedges} transform={`translate(${(LIGHT[0] * 0.45).toFixed(2)} ${(LIGHT[1] * 0.45).toFixed(2)})`} />
      <Roofs buildings={roofs} courtyards={city.courtyards} />
      {city.outskirts.mill && <Mill mill={city.outskirts.mill} />}
      <Merged className="rubble-heap" d={ruins.heaps} />
      <Merged className="rubble-break" d={ruins.breaks} />
      <Merged className="rubble-stone" d={specks.stones} />
      <Merged className="rubble-weed" d={specks.weeds} />
      {borders && city.districts.map(({ id, inner, tint, walled }) => <path key={id} className="dline" data-walled={walled} stroke={tintColors[tint].line} d={polys(inner)} />)}
      <Merged className="pier" d={city.bridges.filter(({ scale }) => scale === undefined).map((bridge) => shapes.box(bridge, -12, -7, 24, 14)).join("")} />
      {/* an inked deck with a parapet along each side and a post at every corner */}
      <Merged className="bdeck" d={decks.map((bridge) => shapes.box(bridge, -12 * bridge.scale, -6, 24 * bridge.scale, 12)).join("")} />
      <Merged className="bpara" d={decks.map((bridge) => shapes.lines(bridge, [[-12 * bridge.scale, -6], [12 * bridge.scale, -6]], [[-12 * bridge.scale, 6], [12 * bridge.scale, 6]])).join("")} />
      <Merged className="bpost" d={decks.map((bridge) => shapes.lines(bridge, [[-12 * bridge.scale, -8], [-12 * bridge.scale, 8]], [[12 * bridge.scale, -8], [12 * bridge.scale, 8]])).join("")} />
    </>
  );
});

/** The walls, gates and landmarks: over the glyphs, under the life. */
const CityTop = memo(function CityTop({ city }: { city: CityMap }) {
  const wall = useMemo(() => curve.closed(city.wall), [city.wall]);
  const gates = useMemo(() => city.gates.filter(({ landmark }) => !landmark), [city.gates]);
  const towers = useMemo(() => [
    ...round(city.towers, 7), ...gateDiscs(gates, 13, 6),
    ...(city.plan?.outer ? [...round(city.plan.outer.towers, 4.5), ...gateDiscs(city.plan.outer.gates, 8.5, 3.4)] : []),
  ], [city, gates]);
  const innerTowers = useMemo(() => city.innerWalls.flatMap(({ towers: t, gates: g }) => [...round(t, 4.5), ...gateDiscs(g, 8.5, 3.5)]), [city.innerWalls]);
  return (
    <>
      {city.walled && city.plan?.wall === "palisade" && <>
        <path className="cpal" d={wall} />
        <path className="cpost" d={wall} />
        <path className="cpost cpost-lit" d={wall} transform="translate(-.5 -.5)" />
        <Gatehouses gates={gates} box={[-4, -8, 8, 16]} />
        <Merged className="cpostcap" d={gates.map((gate) => shapes.disc(gate, 0, -9, 2.6) + shapes.disc(gate, 0, 9, 2.6)).join("")} />
      </>}
      {city.walled && city.plan?.wall !== "palisade" && <>
        {city.plan?.outer && <WallBand d={curve.closed(city.plan.outer.points)} width={4.6} />}
        <WallBand d={wall} width={8} />
        <Gatehouses gates={gates} box={[-7, -11, 14, 22]} />
        {city.plan?.outer && <Gatehouses gates={city.plan.outer.gates} box={[-4, -7, 8, 14]} />}
        <Towers towers={towers} />
      </>}
      {city.landmarks.map((landmark) => <LandmarkShape key={landmark.id} landmark={landmark} />)}
      {city.innerWalls.map(({ points, closed, gates: g }, line) => {
        const d = (closed ? curve.closed : curve.open)(points);
        return (
          <g key={line}>
            <WallBand d={d} width={4.5} light />
            <Gatehouses gates={g} box={[-4, -7, 8, 14]} />
          </g>
        );
      })}
      <Towers towers={innerTowers} />
    </>
  );
});

/** The names: over the walls and the life of the sheet. */
const CityNames = memo(function CityNames({ city, hidden, hideAll }: { city: CityMap; hidden?: ReadonlySet<string>; hideAll?: boolean }) {
  const markers = useMemo(() => hideAll ? [] : hidden?.size ? city.markers.filter(({ id }) => !hidden.has(id)) : city.markers, [city, hidden, hideAll]);
  const labels = useMemo(() => hideAll ? [] : hidden?.size ? city.labels.filter(({ id }) => !hidden.has(id)) : city.labels, [city, hidden, hideAll]);
  return (
    <>
      <Markers markers={markers} ranks={city.ranks} />
      <Labels labels={labels} ranks={city.ranks} />
    </>
  );
});

/** A city as an inked sheet. `children` draw on top, for rings and handles. */
export function GeneratedCity({ city, borders = true, painted = true, view, pixelScale, alive = false, zoom = 1, reader, traveller, title, cartouche, children, ...rest }: {
  city: CityMap; children?: ReactNode;
  /** The city's name, set in a cartouche where `cartouche` says (see `cityCartouche`). */
  title?: string; cartouche?: Box;
  /** The part of the sheet to draw the glyphs over (its units), and the screen px per unit; see `GlyphCanvas`. */
  view?: View; pixelScale?: number;
  /** Draw the districts' tints and borders. */
  borders?: boolean;
  /** The stained paper; off, the sheet is plain (the lab's before and after). */
  painted?: boolean;
  /** The moving life: people, animals and boats (see `LifeCanvas`); `zoom` is the camera's, which says how much of it shows. */
  alive?: boolean; zoom?: number;
  /** The reading map: fog over the whole sheet when nothing in the city has been reached (see fog.tsx). */
  reader?: ReaderView;
  /** The one traveller of a selected character's journey. */
  traveller?: Life | null;
} & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "children">) {
  const layers = useMemo(() => [[...city.glyphs.map(sprite), ...landmarkGlyphs(city.landmarks)].sort((a, b) => a.y - b.y)], [city]);
  const moving = useMemo(() => alive ? cityLifeOf(city) : null, [city, alive]);
  const fog = useFog(city.width, city.height, reader?.holes, reader?.from ?? 0, reader?.chapter ?? 0);
  return (
    <>
      <Sheet width={city.width} height={city.height} plain={!painted} {...rest}><CityBase city={city} borders={borders} /></Sheet>
      <GlyphCanvas layers={layers} width={city.width} height={city.height} view={view} pixelScale={pixelScale} />
      <Sheet width={city.width} height={city.height} paper={false} aria-hidden="true"><CityTop city={city} /></Sheet>
      {moving && pixelScale ? <LifeCanvas life={moving} width={city.width} height={city.height} view={view} pixelScale={pixelScale} zoom={zoom} reveal={reader ? fog.reveal ?? CLOSED : undefined} /> : null}
      {reader && <FogLayer canvas={fog.canvas} />}
      {alive && traveller && pixelScale ? <LifeCanvas life={traveller} width={city.width} height={city.height} view={view} pixelScale={pixelScale} zoom={zoom} /> : null}
      <Sheet width={city.width} height={city.height} paper={false} aria-hidden="true">
        {cartouche && title && !reader?.hideAll && <Cartouche box={cartouche} title={title} scale={CITY_TITLE_SCALE} />}
        <CityNames city={city} hidden={reader?.hidden} hideAll={reader?.hideAll} />
        <CityFrame width={city.width} height={city.height} />
        {children}
      </Sheet>
    </>
  );
}
