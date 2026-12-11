/** Story days and periods: how they are ordered, named, and moved by the author's changes. Pure. */
import { timeOfDayLabels, timesOfDay, type AuthorTimeline } from "./story";

type Dated = {
  id: string; storyOrder?: number; storyDay?: number; storyPeriod?: string;
  timeOfDay?: (typeof timesOfDay)[number]; approximate?: boolean;
};

/**
 * Where each scene sits within its day: its time of day, or, when it has none, that of the scene before it
 * in story order.
 */
export function timeRanks(scenes: Dated[]) {
  const ranks = new Map<string, number>();
  const last = new Map<number, number>();
  for (const scene of [...scenes].sort((a, b) => (a.storyOrder ?? 0) - (b.storyOrder ?? 0))) {
    if (scene.storyDay === undefined) continue;
    const rank = scene.timeOfDay ? timesOfDay.indexOf(scene.timeOfDay) : last.get(scene.storyDay) ?? -1;
    last.set(scene.storyDay, rank);
    ranks.set(scene.id, rank);
  }
  return ranks;
}

/** The scenes that have a day, earliest first. Equal ones keep the order given. */
export function inDayOrder<T extends Dated>(scenes: T[]) {
  const dated = scenes.filter((scene) => scene.storyDay !== undefined && !scene.storyPeriod);
  const ranks = timeRanks(dated);
  return dated.sort((a, b) => a.storyDay! - b.storyDay! || ranks.get(a.id)! - ranks.get(b.id)! || (a.storyOrder ?? 0) - (b.storyOrder ?? 0));
}

/**
 * How far the author's gaps and choice of Day 1 move each of the AI's days. `pinned` says whether the
 * author gave a scene a day of their own.
 */
export function dayShifts(analysis: Dated[], { gaps = {}, dayOne }: Partial<AuthorTimeline>, pinned: (id: string) => boolean) {
  const days = inDayOrder(analysis);
  const shifts = new Map<string, number>();
  let offset = 0;
  days.forEach((scene, index) => {
    const gap = Object.hasOwn(gaps, scene.id) ? gaps[scene.id] : undefined;
    if (gap && index > 0) {
      // From the scene it was set against, so that scenes the AI adds in between do not take up the gap.
      const earlier = days.slice(0, index);
      const from = earlier.find(({ id }) => id === gap.after) ?? earlier[index - 1];
      offset = shifts.get(from.id)! + gap.days - (scene.storyDay! - from.storyDay!);
    }
    shifts.set(scene.id, offset);
  });
  const first = dayOne && days.find(({ id }) => id === dayOne.sceneId);
  const base = !dayOne ? 0 : first && !pinned(first.id) ? first.storyDay! + shifts.get(first.id)! - 1 : dayOne.base;
  for (const [id, shift] of shifts) shifts.set(id, shift - base);
  return { shifts, base, days };
}

/**
 * Period names, oldest first: by the author's order where they gave one, and by the story order of their
 * scenes otherwise.
 */
export function orderPeriods(scenes: Dated[], chosen: string[] = []) {
  const earliest = new Map<string, number>();
  for (const { storyPeriod, storyOrder } of scenes) {
    if (storyPeriod) earliest.set(storyPeriod, Math.min(earliest.get(storyPeriod) ?? Infinity, storyOrder ?? Infinity));
  }
  const order = [...new Set(chosen)].filter((name) => earliest.has(name));
  const others = [...earliest.keys()].filter((name) => !order.includes(name))
    .sort((a, b) => earliest.get(a)! - earliest.get(b)! || a.localeCompare(b));
  for (const name of others) {
    const at = order.findIndex((other) => earliest.get(other)! > earliest.get(name)!);
    order.splice(at < 0 ? order.length : at, 0, name);
  }
  return order;
}

const signed = (day: number) => day < 0 ? `−${-day}` : String(day);
export const dayLabel = (day: number) => `Day ${signed(day)}`;

/** A scene's place in story time in words, when it has one. */
export function whenLabel({ storyDay, storyPeriod, timeOfDay, approximate }: Omit<Dated, "id">) {
  const base = storyPeriod ?? (storyDay === undefined ? undefined : dayLabel(storyDay));
  if (base === undefined) return;
  const time = !storyPeriod && timeOfDay ? `, ${timeOfDayLabels[timeOfDay].toLowerCase()}` : "";
  return `${approximate ? "about " : ""}${base}${time}`;
}

/** What several scenes span: their periods, then their days. */
export function whenRange(scenes: Omit<Dated, "id">[]) {
  const periods = [...new Set(scenes.flatMap((scene) => scene.storyPeriod ?? []))];
  const days = scenes.flatMap((scene) => scene.storyPeriod || scene.storyDay === undefined ? [] : [scene.storyDay]);
  if (days.length) {
    const [from, to] = [Math.min(...days), Math.max(...days)];
    periods.push(from === to ? dayLabel(from) : from < 0 ? `Days ${signed(from)} to ${signed(to)}` : `Days ${from}–${to}`);
  }
  return periods.join(", ") || undefined;
}

/** How long a stretch without scenes is, from one day to a later one. */
export function gapLabel(days: number) {
  const about = (size: number, unit: string) => {
    const count = Math.round(days / size);
    return `about ${count} ${unit}${count === 1 ? "" : "s"}`;
  };
  return days < 14 ? `${days} days` : days < 60 ? about(7, "week") : days < 700 ? about(30.4, "month") : about(365.25, "year");
}
