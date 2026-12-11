import { H, W } from "./geometry";
import type { Label } from "./types";

/** What the stylesheet draws each kind at (font size px, letter-spacing em); a class size beats the label's own. */
const style: Record<Label["kind"], { size?: number; spacing: number }> = {
  sea: { spacing: 0.32 }, terrain: { spacing: 0.16 }, city: { size: 21, spacing: 0 }, settlement: { size: 15, spacing: 0 },
  inner: { size: 12, spacing: 0 }, district: { size: 21, spacing: 0.22 }, gate: { size: 12, spacing: 0 }, realm: { spacing: 0.3 }, region: { spacing: 0.2 },
};
const MARGIN = 6;

/** Rough drawn width of a label in sheet px: font size x 0.55 per character, plus its letter-spacing. */
export function labelWidth({ text, kind, size }: Label) {
  const s = style[kind], px = s.size ?? size ?? 16;
  return [...text].length * px * (0.55 + s.spacing);
}

/** Moves anchors in until the whole text lies on the sheet. Settlement labels start at their anchor; the rest are centred. */
export function keepOnSheet(labels: Label[], width = W, height = H): Label[] {
  return labels.map((label) => {
    const w = labelWidth(label), px = style[label.kind].size ?? label.size ?? 16, start = label.kind === "settlement";
    const lo = (start ? 0 : w / 2) + MARGIN, hi = width - (start ? w : w / 2) - MARGIN;
    const x = lo > hi ? width / 2 - (start ? w / 2 : 0) : Math.min(hi, Math.max(lo, label.x));
    const y = Math.min(height - MARGIN, Math.max(px + MARGIN, label.y));
    return x === label.x && y === label.y ? label : { ...label, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });
}
