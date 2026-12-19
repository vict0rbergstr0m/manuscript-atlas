import { palette } from "../../lib/map-style";
import { K, KINDS } from "../../lib/map-gen/life";
import { registerSprite, type Context } from "./glyph-canvas";
import "./sea-sprites";

/**
 * The little figures of the sheet's life, drawn by code in the palette: a cart and a rider, walkers, a covered wagon, a shepherd and his sheep, boats, birds, deer,
 * wolves, goats, ducks and cattle, and for the city sheet townsfolk, guards, dogs, cats, hens, pigeons and small boats. Each has two pictures (the two steps of its gait) registered as `life-<kind>-a` and `-b`; the ships are the sea sprites.
 * Each is drawn facing right with its feet on the point 0,0, 4 to 10 px tall at scale 1, in the same ink and wash as the rest: lit from the upper left, shaded
 * below and on the right.
 */

const INK = palette.ink.base;
const stroke = (context: Context, color: string, width: number, alpha = 1) => {
  context.strokeStyle = color; context.lineWidth = width; context.lineCap = "round"; context.lineJoin = "round"; context.globalAlpha = alpha;
};
const fill = (context: Context, color: string, alpha = 1) => { context.fillStyle = color; context.globalAlpha = alpha; };
const oval = (context: Context, x: number, y: number, rx: number, ry: number, angle = 0) => { context.beginPath(); context.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2); };

const HORSE = { coat: "#8a5d3d", shade: "#5f3e29", mane: "#3f2a1d" };
const CLOTH = { brown: "#8b6b4a", red: "#a8483b", blue: "#4f6f8f", green: "#6b7d4b", grey: "#8d887a" };

/** Legs as strokes from the belly to the ground; `swing` shifts the feet, so the two frames of a gait differ. */
function legs(context: Context, color: string, width: number, spots: [number, number][], top: number, swing: number) {
  stroke(context, color, width); context.beginPath();
  spots.forEach(([x, dir], i) => { const reach = swing * (i % 2 === 0 ? 1 : -1) * dir; context.moveTo(x, top); context.lineTo(x + reach, 0); });
  context.stroke();
}

/** A horse in profile facing right, its hoofs on 0,0 and its head 7 px up. `frame` is the stride. */
function horse(context: Context, x: number, frame: number, harness = false) {
  context.save(); context.translate(x, 0);
  const swing = frame ? 1.1 : -1.1;
  legs(context, HORSE.shade, 0.7, [[2.2, 1], [1.4, 1], [-1.6, 1], [-2.4, 1]], -2.6, swing);
  // Tail and body.
  stroke(context, HORSE.mane, 0.9); context.beginPath(); context.moveTo(-3, -4.3); context.quadraticCurveTo(-4.8, -3.6, -4.4, -1.8); context.stroke();
  fill(context, HORSE.coat); oval(context, 0, -3.8, 3.4, 1.55, -0.05); context.fill();
  fill(context, HORSE.shade, 0.55); oval(context, 0.4, -3.1, 3, 0.8); context.fill();
  stroke(context, INK, 0.45, 0.8); oval(context, 0, -3.8, 3.4, 1.55, -0.05); context.stroke();
  // The neck, head and mane.
  fill(context, HORSE.coat); context.beginPath(); context.moveTo(2.2, -4.9); context.quadraticCurveTo(3.4, -6.6, 4.1, -7); context.lineTo(5.9, -5.7); context.quadraticCurveTo(4.2, -5.2, 3.2, -3.7); context.closePath(); context.fill();
  stroke(context, INK, 0.45, 0.8); context.stroke();
  stroke(context, HORSE.mane, 0.8); context.beginPath(); context.moveTo(2.4, -5); context.quadraticCurveTo(3.1, -6.8, 4, -7.1); context.stroke();
  if (harness) { stroke(context, INK, 0.45, 0.8); context.beginPath(); context.moveTo(-1.2, -5.3); context.lineTo(1.4, -2.4); context.moveTo(1.8, -4.5); context.lineTo(3, -3.9); context.stroke(); }
  context.restore();
  context.globalAlpha = 1;
}

/** A person standing or sitting, `h` tall to the top of the head, in a cloak of `cloth`. */
function person(context: Context, x: number, y: number, h: number, cloth: string, hat = false) {
  fill(context, cloth); context.beginPath(); context.moveTo(x - 1.1, y); context.lineTo(x - 0.7, y - h * 0.72); context.lineTo(x + 0.7, y - h * 0.72); context.lineTo(x + 1.1, y); context.closePath(); context.fill();
  stroke(context, INK, 0.4, 0.8); context.stroke();
  fill(context, "#e0c19a"); oval(context, x, y - h * 0.84, 0.75, 0.8); context.fill();
  stroke(context, INK, 0.35, 0.8); context.stroke();
  if (hat) { fill(context, HORSE.mane); context.beginPath(); context.moveTo(x - 1.2, y - h * 0.9); context.lineTo(x + 1.2, y - h * 0.9); context.lineTo(x, y - h * 1.12); context.closePath(); context.fill(); }
}

