/** Where each map label goes, in screen px: beside its icon in the first free spot, at a smaller size if need be, centred on the place when it has no icon, or hidden. Pure, so the canvas only measures and applies. */
export type Rect = { x0: number; y0: number; x1: number; y1: number };
export type Point = { x: number; y: number };
export type Slot = "right" | "left" | "above" | "below" | "up-right" | "up-left" | "down-right" | "down-left";

export const SLOTS: Slot[] = ["right", "left", "above", "below", "up-right", "up-left", "down-right", "down-left"];
/** Cities keep their name above the walls when they can. */
export const CITY_SLOTS: Slot[] = ["above", "right", "left", "below", "up-right", "up-left", "down-right", "down-left"];
/** Gap between icon and text. */
export const GAP = 3;
const PAD = 2;

export type LabelSpec = {
  id: string;
  /** Text box size and the baseline's distance from its top. */
  w: number; h: number; ascent: number;
  /** Lower first: rank (see detail.ts), then `weight` (realm, city, ... building), then the larger `area`, then the ID. */
  rank: number; weight?: number; area?: number;
  /** Always shows: placed first, and kept at its best spot even if nothing is free. */
  force?: boolean;
  /** The icon's drawn box (nothing round it), or the area of a city, this label sits beside. It is not an obstacle to its own label. */
  anchor?: Rect;
  order?: Slot[];
  /** For terrain, realms and gate notes: centres of the text box to try instead, in order. */
  centres?: Point[];
  /** With `centres`: stays at the first one when none is free, rather than hiding. */
  keep?: boolean;
  /** An area's name: placed after every other label has its spot, so the names of icons win. */
  late?: boolean;
  /** The text sizes to try at each centre or, with `anchor`, at each slot, as multiples of `w`, `h` and `ascent`; the first is 1. A size is dropped when its font would fall under `FLOOR` screen px (`font` is the font size at 1). */
  scales?: number[];
  font?: number;
};
/** How a late label shrinks before it hides, and the smallest font (screen px) it shrinks to. */
export const SHRINK = [1, 0.85, 0.7], FLOOR = 8;
/** An icon's name shrinks once, to this. */
export const ICON_SHRINK = [1, 0.85];
export type Placed = {
  id: string; shown: boolean; box: Rect; align: "start" | "middle" | "end";
  /** The text's anchor x and baseline y. */
  x: number; y: number;
  /** The size it takes, as a multiple of the one measured. */
  scale: number;
};

const hit = (a: Rect, b: Rect) => a.x0 < b.x1 + PAD && b.x0 < a.x1 + PAD && a.y0 < b.y1 + PAD && b.y0 < a.y1 + PAD;

/** The text box in `slot` of the anchor, `d` away. */
export function slotBox(a: Rect, w: number, h: number, slot: Slot, d = GAP): Rect {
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

function placed(spec: LabelSpec, box: Rect, slot: Slot | undefined, shown: boolean, k = 1): Placed {
  const align = alignOf(slot), x = align === "start" ? box.x0 : align === "end" ? box.x1 : (box.x0 + box.x1) / 2;
  return { id: spec.id, shown, box, align, x, y: box.y0 + spec.ascent * k, scale: k };
}

/** Rects in a grid of square cells, so that asking whether a box touches any of them looks at a few cells, not at all. */
class Grid {
  private cells = new Map<number, Rect[]>();
  constructor(private cell = 64) {}
  private each(r: Rect, f: (key: number) => boolean | void) {
    const { cell } = this, a = Math.floor((r.x0 - PAD) / cell), b = Math.floor((r.x1 + PAD) / cell), c = Math.floor((r.y0 - PAD) / cell), d = Math.floor((r.y1 + PAD) / cell);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) if (f(i * 100003 + j)) return true;
    return false;
  }
  add(r: Rect) { this.each(r, (key) => { const l = this.cells.get(key); if (l) l.push(r); else this.cells.set(key, [r]); }); }
  hits(r: Rect) { return this.each(r, (key) => this.cells.get(key)?.some((o) => hit(r, o))); }
}

