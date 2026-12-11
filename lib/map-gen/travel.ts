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

/** A scale-bar length: the largest 1, 2 or 5 times a power of ten that fits in about 150 sheet pixels. */
export function scaleBar(widthKm: number) {
  const limit = Math.max(widthKm, 1) * 0.15, mag = 10 ** Math.floor(Math.log10(limit));
  const km = [5, 2, 1].map((m) => m * mag).find((v) => v <= limit) ?? mag;
  return { km, px: (km / widthKm) * 1000 };
}
