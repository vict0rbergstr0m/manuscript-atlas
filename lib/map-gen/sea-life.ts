import type { Glyph, Label, World } from "./types";
import { labelWidth } from "./labels";
import { hash2 } from "./noise";
import { lakeAt, shoreAt, SHORE_RANGE } from "./shore";
import type { Pt } from "./geometry";

/**
 * What goes on the open sea and where the title goes: the ships and creatures (as glyphs, laid out apart from the world's own so a toggle does not
 * rebuild the world), the corner the cartouche stands in, and the point the rhumb lines radiate from. All of it is worked out from the ground and
 * the map's seed, so it holds still while places are edited, and only moves when what it avoids does.
 */

export type Box = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const grow = (box: Box, by: number): Box => ({ x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by });

/** How far the frame reaches in from the sheet's edge, in sheet px; nothing is placed under it. */
export const FRAME_INSET = 14;

/** The room a label takes on the sheet, roughly (font size x 0.55 an em a character). A name set on an axis takes the box that bounds it turned. */
export function labelBox(label: Label): Box {
  const w = labelWidth(label), h = (label.size ?? 16) * 1.1, tilt = ((label.tilt ?? 0) * Math.PI) / 180;
  const bw = Math.abs(w * Math.cos(tilt)) + Math.abs(h * Math.sin(tilt)), bh = Math.abs(w * Math.sin(tilt)) + Math.abs(h * Math.cos(tilt));
  // A name beside an icon starts at its first spot (a settlement's runs to the right); an area's is centred on its spot.
  const start = label.kind === "settlement" ? label.x : label.x - bw / 2;
  const top = label.mid || label.tilt ? label.y - bh / 2 : label.y - h * 0.8;
  return { x0: start, y0: top, x1: start + bw, y1: top + bh };
}

/** The open sea: where the ground is water, at least `far` px from any shore, and not a lake. Sampled `step` px apart. */
function openSea(world: World, far: number, step: number) {
  const cells: Pt[] = [], g = world.relief;
  for (let y = step / 2; y < world.height; y += step) for (let x = step / 2; x < world.width; x += step) {
    if (shoreAt(g, x, y) > far && !lakeAt(g, x, y)) cells.push([x, y]);
  }
  return cells;
}

/** How far from any shore a ship or creature keeps; the shore field stops at `SHORE_RANGE`, which is further than this. */
export const OPEN_SEA = 50;
const SAMPLE = 10;

/** The sprites a sea creature can be: ships first. The names match `app/map/sea-sprites.ts`. */
export const SHIPS = ["g-ship1", "g-ship2", "g-ship3"] as const;
export const SERPENTS = ["g-serpent1", "g-serpent2"] as const;
export const WHALE = "g-whale";
/** A sprite's reach and the room it takes (sheet px, half the side), at scale 1. */
const ROOM: Record<string, number> = { "g-ship1": 20, "g-ship2": 26, "g-ship3": 31, "g-serpent1": 24, "g-serpent2": 24, "g-whale": 26 };

/**
 * The ships and the sea creatures: one ship for about every 150,000 px² of open sea (one at least, four at most), and now and then a serpent or a
 * whale (two creatures at most). Each stands in open sea, clear of `avoid` (the names, the cartouche) and of the others, and of the sheet's edge.
 * The same ground and seed always give the same sea.
 */
export function seaLife(world: World, avoid: readonly Box[]): Glyph[] {
  const cells = openSea(world, OPEN_SEA, SAMPLE), area = cells.length * SAMPLE * SAMPLE;
  if (area < 12000) return [];
  const seed = world.relief.seed | 0;
  const ships = Math.max(1, Math.min(4, Math.ceil(area / 150000)));
  const kinds: string[] = [];
  for (let i = 0; i < ships; i++) kinds.push(SHIPS[Math.floor(hash2(i, 1, seed) * SHIPS.length)]);
  // A creature is rare: a serpent if the sea is wide enough and the seed says so, and a whale after it.
  let monsters = 0;
  if (area >= 60000 && hash2(2, 3, seed) < 0.6) { kinds.push(SERPENTS[Math.floor(hash2(3, 3, seed) * SERPENTS.length)]); monsters++; }
  if (area >= 40000 && hash2(4, 5, seed) < 0.5 && monsters < 2) kinds.push(WHALE);
  // Spots are tried in an order the seed fixes, so a label that is moved only moves what stood under it.
  const order = cells.map((cell) => ({ cell, key: hash2(Math.round(cell[0]), Math.round(cell[1]), seed + 101) })).sort((a, b) => a.key - b.key || a.cell[0] - b.cell[0]);
  const keepOut = avoid.map((box) => grow(box, 8));
  const placed: Glyph[] = [];
  kinds.forEach((icon, n) => {
    const scale = Math.round((1.05 + hash2(n, 7, seed) * 0.4) * 100) / 100, room = ROOM[icon] * scale;
    for (const { cell: [x, y] } of order) {
      const box: Box = { x0: x - room, y0: y - room * 0.8, x1: x + room, y1: y + room * 0.8 };
      if (box.x0 < FRAME_INSET + 12 || box.y0 < FRAME_INSET + 12 || box.x1 > world.width - FRAME_INSET - 12 || box.y1 > world.height - FRAME_INSET - 12) continue;
      if (keepOut.some((other) => overlaps(box, other))) continue;
      // Far enough from the others that they do not crowd, and that two never overlap.
      if (placed.some((other) => Math.hypot(other.x - x, other.y - y) < 120)) continue;
      // The whole footprint is sea, not only the middle.
      if (shoreAt(world.relief, box.x0, y) < OPEN_SEA * 0.5 || shoreAt(world.relief, box.x1, y) < OPEN_SEA * 0.5) continue;
      placed.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, icon, scale });
      return;
    }
  });
  return placed.sort((a, b) => a.y - b.y);
}

