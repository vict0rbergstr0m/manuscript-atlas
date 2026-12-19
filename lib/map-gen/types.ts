import type { Condition } from "../schema/conditions";
import type { MapBlob } from "../schema/map";
import type { Tint } from "../schema/tints";
import type { LandmarkType, PlaceType } from "../schema/place-types";
import type { QuarterKind, SettlementValues } from "../schema/settlement";
import type { Pt } from "./geometry";
import type { ReliefGrid } from "./relief-grid";
import type { CityShore } from "./city-shore";
import type { Shore } from "./shore";
import type { RoadClass } from "./traffic";

export type { RoadClass };

export type { Pt };

/** x, y: 0-100 percent of map width/height (the app's pin coordinates). reach: terrain radius in percent of map width. */
export type MapPlace = SettlementValues & { id: string; name: string; type: PlaceType; parentId?: string; x?: number; y?: number; reach?: number; hidden?: boolean; autoRoads?: boolean; walled?: boolean; /** The wall of the place's district or city runs through its spot. */ onWall?: boolean; /** The colour the author gave a district; automatic when missing. */ tint?: Tint; /** More ground for the place, next to its own spot. */ blobs?: MapBlob[]; /** An unnamed feature: drawn like a place, with no label. */ unnamed?: boolean;
  /** What the text says about where it lies, measured from other places (by `to`, a place ID here). */ conditions?: Condition[] };
/** An extra road between two placed places, by ID. */
/** `roadClass` is the author's choice of how the road is drawn; without it the traffic between the places decides (see traffic.ts). */
export type MapRoad = { id: string; fromId: string; toId: string; roadClass?: RoadClass };
/** `heightKm` is 70% of `widthKm` when missing. y is a percent of the sheet's height, so the sheet's shape follows the two. */
export type MapInput = { seed: number; widthKm: number; heightKm?: number; places: MapPlace[]; roads?: MapRoad[];
  /** Spots (percent) that conditions chose for places that had none; set by the engine, which then treats the places as placed and auto-placed. */ condAuto?: Record<string, { x: number; y: number }> };

/** How one condition of a placed place fares: `ok` is null when its target is not on the map. */
export type ConditionCheck = { placeId: string; index: number; ok: boolean | null; text: string };

export type LogEntry = { level: "rule" | "warn"; text: string; placeId?: string };
/** All angles are degrees. All coordinates in outputs are sheet pixels (1000 wide, 700 high unless the map is shaped differently) unless named percent. */
export type Glyph = { x: number; y: number; icon: string; scale: number; angle?: number };
/** `icon` names the glyph a house spot is drawn with (a roof, a church, a quay); a plain `g-house` when missing. */
export type Spot = { x: number; y: number; angle: number; scale?: number; icon?: string };
/** A patch of farmland: four corners, a tone of the field palette (0-3) and the turn of its furrows in degrees. */
export type Field = { points: [Pt, Pt, Pt, Pt]; tone: number; angle: number };
/** A field of a city's open land: a quad, a tone of the field palette (0 stubble, 1 crop, 2 plough, 3 young green) and the turn of its furrows in degrees. A strip of an open field is long and narrow, running out from a road; `far` marks the larger, more ragged patches further out, where beasts graze. */
export type CityField = { points: Pt[]; tone: number; angle: number; far?: true; /** How far out and so how pale a far field is: 0 near, 2 faint. */ fade?: 0 | 1 | 2; /** A meadow: green, with no furrows. */ meadow?: true };
/**
 * What lies outside a city's walls beside the roads out of its gates: the houses strung along them (roofs like the city's, `tone` an index of `ROOFS`),
 * the kitchen gardens behind them, the hedgerows round groups of strips, plots and gardens (open lines, thin), orchards (a hedged plot and the discs of its trees),
 * one mill, the stretches of road the houses stand along, and where farmers work.
 */
