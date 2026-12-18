import { createHash } from "node:crypto";
import type { MapInput, MapPlace } from "../lib/map-gen";
import type { PlaceType } from "../lib/schema/place-types";

const slug = (s: string) => s.toLowerCase().replace(/\W+/g, "-");
const SAMPLE: [PlaceType, string, number, number, number?, string?][] = [
  ["sea", "Grey Reach", 40, 430, 320], ["port", "Saltreach", 335, 300], ["marsh", "Blackfen", 330, 565, 85],
  ["forest", "The Ashwood", 470, 200, 125], ["mountains", "The Greyspine", 790, 150, 165], ["hills", "Saddle Hills", 625, 305, 90],
  ["lake", "Stillmere", 765, 470, 55], ["forest", "Briar Weald", 885, 575, 95], ["city", "Vell", 520, 430],
  ["district", "Northern slum", 515, 390, undefined, "Vell"], ["inn", "The Lantern", 553, 450, undefined, "Vell"],
  ["district", "Temple quarter", 488, 458, undefined, "Vell"], ["town", "Harrowgate", 860, 330], ["village", "Merrow", 640, 595],
  ["castle", "Highwatch", 700, 92], ["inn", "The Drowned Rat", 395, 482],
];
export const sample = (seed = 7, widthKm = 400): MapInput => ({
  seed, widthKm,
  places: SAMPLE.map(([type, name, x, y, r, parent]): MapPlace => ({
    id: slug(name), name, type, x: x / 10, y: y / 7, ...(r ? { reach: r / 10 } : {}), ...(parent ? { parentId: slug(parent) } : {}),
  })),
});
export const townInput = (seed: number): MapInput => ({ seed, widthKm: 400, places: [
  { id: "city", name: "Collis Regis", type: "city", x: 50, y: 50 }, { id: "far", name: "Farton", type: "town", x: 80, y: 30 },
  { id: "old", name: "Old Town", type: "district", parentId: "city", walled: true, conditions: [{ to: "city", direction: "e" }] },
  { id: "new", name: "New Town", type: "district", parentId: "city", conditions: [{ to: "city", direction: "w" }] },
], roads: [{ id: "r", fromId: "city", toId: "far" }] } as MapInput);
/** A short digest of a map, to tell whether it changed. */
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
/** A map without its district tints (drawn from the same cells but not part of the plan) and its labels, which are placed by where the ground is widest and so change with how names are laid out, not with the map. */
/** The world's sampled ground (`relief`) is painted from, not drawn, and its inked water (`shore`) is made from the coast, so they are left out too. */
/** The houses cut from the blocks, and the city sheet's inked water, are made from the plan and not part of it, so they are left out as well (they have their own tests). */
export const unlabelled = <T extends { labels: unknown }>({ labels: _labels, districts: _districts, relief: _relief, shore: _shore, buildings: _buildings, courtyards: _courtyards, ...rest }: T & { districts?: unknown; relief?: unknown; shore?: unknown; buildings?: unknown; courtyards?: unknown }) => rest;
export const baselineInputs: [string, MapInput, string][] = [
  ["vell", sample(), "vell"], ["harrowgate", sample(), "harrowgate"], ["saltreach", sample(), "saltreach"], ["highwatch", sample(), "highwatch"],
  ["collis3", townInput(3), "city"], ["collis5", townInput(5), "city"],
];