/** The middle of the sea furthest from every shore, where the rhumb lines meet; none when the map has no sea wide enough. */
export function rhumbOrigin(world: World): Pt | null {
  const g = world.relief;
  let best: Pt | null = null, deepest = 0;
  for (let y = SAMPLE; y < world.height; y += SAMPLE) for (let x = SAMPLE; x < world.width; x += SAMPLE) {
    const d = shoreAt(g, x, y);
    if (d > deepest + 1e-6 && !lakeAt(g, x, y)) { deepest = d; best = [x, y]; }
  }
  return deepest >= SHORE_RANGE * 0.6 ? best : null;
}

/** The title's lines: one unless it is long, then two split at the space nearest the middle. */
export function titleLines(title: string): string[] {
  const text = title.trim().replace(/\s+/g, " ");
  if (text.length <= 17 || !text.includes(" ")) return [text];
  const spaces = [...text].flatMap((c, i) => c === " " ? [i] : []);
  const cut = spaces.reduce((best, i) => Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2) ? i : best);
  return [text.slice(0, cut), text.slice(cut + 1)];
}

/** The cartouche's size on the sheet: a title of one line or two, with the ribbon's ends. */
export const cartoucheSize = (lines: number) => ({ w: 268, h: lines > 1 ? 92 : 74 });

export type Corner = "br" | "bl" | "tr" | "tl";
/** In the order they win a tie: the sea corner at the foot of the sheet first. */
const CORNERS: Corner[] = ["br", "bl", "tr", "tl"];
/** Where the cartouche stands from the sheet's edge. */
const EDGE = FRAME_INSET + 14;

/**
 * The corner the cartouche goes in: the one with the least under it. A name or a marker under it costs most, then land, then the trees and peaks
 * (the glyphs the world already has); the foot of the sheet wins a tie. Same world, same title: same corner.
 */
export function cartouchePlace(world: World, lines: number): { corner: Corner; box: Box } {
  const { w, h } = cartoucheSize(lines);
  const names = world.labels.map(labelBox);
  const g = world.relief;
  const boxAt = (corner: Corner): Box => {
    const x0 = corner.endsWith("l") ? EDGE : world.width - EDGE - w, y0 = corner.startsWith("t") ? EDGE : world.height - EDGE - h;
    return { x0, y0, x1: x0 + w, y1: y0 + h };
  };
  let best = { corner: CORNERS[0], box: boxAt(CORNERS[0]), cost: Infinity };
  CORNERS.forEach((corner, order) => {
    const box = boxAt(corner), room = grow(box, 6);
    let cost = order * 6;
    for (const name of names) if (overlaps(room, name)) cost += 40;
    for (const marker of world.markers) if (marker.x >= room.x0 - 8 && marker.x <= room.x1 + 8 && marker.y >= room.y0 - 8 && marker.y <= room.y1 + 8) cost += 40;
    for (const glyph of world.glyphs) if (glyph.x >= room.x0 && glyph.x <= room.x1 && glyph.y >= room.y0 && glyph.y <= room.y1) cost += 1.5;
    let land = 0, taken = 0;
    for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) {
      const x = box.x0 + ((i + 0.5) / 12) * w, y = box.y0 + ((j + 0.5) / 6) * h;
      taken++;
      if (shoreAt(g, x, y) < 0 && !lakeAt(g, x, y)) land++;
    }
    cost += (land / taken) * 70;
    if (cost < best.cost - 1e-9) best = { corner, box, cost };
  });
  return { corner: best.corner, box: best.box };
}

/** The ends of the rhumb lines: from `origin` to where each of the 16 winds meets the edge of the sheet (inside the frame). */
export function rhumbLines(origin: Pt, width: number, height: number): [Pt, Pt][] {
  const [ox, oy] = origin, lines: [Pt, Pt][] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8, dx = Math.sin(a), dy = -Math.cos(a);
    // The distance along the ray to each edge it heads for.
    const tx = Math.abs(dx) < 1e-9 ? Infinity : ((dx > 0 ? width - FRAME_INSET : FRAME_INSET) - ox) / dx;
    const ty = Math.abs(dy) < 1e-9 ? Infinity : ((dy > 0 ? height - FRAME_INSET : FRAME_INSET) - oy) / dy;
    const t = Math.min(tx, ty);
    lines.push([[Math.round(ox * 10) / 10, Math.round(oy * 10) / 10], [Math.round((ox + dx * t) * 10) / 10, Math.round((oy + dy * t) * 10) / 10]]);
  }
  return lines;
}
