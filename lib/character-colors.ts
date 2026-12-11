/** A colour for every character, and the portrait the author chose. Safe to use in the browser. */
type Data = {
  characters: { id: string }[];
  chapters: { id: string }[];
  scenes: { chapterId: string; povId?: string; characterIds: string[] }[];
  looks?: Record<string, { color?: string; portrait?: string }>;
};

export type Look = { color: string; ink: string; auto: string; portrait?: string };

/** White initials are readable on every one of these. */
export const palette = [
  ["Green", "#2f6b57"], ["Rust", "#9c4a31"], ["Blue", "#2f5d8c"], ["Purple", "#7a4a8c"], ["Ochre", "#855f10"],
  ["Raspberry", "#a8385f"], ["Teal", "#1d6a75"], ["Olive", "#586a1c"], ["Indigo", "#4a4f9c"], ["Brown", "#6e4a32"],
  ["Red", "#a1332f"], ["Slate", "#4f5b66"],
] as const;

const darkInk = "#17211d";

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(color.slice(at, at + 2), 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + .05) / (low + .05);
}

/** The text colour for initials on `color`. */
export const ink = (color: string) => contrast(color, "#ffffff") >= contrast(color, darkInk) ? "#ffffff" : darkInk;

function hash(text: string) {
  let value = 2166136261;
  for (let at = 0; at < text.length; at++) value = Math.imul(value ^ text.charCodeAt(at), 16777619);
  return value >>> 0;
}

/**
 * Each ID prefers one colour, and takes the next free one when it is in use. Recurring characters choose
 * first, in order of appearance, so they differ from each other and new chapters leave them as they were.
 */
export function automaticColors(data: Data) {
  const chapters = new Map(data.chapters.map(({ id }, index) => [id, index]));
  const seen = new Map<string, { scenes: number; first: number }>();
  data.scenes.forEach((scene, position) => {
    const at = (chapters.get(scene.chapterId) ?? data.chapters.length) * data.scenes.length + position;
    for (const id of new Set([...scene.characterIds, ...scene.povId ? [scene.povId] : []])) {
      const entry = seen.get(id) ?? { scenes: 0, first: at };
      seen.set(id, { scenes: entry.scenes + 1, first: Math.min(entry.first, at) });
    }
  });
  const recurring = (id: string) => Number((seen.get(id)?.scenes ?? 0) >= 3);
  const first = (id: string) => seen.get(id)?.first ?? Number.MAX_SAFE_INTEGER;
  const order = data.characters.map(({ id }) => id)
    .sort((a, b) => recurring(b) - recurring(a) || first(a) - first(b) || a.localeCompare(b));

  const used = palette.map(() => 0);
  return new Map(order.map((id) => {
    const least = Math.min(...used);
    let slot = hash(id) % palette.length;
    while (used[slot] > least) slot = (slot + 1) % palette.length;
    used[slot]++;
    return [id, palette[slot][1] as string];
  }));
}

/** `filename` names the project in portrait links; without it there are colours only. */
export function characterLooks(data: Data, filename?: string): Record<string, Look> {
  return Object.fromEntries([...automaticColors(data)].map(([id, auto]) => {
    const chosen = data.looks?.[id];
    const color = chosen?.color ?? auto;
    const portrait = filename && chosen?.portrait
      ? `/portrait?${new URLSearchParams({ manuscript: filename, character: id, image: chosen.portrait })}` : undefined;
    return [id, { color, ink: ink(color), auto, ...portrait ? { portrait } : {} }];
  }));
}

export function initials(name: string) {
  const [first, second] = name.split(/\s+/);
  return (second ? Array.from(first)[0] + Array.from(second)[0] : Array.from(first).slice(0, 2).join("")).toUpperCase();
}
