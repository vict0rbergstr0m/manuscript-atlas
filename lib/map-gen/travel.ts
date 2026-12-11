/** Real distances: how far each way of travelling goes in a day. */

export const kmPerDay = { foot: 30, horse: 60, cart: 40, ship: 150 } as const;
export type TravelMode = keyof typeof kmPerDay;

export const travelDays = (km: number, mode: TravelMode) => km / kmPerDay[mode];

/** Whole and half days as people say them: 3, 1½, ½. */
export function dayCount(days: number) {
  const h = Math.max(0.5, Math.round(days * 2) / 2), whole = Math.floor(h);
  return whole ? `${whole}${h > whole ? "½" : ""}` : "½";
}

const plural = (days: number) => (Math.max(0.5, Math.round(days * 2) / 2) === 1 ? "day" : "days");
export const daysPhrase = (days: number) => `${dayCount(days)} ${plural(days)}`;

/** The largest 1, 2 or 5 times a power of ten (…, 100, 50, 20, 10, 5, 2, 1, 0.5, …) that is at most `max`. */
export function roundLength(max: number) {
  if (!(max > 0) || !isFinite(max)) return 1;
  const mag = 10 ** Math.floor(Math.log10(max));
  return [5, 2, 1].map((m) => m * mag).find((v) => v <= max * (1 + 1e-9)) ?? mag;
}

/** A scale bar about `target` screen px long, where one screen pixel covers `kmPerPx` km. Under 1 km it reads in metres. */
export function scaleBar(kmPerPx: number, target = 140) {
  const km = roundLength(kmPerPx * target);
  return { km, label: km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`, px: km / kmPerPx };
}
