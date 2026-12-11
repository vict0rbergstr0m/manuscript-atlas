import type { PlaceType } from "../schema/place-types";
import type { Pt } from "./geometry";

export type { Pt };

/** x, y: 0-100 percent of map width/height (the app's pin coordinates). reach: terrain radius in percent of map width. */
export type MapPlace = { id: string; name: string; type: PlaceType; parentId?: string; x?: number; y?: number; reach?: number };
export type MapInput = { seed: number; widthKm: number; places: MapPlace[] };

export type LogEntry = { level: "rule" | "warn"; text: string };
/** All angles are degrees. All coordinates in outputs are sheet pixels (1000 x 700) unless named percent. */
export type Glyph = { x: number; y: number; icon: string; scale: number; angle?: number };
export type Spot = { x: number; y: number; angle: number };
export type Line = { points: Pt[]; width: number };
export type Coast = { points: Pt[]; closed: boolean };
export type Marker = { id: string; x: number; y: number; icon: string; scale: number };
export type Label = { id: string; text: string; x: number; y: number; kind: "sea" | "terrain" | "city" | "settlement" | "inner" | "district" | "gate" | "realm" | "region"; size?: number; warn?: boolean };

/** The land a realm or region claims: `d` is the cells' path for the tint, `area` is in sheet px squared. */
export type Territory = { id: string; kind: "realm" | "region"; d: string; color: string; area: number; members: number };
export type Border = { points: Pt[]; kind: "realm" | "region" };

export type World = {
  width: number; height: number;
  areas: { hill: string[]; forest: string; marsh: string; water: string };
  coast: Coast[];
  rivers: Line[];
  roads: { points: Pt[]; fromId: string; toId: string; km: number }[];
  bridges: Spot[];
  walls: { placeId: string; kind: "wall" | "palisade"; points: Pt[] }[];
  houses: Spot[];
  territories: Territory[];
  borders: Border[];
  glyphs: Glyph[];
  markers: Marker[];
  labels: Label[];
  /** Spots chosen for places that had none, in percent. */
  autoPlaced: Record<string, { x: number; y: number }>;
  log: LogEntry[];
};

export type CityMap = {
  width: number; height: number;
  /** The world point (percent) the view is centred on, and its zoom; see toCity and toWorld. */
  center: { x: number; y: number }; zoom: number;
  areas: { hill: string[]; water: string };
  fields: { points: Pt[]; pattern: number }[];
  coast: Coast[];
  rivers: Line[];
  roads: { points: Pt[]; fromId: string; toId: string }[];
  piers: Spot[];
  /** The wall outline; drawn only when walled, but always the ground the blocks fill. */
  wall: Pt[]; walled: boolean; towers: Pt[];
  gardens: Pt[][]; blocks: Pt[][];
  /** Short strokes from a block's middle to its edges. */
  lots: [Pt, Pt][];
  gates: { x: number; y: number; angle: number; toId: string; street?: Pt[] }[];
  bridges: Spot[];
  glyphs: Glyph[];
  markers: Marker[];
  labels: Label[];
  log: LogEntry[];
};
