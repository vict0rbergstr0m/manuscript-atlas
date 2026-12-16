import { useEffect, useRef, useState } from "react";

/** How long a marker that leaves the map takes to shrink away before it is removed. Keep in step with `.map-marker[data-exiting]` in globals.css. */
export const EXIT_MS = 300;

/** Where a marker stood: its place in percent of the sheet, and its offset from it in px. */
export type Spot = { x: number; y: number; offsetX: number; offsetY: number };
/** A thing to show, by a key that stays the same for as long as it is the same marker. */
export type Item<V> = { key: string; value: V; spot?: Spot };
export type Entry<V> = {
  key: string; value: V;
  /** No longer wanted, but kept while it shrinks away; it was last shown as `value`. */
  exiting: boolean;
  /** Came on after the first show, so it grows in rather than being there already. */
  fresh: boolean;
  /** For a fresh entry that was shown before: where it stood last, to travel from. */
  from?: Spot;
};
export type Tracked<V> = { entries: Entry<V>[]; seen: Record<string, Spot> };

const remember = (seen: Record<string, Spot>, items: Item<unknown>[]) => {
  const next = { ...seen };
  for (const { key, spot } of items) if (spot) next[key] = spot;
  return next;
};

/** The first show: everything is simply there, with no entrance. */
export const startTracking = <V>(items: Item<V>[]): Tracked<V> => ({
  entries: items.map(({ key, value }) => ({ key, value, exiting: false, fresh: false })),
  seen: remember({}, items),
});

/** Brings the entries in line with the new items: what stays keeps its entry (so its element, and any move under way, carries on), what is new enters from the spot it last stood at, and what is gone is kept to leave. */
export function reconcile<V>(previous: Tracked<V>, items: Item<V>[]): Tracked<V> {
  const before = new Map(previous.entries.map((entry) => [entry.key, entry]));
  const wanted = new Map(items.map((item) => [item.key, item]));
  // Entries keep their order, new ones go last: moving an element in the page cancels its transitions, so a reordered marker would jump.
  // What is drawn over what comes from each marker's z-index, not from this order.
  const entries: Entry<V>[] = previous.entries.map((entry) => {
    const item = wanted.get(entry.key);
    return item ? { ...entry, value: item.value, exiting: false } : entry.exiting ? entry : { ...entry, exiting: true };
  });
  for (const { key, value } of items) if (!before.has(key)) entries.push({ key, value, exiting: false, fresh: true, from: previous.seen[key] });
  return { entries, seen: remember(previous.seen, items) };
}

/** Drops an entry once it has finished leaving; one that came back meanwhile stays. */
export const leave = <V>(tracked: Tracked<V>, key: string): Tracked<V> =>
  tracked.entries.some((entry) => entry.key === key && entry.exiting) ? { ...tracked, entries: tracked.entries.filter((entry) => entry.key !== key || !entry.exiting) } : tracked;

/** The entries to render for `items`, which must keep its identity until it changes; a leaver is removed after `EXIT_MS`. */
export function useTracked<V>(items: Item<V>[]) {
  const [tracked, setTracked] = useState(() => startTracking(items));
  const [source, setSource] = useState(items);
  let current = tracked;
  // Worked out while rendering, so the entry that leaves is never missing from a frame.
  if (source !== items) { current = reconcile(tracked, items); setSource(items); setTracked(current); }
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const leaving = new Set(current.entries.filter((entry) => entry.exiting).map((entry) => entry.key));
    for (const [key, timer] of timers.current) if (!leaving.has(key)) { clearTimeout(timer); timers.current.delete(key); }
    for (const key of leaving) {
      if (timers.current.has(key)) continue;
      timers.current.set(key, setTimeout(() => { timers.current.delete(key); setTracked((now) => leave(now, key)); }, EXIT_MS));
    }
  }, [current]);
  useEffect(() => { const held = timers.current; return () => { held.forEach(clearTimeout); held.clear(); }; }, []);
  return current.entries;
}
