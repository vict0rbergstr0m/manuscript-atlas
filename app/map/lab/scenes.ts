import { buildCity, buildWorld, type CityMap, type MapInput, type MapPlace, type World } from "../../../lib/map-gen";
import type { PlaceType } from "../../../lib/schema/place-types";

/**
 * Fixed inputs for the map lab, so a look can be judged on the same ground before and after a change. Places are [type, name, x%, y%, reach%?, parent?].
 */
type Row = [PlaceType, string, number, number, number?, string?];
const slug = (name: string) => name.toLowerCase().replace(/\W+/g, "-");
const input = (seed: number, rows: Row[], extra: Partial<MapInput> = {}): MapInput => ({
  seed, widthKm: 400, ...extra,
  places: rows.map(([type, name, x, y, reach, parentId]): MapPlace => ({ id: slug(name), name, type, x, y, ...(reach ? { reach } : {}), ...(parentId ? { parentId: slug(parentId) } : {}) })),
});

/** A coast along the west, a range of mountains in the north-east, a forest between, and the rivers that come down to the sea. */
export const coastInput = input(41, [
  ["sea", "The Grey Reach", 8, 52, 38], ["mountains", "The Greyspine", 74, 22, 24], ["forest", "The Ashwood", 44, 55, 20], ["hills", "Saddle Hills", 60, 62, 12],
  ["port", "Saltreach", 24, 36], ["town", "Harrowgate", 58, 40], ["village", "Merrow", 38, 72], ["castle", "Highwatch", 80, 40],
], { roads: [{ id: "r1", fromId: "saltreach", toId: "harrowgate" }, { id: "r2", fromId: "harrowgate", toId: "highwatch" }] });

/** A crowded middle country: towns and villages round a lake, marsh to the south, hills and woods between. */
export const countryInput = input(12, [
  ["lake", "Stillmere", 52, 46, 9], ["marsh", "Blackfen", 34, 78, 13], ["hills", "The Barrows", 72, 30, 14], ["hills", "Cold Downs", 20, 28, 12],
  ["forest", "Briar Weald", 82, 68, 14], ["forest", "Old Hollin", 24, 58, 11],
  ["city", "Vell", 40, 38], ["town", "Ashby", 66, 52], ["town", "Corran", 28, 70], ["village", "Merrow", 58, 70], ["village", "Pell", 78, 44],
  ["village", "Dunmoor", 46, 18], ["village", "Quill", 14, 44], ["village", "Thorn End", 88, 22], ["castle", "Highwatch", 60, 24],
], { roads: [{ id: "r1", fromId: "vell", toId: "ashby" }, { id: "r2", fromId: "vell", toId: "corran" }, { id: "r3", fromId: "ashby", toId: "merrow" }, { id: "r4", fromId: "ashby", toId: "pell" }] });

/** A walled city with two districts, a castle, a market and a temple. */
export const cityInput = input(5, [
  ["city", "Collis Regis", 50, 50], ["town", "Farton", 80, 30], ["district", "Old Town", 50, 50, undefined, "Collis Regis"], ["district", "New Town", 49.7, 50.3, undefined, "Collis Regis"],
  ["castle", "The Keep", 50.4, 49.5, undefined, "Collis Regis"], ["market", "Bazaar", 50, 51, undefined, "Collis Regis"], ["temple", "Saint Ode", 49.4, 49.6, undefined, "Collis Regis"],
], { roads: [{ id: "r", fromId: "collis-regis", toId: "farton" }] });
cityInput.places.find(({ id }) => id === "old-town")!.walled = true;
cityInput.places.find(({ id }) => id === "collis-regis")!.population = 12000;

/** The same city with district types: a rich old town and a poor new town, then a ruined old town. */
const typed = (types: Record<string, Partial<MapPlace>>): MapInput => ({ ...cityInput, places: cityInput.places.map((place) => ({ ...place, ...types[place.id] })) });
const richPoorInput = typed({ "old-town": { quarter: "rich" }, "new-town": { quarter: "poor" } });
const ruinedInput = typed({ "old-town": { ruined: true } });

/** The lab's scenes, built when asked for (a world takes a moment). */
export const buildCoast = (): World => buildWorld(coastInput);
export const buildCountry = (): World => buildWorld(countryInput);
export const buildWalledCity = (): CityMap => {
  const city = buildCity(cityInput, "collis-regis");
  if (!city) throw new Error("The lab's city did not build.");
  return city;
};
export const buildTypedCities = (): CityMap[] => [richPoorInput, ruinedInput].map((input) => {
  const city = buildCity(input, "collis-regis");
  if (!city) throw new Error("A typed lab city did not build.");
  return city;
});