/** A wheel with four spokes, turned by `turn`. */
function wheel(context: Context, x: number, y: number, r: number, turn: number) {
  stroke(context, INK, 0.6); oval(context, x, y, r, r); context.stroke();
  stroke(context, INK, 0.4, 0.9); context.beginPath();
  for (let i = 0; i < 4; i++) { const a = turn + (i * Math.PI) / 2; context.moveTo(x, y); context.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  context.stroke();
}

const walker = (frame: number, cloth: string, stick: boolean, crook = false) => (context: Context) => {
  const swing = frame ? 0.9 : -0.9;
  stroke(context, INK, 0.55); context.beginPath(); context.moveTo(-0.3, -2.3); context.lineTo(-0.3 + swing, 0); context.moveTo(0.3, -2.3); context.lineTo(0.3 - swing, 0); context.stroke();
  person(context, 0, -1.8, 5.6, cloth, true);
  // A pack on the back.
  fill(context, HORSE.shade); context.fillRect(-1.9, -5.2, 1.2, 1.9);
  if (stick) {
    stroke(context, HORSE.mane, 0.55); context.beginPath(); context.moveTo(1.8, 0); context.lineTo(1.8, crook ? -7.2 : -6);
    if (crook) context.quadraticCurveTo(1.8, -8.2, 2.9, -7.6);
    context.stroke();
  }
  context.globalAlpha = 1;
};

const cart = (frame: number) => (context: Context) => {
  horse(context, 8.4, frame, true);
  // The shaft, and the cart box on its two wheels.
  stroke(context, HORSE.mane, 0.6); context.beginPath(); context.moveTo(8, -3.4); context.lineTo(-1, -3); context.stroke();
  const box = new Path2D(); box.moveTo(-6.4, -5.8); box.lineTo(1.4, -5.8); box.lineTo(0.6, -3); box.lineTo(-5.8, -3); box.closePath();
  fill(context, palette.homes.wood.lit); context.fill(box);
  fill(context, palette.homes.wood.shade, 0.8); context.fillRect(-5.8, -3.6, 6.4, 0.6);
  stroke(context, INK, 0.5, 0.85); context.stroke(box);
  // A load of sacks and the driver on the front.
  fill(context, "#d9c89a"); oval(context, -4.2, -6.3, 1.5, 0.9); context.fill(); oval(context, -1.8, -6.3, 1.3, 0.8); context.fill();
  stroke(context, INK, 0.3, 0.7); oval(context, -4.2, -6.3, 1.5, 0.9); context.stroke(); oval(context, -1.8, -6.3, 1.3, 0.8); context.stroke();
  person(context, 0.4, -5.6, 5, CLOTH.green, true);
  wheel(context, -3.2, -1.9, 1.9, frame ? 0.4 : 0);
  context.globalAlpha = 1;
};

const wagon = (frame: number) => (context: Context) => {
  horse(context, 12, frame, true);
  stroke(context, HORSE.mane, 0.6); context.beginPath(); context.moveTo(11.4, -3.4); context.lineTo(4.6, -3.2); context.stroke();
  // The bed and the cloth cover, an arch lit on the left and shaded on the right.
  fill(context, palette.homes.wood.lit); context.fillRect(-9.4, -4.4, 14, 1.8);
  stroke(context, INK, 0.5, 0.85); context.strokeRect(-9.4, -4.4, 14, 1.8);
  const cover = new Path2D(); cover.moveTo(-8.8, -4.4); cover.bezierCurveTo(-9.4, -9.8, -3, -11.4, 1, -10.6); cover.bezierCurveTo(4.6, -10, 4.6, -6.6, 4.2, -4.4); cover.closePath();
  fill(context, palette.homes.sail); context.fill(cover);
  context.save(); context.clip(cover); fill(context, INK, 0.2); context.fillRect(0.4, -12, 6, 10); fill(context, INK, 0.1); context.fillRect(-10, -5.6, 16, 1.2);
  stroke(context, INK, 0.3, 0.45); context.beginPath(); for (const x of [-6, -2.6, 0.6]) { context.moveTo(x, -4.4); context.quadraticCurveTo(x - 0.4, -8, x + 0.2, -10.8); } context.stroke();
  context.restore();
  stroke(context, INK, 0.55, 0.9); context.stroke(cover);
  person(context, 4.6, -4.6, 4.8, CLOTH.red, true);
  wheel(context, -5.8, -1.9, 1.9, frame ? 0.4 : 0); wheel(context, 0.4, -1.9, 1.9, frame ? 0.4 : 0);
  context.globalAlpha = 1;
};

const rider = (frame: number) => (context: Context) => {
  horse(context, 0, frame);
  // The rider, leaning a little forward in the saddle, his cloak behind.
  fill(context, CLOTH.blue); context.beginPath(); context.moveTo(-0.9, -4.8); context.lineTo(-2.2, -4.4); context.lineTo(-0.2, -8.2); context.lineTo(0.9, -8); context.lineTo(1, -4.8); context.closePath(); context.fill();
  stroke(context, INK, 0.4, 0.8); context.stroke();
  fill(context, "#e0c19a"); oval(context, 0.7, -9, 0.8, 0.85); context.fill(); stroke(context, INK, 0.35, 0.8); context.stroke();
  context.globalAlpha = 1;
};

/** An animal's torso in profile: body, head at the right on a neck, four legs, a tail; `head` is how low the head is held (0 up, 1 down to graze). */
type Beast = { coat: string; shade: string; length: number; depth: number; height: number; head: number; neck: number; legWidth?: number; tail?: number };

const sheep = (frame: number) => (context: Context) => {
  const down = frame ? 1 : 0;
  legs(context, "#3c3128", 0.5, [[1.2, 1], [0.5, 1], [-0.8, 1], [-1.5, 1]], -1.2, 0.2);
  fill(context, "#f3ecda"); for (const [x, y, r] of [[-1.2, -2.4, 1.2], [0, -2.7, 1.4], [1.1, -2.4, 1.1], [-0.2, -1.9, 1.3]]) { oval(context, x, y, r, r * 0.85); context.fill(); }
  fill(context, INK, 0.16); oval(context, 0.5, -1.6, 1.8, 0.7); context.fill();
  stroke(context, INK, 0.3, 0.7); oval(context, 0, -2.4, 2.1, 1.25); context.stroke();
  fill(context, "#4a3c30"); oval(context, 2.2, -2.5 + down * 1.3, 0.75, 0.6, 0.3); context.fill();
  context.globalAlpha = 1;
};

function beast(context: Context, b: Beast, frame: number) {
  const swing = frame ? 0.7 : -0.7, top = -b.height + b.depth;
  legs(context, b.shade, b.legWidth ?? 0.6, [[b.length * 0.34, 1], [b.length * 0.2, 1], [-b.length * 0.22, 1], [-b.length * 0.36, 1]], top + 0.4, swing);
  stroke(context, b.shade, 0.7); context.beginPath(); context.moveTo(-b.length * 0.46, top - 0.4); context.quadraticCurveTo(-b.length * 0.7, top + (b.tail ?? 0.6), -b.length * 0.62, top + 1.6 + (b.tail ?? 0.6)); context.stroke();
  fill(context, b.coat); oval(context, 0, top - b.depth * 0.2, b.length / 2, b.depth); context.fill();
  fill(context, b.shade, 0.5); oval(context, 0.3, top + b.depth * 0.25, b.length / 2.2, b.depth * 0.55); context.fill();
  stroke(context, INK, 0.4, 0.8); oval(context, 0, top - b.depth * 0.2, b.length / 2, b.depth); context.stroke();
  // Neck and head: up, or down to the grass.
  const nx = b.length * 0.42, ny = top - b.depth * 0.6, hx = nx + b.neck * (b.head ? 0.7 : 0.5), hy = b.head ? -0.9 : ny - b.neck;
  stroke(context, INK, b.depth * 0.9 + 0.7, 0.85); context.beginPath(); context.moveTo(nx, ny); context.lineTo(hx, hy); context.stroke();
  stroke(context, b.coat, b.depth * 0.9); context.beginPath(); context.moveTo(nx, ny); context.lineTo(hx, hy); context.stroke();
  fill(context, b.coat); oval(context, hx + 0.7, hy + (b.head ? 0.3 : 0), 1.3, 0.75, b.head ? 0.8 : 0.2); context.fill();
  stroke(context, INK, 0.4, 0.85); context.stroke();
  context.globalAlpha = 1;
  return { hx, hy };
}

const deer = (frame: number) => (context: Context) => {
  const { hx, hy } = beast(context, { coat: "#b08455", shade: "#7e5a3a", length: 6, depth: 1.25, height: 6.2, head: frame, neck: 2.6, legWidth: 0.5 }, frame);
  // Antlers on a head held up; a pale rump.
  if (!frame) { stroke(context, HORSE.mane, 0.4); context.beginPath(); context.moveTo(hx + 0.4, hy - 0.4); context.lineTo(hx - 0.2, hy - 2); context.moveTo(hx - 0.1, hy - 1.2); context.lineTo(hx + 0.9, hy - 2); context.moveTo(hx + 0.4, hy - 0.4); context.lineTo(hx + 1.4, hy - 1.8); context.stroke(); }
  fill(context, "#ead9b8"); oval(context, -2.6, -4.2, 0.8, 0.9); context.fill();
  context.globalAlpha = 1;
};
const wolf = (frame: number) => (context: Context) => {
  beast(context, { coat: "#7d7a74", shade: "#4e4c48", length: 6.4, depth: 1.2, height: 4.6, head: 0, neck: 0.9, tail: 1.8, legWidth: 0.55 }, frame);
  // Ears.
  fill(context, "#4e4c48"); context.beginPath(); context.moveTo(3.9, -4.9); context.lineTo(4.3, -6); context.lineTo(4.8, -4.9); context.closePath(); context.fill();
  context.globalAlpha = 1;
};
const goat = (frame: number) => (context: Context) => {
  const { hx, hy } = beast(context, { coat: "#d8cfbd", shade: "#9a8f7c", length: 4.6, depth: 1.1, height: 4.8, head: frame, neck: 1.5, legWidth: 0.5 }, frame);
  stroke(context, INK, 0.4); context.beginPath(); context.moveTo(hx + 0.2, hy - 0.5); context.quadraticCurveTo(hx - 0.6, hy - 1.8, hx - 1.4, hy - 1.4); context.stroke();
  context.globalAlpha = 1;
};
const cow = (frame: number) => (context: Context) => {
  beast(context, { coat: "#e8dfc9", shade: "#8a6f52", length: 6.6, depth: 1.9, height: 5.6, head: frame, neck: 1.6, legWidth: 0.65 }, frame);
  fill(context, "#7b5b3f"); oval(context, -0.8, -5.2, 1.5, 1, 0.3); context.fill(); oval(context, 1.9, -3.9, 1, 0.7); context.fill();
  context.globalAlpha = 1;
};
const duck = (frame: number) => (context: Context) => {
  stroke(context, palette.sea.ripple, 0.4, 0.6); oval(context, 0, 0.1, frame ? 3.6 : 3, frame ? 0.9 : 0.7); context.stroke();
  fill(context, "#e6dfc8"); oval(context, 0, -0.9, 1.9, 1); context.fill();
  fill(context, "#8a7a5c", 0.8); oval(context, -0.5, -0.8, 1.2, 0.6); context.fill();
  stroke(context, INK, 0.3, 0.7); oval(context, 0, -0.9, 1.9, 1); context.stroke();
  fill(context, "#3f6a58"); oval(context, 1.5, -2, 0.7, 0.7); context.fill();
  stroke(context, "#c98a3c", 0.4); context.beginPath(); context.moveTo(2.1, -2); context.lineTo(2.9, -1.8); context.stroke();
  context.globalAlpha = 1;
};

/** A bird's wings seen from below as an 'm': raised (`up`) or lowered. `s` scales it. */
function wings(context: Context, x: number, y: number, up: boolean, s: number, width = 0.6) {
  stroke(context, INK, width, 0.9); context.beginPath();
  if (up) { context.moveTo(x - 1.6 * s, y - 0.6 * s); context.quadraticCurveTo(x - 0.8 * s, y - 1.9 * s, x, y); context.quadraticCurveTo(x + 0.8 * s, y - 1.9 * s, x + 1.6 * s, y - 0.6 * s); }
  else { context.moveTo(x - 1.6 * s, y + 0.5 * s); context.quadraticCurveTo(x - 0.8 * s, y - 0.6 * s, x, y); context.quadraticCurveTo(x + 0.8 * s, y - 0.6 * s, x + 1.6 * s, y + 0.5 * s); }
  context.stroke();
}
/** A flock of `n` in a V, its leader at the front (right), the others trailing back to either side, each at its own beat. */
const flock = (n: number, frame: number) => (context: Context) => {
  wings(context, 0, 0, !frame, 1.1);
  for (let k = 1; k < n; k++) { const rank = Math.ceil(k / 2), side = k % 2 ? -1 : 1; wings(context, -rank * 2.8 - (k % 3) * 0.3, side * rank * 1.9, (k + frame) % 2 === 0, 1); }
  context.globalAlpha = 1;
};
const gull = (frame: number) => (context: Context) => {
  stroke(context, "#f6f1e3", 1.8, 0.9); context.beginPath(); context.moveTo(-2.4, frame ? 0.5 : -0.9); context.quadraticCurveTo(-1.2, frame ? -0.7 : -2.4, 0, 0); context.quadraticCurveTo(1.2, frame ? -0.7 : -2.4, 2.4, frame ? 0.5 : -0.9); context.stroke();
  wings(context, 0, 0, !frame, 1.5, 0.7);
  context.globalAlpha = 1;
};

const fisher = (_frame: number) => (context: Context) => {
  stroke(context, palette.sea.ripple, 0.5, 0.7); context.beginPath(); context.moveTo(-6, 1.2); context.quadraticCurveTo(-1, 2, 5, 1); context.moveTo(-5, 2.1); context.quadraticCurveTo(0, 2.7, 4, 2); context.stroke();
  const hull = new Path2D(); hull.moveTo(-4.2, -1.8); hull.quadraticCurveTo(0, -1, 4.6, -2.6); hull.quadraticCurveTo(3.4, 0.9, 0, 0.9); hull.quadraticCurveTo(-3.6, 0.9, -4.2, -1.8); hull.closePath();
  fill(context, palette.homes.hull); context.fill(hull);
  fill(context, INK, 0.28); context.fillRect(-4.4, -0.2, 9, 1.4);
  stroke(context, INK, 0.55); context.stroke(hull);
  // A mast with a small lug sail, and the man at the oars.
  stroke(context, INK, 0.5); context.beginPath(); context.moveTo(0.4, -1.4); context.lineTo(0.4, -7); context.stroke();
  const sail = new Path2D(); sail.moveTo(0.6, -6.8); sail.lineTo(3.6, -2.4); sail.lineTo(0.6, -2.4); sail.closePath();
  fill(context, palette.homes.sail); context.fill(sail); fill(context, INK, 0.18); context.fill(sail); stroke(context, INK, 0.35, 0.8); context.stroke(sail);
  person(context, -2.4, -1.4, 3, CLOTH.brown);
  context.globalAlpha = 1;
};
const barge = (_frame: number) => (context: Context) => {
  stroke(context, palette.sea.ripple, 0.5, 0.7); context.beginPath(); context.moveTo(-8, 1); context.quadraticCurveTo(-2, 1.8, 6, 0.8); context.stroke();
  const hull = new Path2D(); hull.moveTo(-7, -1.4); hull.lineTo(6.4, -1.4); hull.lineTo(7.6, -2.2); hull.lineTo(6, 0.8); hull.lineTo(-6, 0.8); hull.closePath();
  fill(context, palette.homes.wood.shade); context.fill(hull); fill(context, INK, 0.2); context.fillRect(-7, -0.1, 14, 1); stroke(context, INK, 0.5); context.stroke(hull);
  // Cargo under a brown tarpaulin, and the man with his pole at the stern.
  fill(context, "#a98c5e"); context.beginPath(); context.moveTo(-4.4, -1.4); context.quadraticCurveTo(-3, -4.2, 0.2, -3.8); context.quadraticCurveTo(3.2, -3.6, 4, -1.4); context.closePath(); context.fill();
  stroke(context, INK, 0.4, 0.8); context.stroke();
  person(context, -5.6, -1.2, 4, CLOTH.grey);
  stroke(context, HORSE.mane, 0.45); context.beginPath(); context.moveTo(-4.4, -4.6); context.lineTo(-7.6, 1.4); context.stroke();
  context.globalAlpha = 1;
};

// The city sheet's own: smaller and plainer than the road's travellers, for a street seen from above and a little to the south.
const TOWN = [
  { cloak: "#a8483b", hair: "#4a3326", cap: false }, { cloak: "#4f6f8f", hair: "#6b5136", cap: true }, { cloak: "#c0a15a", hair: "#2f2a26", cap: false },
] as const;
/** A townsperson, 5.4 tall to the top of the head, in a cloak of the variant's colour; `frame` is the step. */
const townsman = (variant: 0 | 1 | 2) => (frame: number) => (context: Context) => {
  const { cloak, hair, cap } = TOWN[variant], swing = frame ? 0.8 : -0.8;
  stroke(context, INK, 0.5); context.beginPath(); context.moveTo(-0.3, -2.2); context.lineTo(-0.3 + swing, 0); context.moveTo(0.3, -2.2); context.lineTo(0.3 - swing, 0); context.stroke();
  // The cloak, a little wider at the hem and lit on the left.
  fill(context, cloak); context.beginPath(); context.moveTo(-1.2, -1.7); context.lineTo(-0.8, -4.1); context.lineTo(0.8, -4.1); context.lineTo(1.2, -1.7); context.closePath(); context.fill();
  fill(context, INK, 0.2); context.beginPath(); context.moveTo(0.2, -1.7); context.lineTo(0.3, -4.1); context.lineTo(0.8, -4.1); context.lineTo(1.2, -1.7); context.closePath(); context.fill();
  stroke(context, INK, 0.4, 0.8); context.beginPath(); context.moveTo(-1.2, -1.7); context.lineTo(-0.8, -4.1); context.lineTo(0.8, -4.1); context.lineTo(1.2, -1.7); context.closePath(); context.stroke();
  fill(context, "#e0c19a"); oval(context, 0, -4.8, 0.78, 0.82); context.fill(); stroke(context, INK, 0.35, 0.8); context.stroke();
  // Hair, or a cap.
  fill(context, cap ? "#8a5d3d" : hair); context.beginPath(); context.ellipse(-0.05, -5.15, 0.85, 0.55, 0, Math.PI, Math.PI * 2); context.fill();
  context.globalAlpha = 1;
};

/** A guard in a grey helm and a red tabard, with a spear held upright in the front hand. */
const guard = (frame: number) => (context: Context) => {
  const swing = frame ? 0.6 : -0.6;
  stroke(context, INK, 0.55); context.beginPath(); context.moveTo(-0.3, -2.3); context.lineTo(-0.3 + swing, 0); context.moveTo(0.3, -2.3); context.lineTo(0.3 - swing, 0); context.stroke();
  fill(context, "#7b7d84"); context.beginPath(); context.moveTo(-1.2, -1.8); context.lineTo(-0.9, -4.3); context.lineTo(0.9, -4.3); context.lineTo(1.2, -1.8); context.closePath(); context.fill();
  fill(context, "#a8483b"); context.beginPath(); context.moveTo(-0.7, -1.8); context.lineTo(-0.5, -4.2); context.lineTo(0.5, -4.2); context.lineTo(0.7, -1.8); context.closePath(); context.fill();
  stroke(context, INK, 0.4, 0.8); context.beginPath(); context.moveTo(-1.2, -1.8); context.lineTo(-0.9, -4.3); context.lineTo(0.9, -4.3); context.lineTo(1.2, -1.8); context.closePath(); context.stroke();
  fill(context, "#e0c19a"); oval(context, 0, -5, 0.75, 0.78); context.fill(); stroke(context, INK, 0.35, 0.8); context.stroke();
  fill(context, "#8d8f96"); context.beginPath(); context.ellipse(0, -5.25, 0.9, 0.7, 0, Math.PI, Math.PI * 2); context.fill(); stroke(context, INK, 0.3, 0.8); context.stroke();
  // The spear: a pale shaft and a bright head.
  stroke(context, HORSE.mane, 0.45); context.beginPath(); context.moveTo(1.9, 0.2); context.lineTo(1.9, -8.4); context.stroke();
  fill(context, "#c9ccd2"); context.beginPath(); context.moveTo(1.5, -8.2); context.lineTo(1.9, -9.6); context.lineTo(2.3, -8.2); context.closePath(); context.fill(); stroke(context, INK, 0.3, 0.8); context.stroke();
  context.globalAlpha = 1;
};

const dog = (frame: number) => (context: Context) => {
  const { hx, hy } = beast(context, { coat: "#b79165", shade: "#7a5a3c", length: 4.4, depth: 0.95, height: 3.1, head: 0, neck: 0.7, tail: 1.7, legWidth: 0.45 }, frame);
  // A floppy ear and a darker muzzle.
  fill(context, "#7a5a3c"); oval(context, hx + 0.1, hy + 0.2, 0.45, 0.8, 0.3); context.fill();
  fill(context, "#4a3a2c"); oval(context, hx + 1.5, hy + 0.2, 0.5, 0.4); context.fill();
  context.globalAlpha = 1;
};

const cat = (frame: number) => (context: Context) => {
  const { hx, hy } = beast(context, { coat: "#8b8478", shade: "#5a554d", length: 3.3, depth: 0.7, height: 2.2, head: 0, neck: 0.5, tail: 1.9, legWidth: 0.4 }, frame);
  fill(context, "#5a554d"); context.beginPath(); context.moveTo(hx - 0.1, hy - 0.6); context.lineTo(hx + 0.2, hy - 1.4); context.lineTo(hx + 0.6, hy - 0.6); context.closePath(); context.fill();
  context.globalAlpha = 1;
};
/** A cat sitting, seen from the side: a haunch, an upright chest, a head with two ears and a tail laid round the feet (frame 2: the tip lifted). */
const catSit = (frame: number) => (context: Context) => {
  fill(context, "#9a9185"); oval(context, -0.3, -1.1, 1.5, 1.1); context.fill();
  fill(context, "#6b655b", 0.5); oval(context, 0, -0.6, 1.4, 0.6); context.fill();
  stroke(context, INK, 0.35, 0.8); oval(context, -0.3, -1.1, 1.5, 1.1); context.stroke();
  fill(context, "#9a9185"); context.beginPath(); context.moveTo(0.4, -1); context.lineTo(0.8, -3.2); context.lineTo(1.7, -2.9); context.lineTo(1.7, -1); context.closePath(); context.fill(); stroke(context, INK, 0.35, 0.8); context.stroke();
  fill(context, "#9a9185"); oval(context, 1.2, -3.4, 0.85, 0.75); context.fill(); stroke(context, INK, 0.3, 0.8); context.stroke();
  fill(context, "#6b655b"); context.beginPath(); context.moveTo(0.7, -3.9); context.lineTo(0.8, -4.7); context.lineTo(1.2, -4); context.moveTo(1.3, -4); context.lineTo(1.7, -4.7); context.lineTo(1.8, -3.8); context.fill();
  stroke(context, "#6b655b", 0.7); context.beginPath(); context.moveTo(-1.6, -0.5); context.quadraticCurveTo(-2.6, frame ? -1.8 : 0.2, frame ? -1.4 : 0.4, frame ? -2.4 : 0.2); context.stroke();
  context.globalAlpha = 1;
};

/** A hen, her head up (frame 1) or down to the ground, pecking. */
const chicken = (frame: number) => (context: Context) => {
  stroke(context, "#c98a3c", 0.35); context.beginPath(); context.moveTo(-0.3, -1.1); context.lineTo(-0.3, 0); context.moveTo(0.4, -1.1); context.lineTo(0.5, 0); context.stroke();
  fill(context, "#d9c8a4"); oval(context, 0, -1.9, 1.5, 1.05); context.fill();
  fill(context, "#8a6a47", 0.8); oval(context, -0.4, -1.8, 0.9, 0.55); context.fill();
  stroke(context, INK, 0.3, 0.75); oval(context, 0, -1.9, 1.5, 1.05); context.stroke();
  // The tail, a fan of feathers.
  fill(context, "#8a6a47"); context.beginPath(); context.moveTo(-1.3, -2); context.lineTo(-2.4, -3.3); context.lineTo(-1.8, -1.4); context.closePath(); context.fill();
  const hx = 1.5, hy = frame ? -1.0 : -3.1;
  stroke(context, "#d9c8a4", 0.9); context.beginPath(); context.moveTo(1, -2.2); context.lineTo(hx, hy); context.stroke();
  fill(context, "#d9c8a4"); oval(context, hx + 0.15, hy, 0.55, 0.5); context.fill(); stroke(context, INK, 0.25, 0.8); context.stroke();
  fill(context, "#b8452f"); oval(context, hx, hy - 0.5, 0.25, 0.3); context.fill();
  stroke(context, "#c98a3c", 0.3); context.beginPath(); context.moveTo(hx + 0.6, hy); context.lineTo(hx + 1.1, hy + (frame ? 0.3 : 0.1)); context.stroke();
  context.globalAlpha = 1;
};

/** A pigeon on the ground: grey, with a darker neck, its head up or pecking. */
const pigeon = (frame: number) => (context: Context) => {
  stroke(context, "#b0605a", 0.3); context.beginPath(); context.moveTo(-0.2, -0.9); context.lineTo(-0.2, 0); context.moveTo(0.4, -0.9); context.lineTo(0.5, 0); context.stroke();
  fill(context, "#9d9ea3"); oval(context, 0, -1.5, 1.4, 0.9, -0.15); context.fill();
  fill(context, "#6f7077", 0.6); oval(context, -0.3, -1.4, 0.9, 0.45); context.fill();
  stroke(context, INK, 0.28, 0.75); oval(context, 0, -1.5, 1.4, 0.9, -0.15); context.stroke();
  fill(context, "#80868f"); context.beginPath(); context.moveTo(-1.2, -1.6); context.lineTo(-2.2, -1.3); context.lineTo(-1.2, -1); context.closePath(); context.fill();
  const hx = 1.2, hy = frame ? -0.7 : -2.5;
  fill(context, "#6a6f7c"); oval(context, hx, hy, 0.55, 0.5); context.fill(); stroke(context, INK, 0.22, 0.8); context.stroke();
  stroke(context, "#d9a45c", 0.3); context.beginPath(); context.moveTo(hx + 0.5, hy); context.lineTo(hx + 0.95, hy + 0.15); context.stroke();
  context.globalAlpha = 1;
};
/** A pigeon in flight, seen from below with its wings up (frame 1) or down. */
const pigeonFly = (frame: number) => (context: Context) => {
  fill(context, "#9d9ea3"); oval(context, 0, 0, 1.3, 0.6); context.fill();
  stroke(context, "#b7b8bd", 1.1, 0.9); context.beginPath(); context.moveTo(-0.2, 0); context.lineTo(frame ? -0.5 : -0.9, frame ? -2.3 : 1.7); context.moveTo(0.2, 0); context.lineTo(frame ? 0.3 : 0.5, frame ? -2.4 : 1.8); context.stroke();
  stroke(context, INK, 0.3, 0.8); context.beginPath(); context.moveTo(-0.2, 0); context.lineTo(frame ? -0.5 : -0.9, frame ? -2.3 : 1.7); context.moveTo(0.2, 0); context.lineTo(frame ? 0.3 : 0.5, frame ? -2.4 : 1.8); context.stroke();
  fill(context, "#6a6f7c"); oval(context, 1.4, -0.1, 0.45, 0.4); context.fill();
  context.globalAlpha = 1;
};

/** A crow on the ground: black, hunched, its head up or pecking. */
const crow = (frame: number) => (context: Context) => {
  stroke(context, "#2a2624", 0.3); context.beginPath(); context.moveTo(-0.2, -0.9); context.lineTo(-0.2, 0); context.moveTo(0.4, -0.9); context.lineTo(0.5, 0); context.stroke();
  fill(context, "#2f2b2a"); oval(context, 0, -1.5, 1.4, 0.9, -0.15); context.fill();
  fill(context, "#1b1817", 0.7); oval(context, -0.3, -1.4, 0.9, 0.45); context.fill();
  stroke(context, INK, 0.28, 0.75); oval(context, 0, -1.5, 1.4, 0.9, -0.15); context.stroke();
  fill(context, "#1f1c1b"); context.beginPath(); context.moveTo(-1.2, -1.6); context.lineTo(-2.3, -1.2); context.lineTo(-1.2, -1); context.closePath(); context.fill();
  const hx = 1.2, hy = frame ? -0.7 : -2.5;
  fill(context, "#25211f"); oval(context, hx, hy, 0.55, 0.5); context.fill(); stroke(context, INK, 0.22, 0.8); context.stroke();
  stroke(context, "#4a4540", 0.34); context.beginPath(); context.moveTo(hx + 0.5, hy); context.lineTo(hx + 1.05, hy + 0.15); context.stroke();
  context.globalAlpha = 1;
};
/** A crow in flight, seen from below with its wings up (frame 1) or down. */
const crowFly = (frame: number) => (context: Context) => {
  fill(context, "#2a2624"); oval(context, 0, 0, 1.3, 0.6); context.fill();
  stroke(context, "#3a3532", 1.2, 0.95); context.beginPath(); context.moveTo(-0.2, 0); context.lineTo(frame ? -0.5 : -1, frame ? -2.5 : 1.9); context.moveTo(0.2, 0); context.lineTo(frame ? 0.3 : 0.6, frame ? -2.6 : 2); context.stroke();
  stroke(context, INK, 0.3, 0.8); context.beginPath(); context.moveTo(-0.2, 0); context.lineTo(frame ? -0.5 : -1, frame ? -2.5 : 1.9); context.moveTo(0.2, 0); context.lineTo(frame ? 0.3 : 0.6, frame ? -2.6 : 2); context.stroke();
  fill(context, "#1f1c1b"); oval(context, 1.4, -0.1, 0.45, 0.4); context.fill();
  context.globalAlpha = 1;
};

/** A small boat for a man with oars, sitting low: the oars forward and in (frame 1) or back and out. */
const rowboat = (frame: number) => (context: Context) => {
  stroke(context, palette.sea.ripple, 0.45, 0.7); context.beginPath(); context.moveTo(-6, 1.1); context.quadraticCurveTo(-1, 1.9, 5, 1); context.moveTo(-4.8, 2); context.quadraticCurveTo(0, 2.5, 3.6, 1.9); context.stroke();
  const hull = new Path2D(); hull.moveTo(-4.4, -1.5); hull.quadraticCurveTo(0, -0.9, 4.8, -2.1); hull.quadraticCurveTo(3.4, 0.9, 0, 0.9); hull.quadraticCurveTo(-3.8, 0.9, -4.4, -1.5); hull.closePath();
  fill(context, palette.homes.hull); context.fill(hull); fill(context, INK, 0.25); context.fillRect(-4.2, -0.1, 8.6, 1); stroke(context, INK, 0.5); context.stroke(hull);
  person(context, -0.6, -1.1, 3.6, CLOTH.brown, true);
  // Two oars to the near side, swung by the stroke.
  stroke(context, HORSE.mane, 0.4); context.beginPath(); context.moveTo(-0.4, -1.8); context.lineTo(frame ? 1.6 : -2.6, frame ? 1.2 : 1.4); context.stroke();
  stroke(context, palette.sea.ripple, 0.5, 0.8); context.beginPath(); context.arc(frame ? 1.6 : -2.6, frame ? 1.2 : 1.4, 0.7, 0, Math.PI); context.stroke();
  context.globalAlpha = 1;
};
/** A boat at its mooring: an empty hull with a furled sail laid along a short mast, a line to the quay. */
const moored = (_frame: number) => (context: Context) => {
  stroke(context, palette.sea.ripple, 0.45, 0.7); context.beginPath(); context.moveTo(-6.4, 1.2); context.quadraticCurveTo(-1, 2, 5.6, 1); context.moveTo(-5, 2.2); context.quadraticCurveTo(0, 2.8, 4.2, 2.1); context.stroke();
  const hull = new Path2D(); hull.moveTo(-5.2, -1.8); hull.quadraticCurveTo(0, -1, 5.6, -2.6); hull.quadraticCurveTo(4, 1, 0, 1); hull.quadraticCurveTo(-4.4, 1, -5.2, -1.8); hull.closePath();
  fill(context, palette.homes.hull); context.fill(hull); fill(context, INK, 0.28); context.fillRect(-5.2, -0.2, 10.6, 1.2); stroke(context, INK, 0.55); context.stroke(hull);
  fill(context, palette.homes.wood.shade, 0.6); context.fillRect(-3.4, -1.6, 6.4, 0.5);
  stroke(context, INK, 0.45); context.beginPath(); context.moveTo(0.6, -1.5); context.lineTo(0.6, -6); context.stroke();
  fill(context, palette.homes.sail); context.beginPath(); context.moveTo(-3, -2.1); context.lineTo(3.2, -2.5); context.lineTo(3, -3.3); context.lineTo(-3, -2.9); context.closePath(); context.fill(); stroke(context, INK, 0.3, 0.8); context.stroke();
  context.globalAlpha = 1;
};

/** The two pictures of each kind (see `K`), as the names they are registered under: the ships have one. */
export const LIFE_SPRITES: readonly (readonly [string, string])[] = KINDS.map(({ name }, kind): readonly [string, string] =>
  kind === K.SHIP1 ? ["g-ship1", "g-ship1"] : kind === K.SHIP2 ? ["g-ship2", "g-ship2"] : kind === K.SHIP3 ? ["g-ship3", "g-ship3"] : [`life-${name}-a`, `life-${name}-b`]);

/** How far each kind's picture reaches from its feet in every direction, in sprite units. The ships use `ROOM` of the sea sprites. */
const REACH: Partial<Record<number, number>> = {
  [K.CART]: 15, [K.RIDER]: 10, [K.WALKER]: 8, [K.WAGON]: 19, [K.SHEPHERD]: 9, [K.SHEEP]: 5, [K.FISHER]: 9, [K.BARGE]: 10,
  [K.FLOCK5]: 12, [K.FLOCK7]: 14, [K.FLOCK9]: 16, [K.GULL]: 5, [K.DEER]: 11, [K.WOLF]: 8, [K.GOAT]: 8, [K.DUCK]: 5, [K.COW]: 9,
  [K.TOWN1]: 7, [K.TOWN2]: 7, [K.TOWN3]: 7, [K.GUARD]: 11, [K.DOG]: 6, [K.CAT]: 4, [K.CATSIT]: 6, [K.CHICKEN]: 4, [K.PIGEON]: 4, [K.PIGEONFLY]: 4, [K.ROWBOAT]: 8, [K.MOORED]: 9, [K.CROW]: 4, [K.CROWFLY]: 4,
};

const DRAW: Partial<Record<number, (frame: number) => (context: Context) => void>> = {
  [K.CART]: cart, [K.RIDER]: rider, [K.WALKER]: (f) => walker(f, CLOTH.brown, true), [K.WAGON]: wagon, [K.SHEPHERD]: (f) => walker(f, CLOTH.grey, true, true), [K.SHEEP]: sheep,
  [K.FISHER]: fisher, [K.BARGE]: barge, [K.FLOCK5]: (f) => flock(5, f), [K.FLOCK7]: (f) => flock(7, f), [K.FLOCK9]: (f) => flock(9, f), [K.GULL]: gull,
  [K.DEER]: deer, [K.WOLF]: wolf, [K.GOAT]: goat, [K.DUCK]: duck, [K.COW]: cow,
  [K.TOWN1]: townsman(0), [K.TOWN2]: townsman(1), [K.TOWN3]: townsman(2), [K.GUARD]: guard, [K.DOG]: dog, [K.CAT]: cat, [K.CATSIT]: catSit, [K.CHICKEN]: chicken,
  [K.PIGEON]: pigeon, [K.PIGEONFLY]: pigeonFly, [K.ROWBOAT]: rowboat, [K.MOORED]: moored, [K.CROW]: crow, [K.CROWFLY]: crowFly,
};

KINDS.forEach((_, kind) => {
  const make = DRAW[kind], reach = REACH[kind];
  if (!make || reach === undefined) return;
  LIFE_SPRITES[kind].forEach((name, frame) => registerSprite(name, make(frame), reach));
});