/** Places every label, best first. A label beside its icon takes the first of its slots that touches no placed label and no obstacle (icons, character dots), at full size, then at a smaller one; else it hides. Labels with `centres` (places without an icon, areas) try those spots only, and a `late` one comes after all the others, trying each spot at smaller sizes (`scales`) before it moves on. A forced label takes its first spot even when nothing is free. `obstacles` leave out the labels' own icons; with `bounds`, a label stays inside it. */
export function placeLabels(specs: LabelSpec[], obstacles: Rect[], bounds?: Rect): Placed[] {
  const order = [...specs].sort((a, b) => Number(Boolean(a.late)) - Number(Boolean(b.late)) || Number(Boolean(b.force)) - Number(Boolean(a.force)) || a.rank - b.rank || (a.weight ?? 9) - (b.weight ?? 9)
    || (b.area ?? b.w * b.h) - (a.area ?? a.w * a.h) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const taken = new Grid(), solid = new Grid(), out = new Map<string, Placed>();
  for (const o of obstacles) solid.add(o);
  const free = (box: Rect) => (!bounds || box.x0 >= bounds.x0 && box.y0 >= bounds.y0 && box.x1 <= bounds.x1 && box.y1 <= bounds.y1) && !solid.hits(box) && !taken.hits(box);
  for (const spec of order) {
    let result: Placed | undefined, fallback: Placed | undefined;
    const { w, h } = spec, a = spec.anchor;
    if (spec.centres) {
      const sizes = (spec.scales ?? [1]).filter((k, i) => !i || !spec.font || spec.font * k >= FLOOR);
      search: for (const c of spec.centres) for (const k of sizes) {
        const box = { x0: c.x - (w * k) / 2, y0: c.y - (h * k) / 2, x1: c.x + (w * k) / 2, y1: c.y + (h * k) / 2 };
        fallback ??= placed(spec, box, undefined, false, k);
        if (free(box)) { result = placed(spec, box, undefined, true, k); break search; }
      }
      if (!result && fallback && (spec.keep || spec.force)) result = { ...fallback, shown: true };
    } else if (a) {
      const slots = spec.order ?? SLOTS, sizes = (spec.scales ?? ICON_SHRINK).filter((k, n) => !n || !spec.font || spec.font * k >= FLOOR);
      search: for (const k of sizes) for (const slot of slots) {
        const box = slotBox(a, w * k, h * k, slot);
        fallback ??= placed(spec, box, slot, false);
        if (free(box)) { result = placed(spec, box, slot, true, k); break search; }
      }
      if (!result && fallback && spec.force) result = { ...fallback, shown: true };
    }
    if (!result) result = fallback ? { ...fallback, shown: false } : { id: spec.id, shown: false, box: { x0: 0, y0: 0, x1: 0, y1: 0 }, align: "middle", x: 0, y: 0, scale: 1 };
    if (result.shown) taken.add(result.box);
    out.set(spec.id, result);
  }
  return specs.map((spec) => out.get(spec.id)!);
}

/** A measured text box (in units of its label's font size) at the size on screen: `unit` is the sheet's scale times the zoom's label scale times the reader's label size. */
export function boxOf(size: { w: number; h: number; ascent: number }, unit: number) {
  return { w: size.w * unit, h: size.h * unit, ascent: size.ascent * unit };
}

/** The reader's label size in percent, kept on this computer. */
export const LABEL_SIZES = { min: 70, max: 160, step: 10, normal: 100 };
export function loadLabelSize(storage: Pick<Storage, "getItem" | "removeItem">) {
  const stored = storage.getItem("atlas-map-label-size");
  if (stored === null) return LABEL_SIZES.normal;
  const value = Number(stored);
  if (Number.isInteger(value) && value >= LABEL_SIZES.min && value <= LABEL_SIZES.max && value % LABEL_SIZES.step === 0) return value;
  console.warn("Discarding an invalid saved map label size; using 100%.");
  storage.removeItem("atlas-map-label-size");
  return LABEL_SIZES.normal;
}