export type Outskirts = {
  houses: { points: Pt[]; ridge: [Pt, Pt]; tone: number }[];
  gardens: Pt[][];
  hedges: Pt[][];
  orchards: { plot: Pt[]; trees: Pt[] }[];
  /** The trees of the little copses that stand between groups of fields. */
  copses: Pt[];
  /** A windmill on a rise (`angle` turns its sails) or a watermill on a river bank (its `body` roof and the `wheel` on the water side). */
  mill?: { kind: "wind" | "water"; x: number; y: number; angle: number; body?: { points: Pt[]; ridge: [Pt, Pt]; tone: number }; wheel?: Pt[] };
  roads: Pt[][];
  farms: { x: number; y: number; rx: number; ry: number }[];
};
export type SettlementInfo = {
  population: number; density: number; targetAreaKm2: number; areaKm2: number;
  outline: Pt[]; holes: Pt[][];
  /** The outline drawn at least as big as a symbol of the settlement needs: where its houses, wall and fields are (set once the world is built). */
  ring?: Pt[];
};
export type Line = { points: Pt[]; width: number };
export type Coast = { points: Pt[]; closed: boolean };
/** `box`: half the side of an invisible square the marker takes up, for places drawn as an area, so a label sits beside the area. With a box and no icon nothing else shows. */
export type Marker = { id: string; x: number; y: number; icon: string; scale: number; auto?: boolean; box?: number };
export type Label = { id: string; text: string; x: number; y: number; kind: "sea" | "terrain" | "city" | "settlement" | "inner" | "district" | "gate" | "realm" | "region"; size?: number; warn?: boolean;
  /** Labels of places drawn as an icon: where the icon stands. The canvas sets such a label beside the glyph, in the first free spot, or hides it; `x` and `y` are only its first spot. */
  at?: Pt;
  /** A city's extent (x0, y0, x1, y1) in place of its icon: the name sits outside it. */
  around?: [number, number, number, number];
  /** Other places for an area's name (terrain, realm), after `x` and `y`. */
  alt?: Pt[];
  /** The name of an area, or of a place drawn without an icon (a landmark): `x` and `y` are the spot centred on it, `alt` others inside it, and `room` the distance from the spot to its edge, so that the bigger ones are placed first. */
  room?: number;
  /** `x`, `y` and `alt` are the middle of the text, not its baseline: the name sits centred on the point at any zoom. */
  mid?: boolean;
  /** An area's name is set along its long axis: degrees from the x axis (y down), within a quarter turn either way, so the text never reads upside down. Absent: straight. */
  tilt?: number;
  /** What the place is (a forest, a village), for the stylesheet's ink and size. */
  sub?: string; };

/** The land a realm or region claims: `d` is the cells' path for the tint, `area` is in sheet px squared. */
export type Territory = { id: string; kind: "realm" | "region"; d: string; color: string; area: number; members: number };
export type Border = { points: Pt[]; kind: "realm" | "region" };

export type World = {
  width: number; height: number;
  settlements: Record<string, SettlementInfo>;
  /** `shade`: cells in the shadow side (dark) and the lit side (light) of the ground, more strongly with each entry. */
  areas: { shade: { dark: string[]; light: string[] }; forest: string; forestHeart: string; marsh: string; water: string };
  /** The ground sampled onto a grid (height, forest and marsh weight), for the painted base; same object while the ground is unchanged. */
  relief: ReliefGrid;
  /** The ridge line of each range, under its peaks. */
  ridges: Pt[][];
  coast: Coast[];
  rivers: Line[];
  /** The water as it is inked: ripples, the hand-drawn coast and the rivers as ribbons; same object while the ground is unchanged. */
  shore: Shore;
  /** `roadId` is the ID of the road the author drew, for roads that came from one. `class` and `flow` say how much traffic it carries (see traffic.ts). */
  roads: { points: Pt[]; fromId: string; toId: string; km: number; roadId?: string; junctionIndex?: number; class: RoadClass; flow: number }[];
  /** A bridge's `scale` follows the class of its road. */
  bridges: Spot[];
  /** `points` is the settlement's own outline; the wall itself runs round its `ring` (see `settlements`), with round `towers` and a gap at each of the `gates` where a road crosses it. */
  walls: { placeId: string; kind: "wall" | "palisade"; points: Pt[]; scale?: number; towers: Pt[]; gates: Pt[] }[];
  /** The ground outside each settlement that is farmed. */
  fields: Field[];
  houses: Spot[];
  territories: Territory[];
  borders: Border[];
  glyphs: Glyph[];
  markers: Marker[];
  labels: Label[];
  /** How much detail each place needs before its label and marker show: 0 first; see detail.ts. */ ranks: Record<string, number>;
  /** Spots chosen for places that had none, in percent. */
  autoPlaced: Record<string, { x: number; y: number }>;
  conditionChecks: ConditionCheck[];
  log: LogEntry[];
};

/** A castle, temple, market, harbour, park or gate of a city, drawn as buildings or ground. `angle` is where it faces (degrees): a castle's gatehouse, a temple's front, a harbour's water, a gate's outside. */
export type Landmark = {
  id: string; kind: LandmarkType; x: number; y: number; r: number; angle: number;
  /** The ground it claims: a convex polygon that blocks, lots and streets keep out of. */
  area: Pt[];
  /** Cleared ground: a bailey, a square, a lawn, a quay. */
  ground: Pt[][];
  walls: Pt[][];
  buildings: { kind: "keep" | "hall" | "stall" | "gatehouse" | "pier" | "passage"; points: Pt[] }[];
  towers: { x: number; y: number; r: number }[];
  lines: { kind: "causeway" | "quay" | "path" | "kerb" | "hedge" | "cross"; points: Pt[]; closed?: boolean }[];
  /** Green ground: a churchyard's lawn. */
  lawn?: Pt[][];
  /** Tiny grave marks of a churchyard, and the crates and barrels of a quay: each kind is drawn as one path. */
  graves?: Pt[];
  crates?: Pt[];
  dots: { kind: "well" | "pond"; x: number; y: number; r: number }[];
  trees: Glyph[];
};

