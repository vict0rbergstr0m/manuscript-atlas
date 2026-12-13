/** Where each map label goes, in screen px: beside its icon in the first free spot, a little further off with a leader line, or hidden. Pure, so the canvas only measures and applies. */
export type Rect = { x0: number; y0: number; x1: number; y1: number };
export type Point = { x: number; y: number };
export type Slot = "right" | "left" | "above" | "below" | "up-right" | "up-left" | "down-right" | "down-left";

export const SLOTS: Slot[] = ["right", "left", "above", "below", "up-right", "up-left", "down-right", "down-left"];
/** Cities keep their name above the walls when they can. */
export const CITY_SLOTS: Slot[] = ["above", "right", "left", "below", "up-right", "up-left", "down-right", "down-left"];
/** Gap between icon and text, and the far ring's distance as a multiple of the icon's reach. */
export const GAP = 3, FAR = 1.6;
const PAD = 2;

export type LabelSpec = {
  id: string;
  /** Text box size and the baseline's distance from its top. */
  w: number; h: number; ascent: number;
  /** Lower first: rank (see detail.ts), then `weight` (realm, city, ... building), then the larger `area`, then the ID. */
  rank: number; weight?: number; area?: number;
  /** Always shows: placed first, and kept at its best spot even if nothing is free. */
  force?: boolean;
  /** The icon, or the area of a city, this label sits beside. */
  anchor?: Rect;
  order?: Slot[];
  /** For terrain, realms and gate notes: centres of the text box to try instead, in order. */
  centres?: Point[];
  /** With `centres`: stays at the first one when none is free, rather than hiding. */
  keep?: boolean;
};
export type Placed = {
  id: string; shown: boolean; box: Rect; align: "start" | "middle" | "end";
  /** The text's anchor x and baseline y. */
  x: number; y: number;
  /** From the icon to the text, for a label that sits further off. */
  leader?: [Point, Point];
};

const hit = (a: Rect, b: Rect) => a.x0 < b.x1 + PAD && b.x0 < a.x1 + PAD && a.y0 < b.y1 + PAD && b.y0 < a.y1 + PAD;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const near = (p: Point, r: Rect): Point => ({ x: clamp(p.x, r.x0, r.x1), y: clamp(p.y, r.y0, r.y1) });

/** The text box in `slot` of the anchor, `d` away (diagonals also lift by what `d` adds to the gap). */
export function slotBox(a: Rect, w: number, h: number, slot: Slot, d: number): Rect {
  const cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2, e = d - GAP;
  const at = (x0: number, y0: number): Rect => ({ x0, y0, x1: x0 + w, y1: y0 + h });
  switch (slot) {
    case "right": return at(a.x1 + d, cy - h / 2);
    case "left": return at(a.x0 - d - w, cy - h / 2);
    case "above": return at(cx - w / 2, a.y0 - d - h);
    case "below": return at(cx - w / 2, a.y1 + d);
    case "up-right": return at(a.x1 + d, a.y0 - h - e);
    case "up-left": return at(a.x0 - d - w, a.y0 - h - e);
    case "down-right": return at(a.x1 + d, a.y1 + e);
    case "down-left": return at(a.x0 - d - w, a.y1 + e);
  }
}

const alignOf = (slot?: Slot): Placed["align"] => !slot || slot === "above" || slot === "below" ? "middle" : slot.endsWith("left") ? "end" : "start";

function placed(spec: LabelSpec, box: Rect, slot: Slot | undefined, shown: boolean, anchor?: Rect, far = false): Placed {
  const align = alignOf(slot), x = align === "start" ? box.x0 : align === "end" ? box.x1 : (box.x0 + box.x1) / 2;
  const out: Placed = { id: spec.id, shown, box, align, x, y: box.y0 + spec.ascent };
  if (far && anchor) {
    const from = near({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, anchor);
    out.leader = [from, near(from, box)];
  }
  return out;
}

/** Places every label, best first. A label beside its icon takes the first of its slots that touches no placed label and no obstacle (icons, character dots); else the slots at 1.6 times the distance, with a leader; else it hides. Labels with `centres` try those spots only. `obstacles` should include the labels' own icons; with `bounds`, a label stays inside it. */
export function placeLabels(specs: LabelSpec[], obstacles: Rect[], bounds?: Rect): Placed[] {
  const order = [...specs].sort((a, b) => Number(Boolean(b.force)) - Number(Boolean(a.force)) || a.rank - b.rank || (a.weight ?? 9) - (b.weight ?? 9)
    || (b.area ?? b.w * b.h) - (a.area ?? a.w * a.h) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const taken: Rect[] = [], out = new Map<string, Placed>();
  const free = (box: Rect) => (!bounds || box.x0 >= bounds.x0 && box.y0 >= bounds.y0 && box.x1 <= bounds.x1 && box.y1 <= bounds.y1) && !obstacles.some((o) => hit(box, o)) && !taken.some((o) => hit(box, o));
  for (const spec of order) {
    let result: Placed | undefined, fallback: Placed | undefined;
    const { w, h } = spec, a = spec.anchor;
    if (spec.centres) {
      for (const c of spec.centres) {
        const box = { x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 };
        fallback ??= placed(spec, box, undefined, false);
        if (free(box)) { result = placed(spec, box, undefined, true); break; }
      }
      if (!result && fallback && (spec.keep || spec.force)) result = { ...fallback, shown: true };
    } else if (a) {
      const slots = spec.order ?? SLOTS, reach = Math.max(a.x1 - a.x0, a.y1 - a.y0) / 2;
      for (const far of [false, true]) {
        const d = far ? FAR * (GAP + reach) : GAP;
        for (const slot of slots) {
          const box = slotBox(a, w, h, slot, d);
          fallback ??= placed(spec, box, slot, false);
          if (free(box)) { result = placed(spec, box, slot, true, a, far); break; }
        }
        if (result) break;
      }
      if (!result && fallback && spec.force) result = { ...fallback, shown: true };
    }
    if (!result) result = fallback ? { ...fallback, shown: false } : { id: spec.id, shown: false, box: { x0: 0, y0: 0, x1: 0, y1: 0 }, align: "middle", x: 0, y: 0 };
    if (result.shown) taken.push(result.box);
    out.set(spec.id, result);
  }
  return specs.map((spec) => out.get(spec.id)!);
}