export type CityMap = {
  width: number; height: number;
  /** The world point (percent) the view is centred on, and its zoom; see toCity and toWorld. */
  center: { x: number; y: number }; zoom: number;
  /** The world sheet's height over the city sheet's, which turns a world y distance into a city one. */ ky: number;
  /** `lake`: a lake the author asked for, drawn in its own colour. */
  areas: { hill: string[]; water: string; lake?: string };
  fields: CityField[];
  outskirts: Outskirts;
  coast: Coast[];
  rivers: Line[];
  /** The water as it is inked: coast, ripples, glaze and river ribbons (see city-shore.ts). */
  shore: CityShore;
  roads: { points: Pt[]; fromId: string; toId: string; junctionIndex?: number }[];
  /** A pier's `scale` stretches it. */
  piers: Spot[];
  /** Set only when the author chose water for the city: a river, a coast or a lake, with the quay lines along its banks. */
  water?: { mode: "river" | "coast" | "lake"; quays: Pt[][] };
  /** The wall outline; drawn only when walled, but always the ground the blocks fill. */
  wall: Pt[]; holes: Pt[][]; walled: boolean; towers: Pt[];
  /** The wall that separates each walled district from the rest of the city: lines that end on the city wall, or a closed loop when the district does not touch it, with gates where main streets cross and towers between. */
  innerWalls: { id: string; points: Pt[]; closed: boolean; gates: Spot[]; towers: Pt[] }[];
  /** What the author chose, set only when the city is not drawn as today: street layout, the turn of a grid, ring streets, a palisade or a second wall outside the first. */
  plan?: { streets?: "grid" | "radial" | "mixed"; angle?: number; rings?: Pt[][]; wall?: "palisade" | "double"; outer?: { points: Pt[]; towers: Pt[]; gates: Spot[] } };
  /** The ground of each district, for its tint and border, parents before the districts inside them: closed rings (to be filled even-odd), the same rings moved inward for the border, and the colour, `auto` unless the author chose it. */
  districts: { id: string; rings: Pt[][]; inner: Pt[][]; tint: Tint; auto?: true; walled?: true; /** What the quarter is like, resolved from the district, the districts round it and the city. */ quarter?: QuarterKind; ruined?: true }[];
  /** What the city as a whole is like: districts that say nothing of their own follow it. */
  character?: { quarter: QuarterKind; ruined: boolean };
  /** Specks of grey rubble and green weed on the lots and walls of ruined ground, and the hedge lines round rich gardens and yards. */
  rubble?: { stones: Pt[]; weeds: Pt[] };
  hedges?: Pt[][];
  /** Open ground left as garden. */
  gardens: Pt[][];
  /** The ground between the streets: each block's outline, drawn back from the middle of the streets round it. */
  blocks: Pt[][];
  /** Every street: a line, its `rank` (0 a main street from a gate to the market, 1 a side street, 2 a lane) and its width in sheet px. */
  streets: { points: Pt[]; rank: 0 | 1 | 2; width: number }[];
  /** The squares: the market where the main streets meet, a small one inside each gate, and one before each temple. */
  squares: { kind: "market" | "gate" | "forecourt" | "junction"; points: Pt[];
    /** The id of the landmark a forecourt stands before. */ of?: string;
    /** A market's stalls (quads) and hall, the pillars of the hall, and the cross, well or tree at the middle of a square. */
    stalls?: Pt[][]; hall?: Pt[]; pillars?: Pt[]; centre?: { kind: "cross" | "well" | "tree"; x: number; y: number; r: number } }[];
  /** The houses cut from the blocks: a row along each street's front, shoulder to shoulder, or a few whole ones in a small block. `ridge` is a chord of the outline along its long axis, which splits the roof into its two slopes; `tone` is the kind of roof (an index of the quarter's roofs, see lib/map-style/roofs.ts). */
  buildings: { points: Pt[]; ridge: [Pt, Pt]; tone: number }[];
  /** The yards the rings of houses stand round. */
  courtyards: Pt[][];
  gates: { x: number; y: number; angle: number; toId: string; street?: Pt[]; /** The ID of the gate landmark that stands here: drawn bigger. */ landmark?: string }[];
  /** Castles, temples, markets, harbours, parks and gates, in the order they are drawn. */
  landmarks: Landmark[];
  /** A bridge's `scale` stretches its deck over the water; set for the ones the author's water made. */
  bridges: Spot[];
  glyphs: Glyph[];
  markers: Marker[];
  labels: Label[];
  /** Stable city-view spots for inner places that have no stored position. */
  autoPlaced: Record<string, { x: number; y: number }>;
  ranks: Record<string, number>;
  log: LogEntry[];
};
