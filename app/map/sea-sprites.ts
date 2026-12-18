import { palette } from "../../lib/map-style";
import { registerSprite, type Context } from "./glyph-canvas";

/**
 * The ships and creatures of the open sea, drawn by code in the palette: three sailing ships (side on, bow to the right), two sea serpents with
 * their coils breaking the water and a whale with its spout. Small and inked; light comes from the upper left, so each sail and hull is lit on the
 * left and shaded on the right. Registered under the names `seaLife` places.
 */

const INK = palette.ink.base;
const stroke = (context: Context, color: string, width: number, alpha = 1) => {
  context.strokeStyle = color; context.lineWidth = width; context.lineCap = "round"; context.lineJoin = "round"; context.globalAlpha = alpha;
};
const fill = (context: Context, color: string, alpha = 1) => { context.fillStyle = color; context.globalAlpha = alpha; };

/** The short lines of water broken by something standing in it: a few strokes either side, at `y`. */
function wake(context: Context, x0: number, x1: number, y: number, lines = 3) {
  stroke(context, palette.sea.ripple, 0.7, 0.75);
  context.beginPath();
  for (let i = 0; i < lines; i++) {
    const a = x0 + i * 2.6, b = x1 - i * 2.4, dy = y + i * 1.7 + 0.8;
    context.moveTo(a, dy); context.quadraticCurveTo((a + b) / 2, dy + 0.9, b, dy - 0.2);
  }
  context.stroke();
}

/** A ship with `masts` masts, `length` long: a hull that sweeps up at the bow, square sails that belly in the wind, a pennant at the top. */
function drawShip(context: Context, masts: number, length: number, sailHeight: number) {
  const h = length / 2, deck = -1;
  wake(context, -h - 5, h + 2, 3.4);
  // The hull: sheer rising to the bow on the right, a rounded stern castle on the left.
  const hull = new Path2D();
  hull.moveTo(-h, deck - 2.2); hull.lineTo(-h + 2, deck - 2.2); hull.lineTo(-h + 2.4, deck);
  hull.quadraticCurveTo(0, deck + 0.6, h - 1, deck - 1.4); hull.quadraticCurveTo(h + 2.4, deck - 3.2, h + 4, deck - 4.6);
  hull.quadraticCurveTo(h + 1.5, 4.2, h - 4, 4.4); hull.lineTo(-h + 4, 4.4); hull.quadraticCurveTo(-h, 3, -h, deck - 2.2); hull.closePath();
  fill(context, palette.homes.hull); context.fill(hull);
  // The side in shadow: the lower and the right of the hull, then a lighter strake along the deck.
  context.save(); context.clip(hull);
  fill(context, INK, 0.28); context.fillRect(-h - 2, 1.6, length + 12, 4);
  fill(context, INK, 0.16); context.fillRect(h * 0.35, deck - 6, h, 12);
  fill(context, palette.paper.light, 0.35); context.fillRect(-h, deck - 1.8, length + 8, 0.9);
  context.restore();
  stroke(context, INK, 0.8); context.stroke(hull);
  // Rail and ports.
  stroke(context, INK, 0.5, 0.7); context.beginPath();
  for (let i = 0; i < Math.floor(length / 7); i++) { const px = -h + 5 + i * 6.4; context.moveTo(px, 1.3); context.lineTo(px + 1.3, 1.3); }
  context.stroke();
  // Bowsprit.
  stroke(context, INK, 0.8); context.beginPath(); context.moveTo(h + 3.4, deck - 4); context.lineTo(h + 9, deck - 7); context.stroke();

  const span = length - 12;
  for (let m = 0; m < masts; m++) {
    const x = masts === 1 ? 0 : -span / 2 + 2 + (span - 4) * (m / (masts - 1)) + (m === 0 ? 0 : -1);
    const top = deck - sailHeight * (m === masts - 1 && masts > 1 ? 0.78 : 1);
    stroke(context, INK, 0.9); context.beginPath(); context.moveTo(x, deck); context.lineTo(x, top - 1); context.stroke();
    // The sail: a square one on a yard, its foot and sides bellied toward the bow.
    const w = Math.min(length / (masts + 0.4) * 0.5, 9), y0 = top + 1.2, y1 = deck - 3.4, belly = 1.9;
    const sail = new Path2D();
    sail.moveTo(x - w, y0); sail.lineTo(x + w, y0);
    sail.quadraticCurveTo(x + w + belly, (y0 + y1) / 2, x + w * 0.85, y1);
    sail.quadraticCurveTo(x, y1 + belly * 0.8, x - w * 0.85, y1);
    sail.quadraticCurveTo(x - w + belly * 0.5, (y0 + y1) / 2, x - w, y0); sail.closePath();
    fill(context, palette.homes.sail); context.fill(sail);
    context.save(); context.clip(sail);
    fill(context, INK, 0.2); context.fillRect(x + w * 0.25, y0 - 1, w * 2, y1 - y0 + 4);
    stroke(context, INK, 0.4, 0.45); context.beginPath(); context.moveTo(x - w, (y0 + y1) / 2); context.quadraticCurveTo(x, (y0 + y1) / 2 + belly, x + w, (y0 + y1) / 2); context.stroke();
    context.restore();
    stroke(context, INK, 0.7); context.stroke(sail);
    stroke(context, INK, 0.8); context.beginPath(); context.moveTo(x - w - 0.8, y0); context.lineTo(x + w + 0.8, y0); context.stroke();
    // A pennant streams from the top of the mast, away from the wind.
    if (m === masts - 1 || masts === 1) {
      fill(context, palette.homes.flag);
      context.beginPath(); context.moveTo(x, top - 1); context.quadraticCurveTo(x - 3, top - 2.4, x - 6.5, top - 1.4); context.quadraticCurveTo(x - 3.5, top - 0.4, x, top + 0.8); context.closePath(); context.fill();
    }
  }
  context.globalAlpha = 1;
}

registerSprite("g-ship1", (context) => drawShip(context, 1, 24, 16), 20);
registerSprite("g-ship2", (context) => drawShip(context, 2, 32, 17), 26);
registerSprite("g-ship3", (context) => drawShip(context, 3, 40, 20), 31);

const SERPENT = { lit: "#6d8f6a", body: palette.marsh.reed, shade: "#3e5640" };

/** A hump of a serpent's body breaking the water: lit on its left, with scale marks along it and a ripple round its foot. */
function hump(context: Context, x: number, width: number, height: number) {
  const body = new Path2D();
  body.moveTo(x - width / 2, 0); body.bezierCurveTo(x - width / 2, -height * 1.15, x + width / 2, -height * 1.15, x + width / 2, 0); body.closePath();
  fill(context, SERPENT.body); context.fill(body);
  context.save(); context.clip(body);
  fill(context, SERPENT.lit, 0.9); context.beginPath(); context.ellipse(x - width * 0.2, -height * 0.7, width * 0.25, height * 0.45, -0.4, 0, Math.PI * 2); context.fill();
  fill(context, SERPENT.shade, 0.75); context.beginPath(); context.ellipse(x + width * 0.45, -height * 0.2, width * 0.28, height * 0.9, 0.2, 0, Math.PI * 2); context.fill();
  // Scales: little arcs in rows.
  stroke(context, INK, 0.4, 0.5); context.beginPath();
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
    const sx = x - width * 0.32 + c * width * 0.21 + (r % 2) * width * 0.1, sy = -height * 0.78 + r * height * 0.26;
    context.moveTo(sx - 0.9, sy); context.quadraticCurveTo(sx, sy + 1.1, sx + 0.9, sy);
  }
  context.stroke();
  context.restore();
  stroke(context, INK, 0.8); context.stroke(body);
  // The line of the water across its foot, and the ring it makes.
  stroke(context, palette.paper.light, 0.8, 0.85); context.beginPath(); context.moveTo(x - width / 2 - 1, 0.2); context.lineTo(x + width / 2 + 1, 0.2); context.stroke();
  stroke(context, palette.sea.ripple, 0.6, 0.7); context.beginPath(); context.ellipse(x, 0.9, width / 2 + 2.4, 1.6, 0, 0, Math.PI); context.stroke();
}

/** The head and neck at `x`, `lift` high, turned to face left. */
function head(context: Context, x: number, lift: number, jaw: number) {
  const neck = new Path2D();
  neck.moveTo(x + 3, 0); neck.bezierCurveTo(x + 3.2, -lift * 0.7, x + 1.5, -lift * 0.95, x - 1.2, -lift);
  neck.lineTo(x - 5.6, -lift + 1.6 + jaw * 0.2); neck.quadraticCurveTo(x - 6.4, -lift + 3 + jaw, x - 4.6, -lift + 3.6 + jaw);
  neck.quadraticCurveTo(x - 1.4, -lift + 3.2, x - 1.6, -lift + 5); neck.bezierCurveTo(x - 1.4, -lift * 0.55, x - 2.2, -lift * 0.3, x - 3, 0); neck.closePath();
  fill(context, SERPENT.body); context.fill(neck);
  context.save(); context.clip(neck);
  fill(context, SERPENT.lit, 0.9); context.fillRect(x - 8, -lift - 2, 5, lift + 3);
  fill(context, SERPENT.shade, 0.7); context.fillRect(x + 1.4, -lift - 2, 4, lift + 3);
  context.restore();
  stroke(context, INK, 0.8); context.stroke(neck);
  // The eye, a frill behind it, and the mouth.
  fill(context, palette.paper.light); context.beginPath(); context.arc(x - 2.4, -lift + 1.5, 0.9, 0, Math.PI * 2); context.fill();
  fill(context, INK); context.beginPath(); context.arc(x - 2.6, -lift + 1.5, 0.45, 0, Math.PI * 2); context.fill();
  stroke(context, palette.accent.base, 0.7, 0.9); context.beginPath();
  for (const dy of [0, 1.4, 2.8]) { context.moveTo(x + 0.4, -lift + 0.4 + dy); context.lineTo(x + 2.6, -lift - 0.8 + dy * 1.1); }
  context.stroke();
  stroke(context, INK, 0.5, 0.85); context.beginPath(); context.moveTo(x - 5.4, -lift + 2.7 + jaw * 0.5); context.lineTo(x - 2.6, -lift + 3 + jaw * 0.6); context.stroke();
  context.globalAlpha = 1;
}

/** A serpent with its head up and two coils behind it. */
registerSprite("g-serpent1", (context) => {
  hump(context, 2, 10, 5.5); hump(context, 12.5, 8, 4.2);
  head(context, -9, 11, 0.4);
  // The tip of the tail.
  stroke(context, SERPENT.shade, 1.4); context.beginPath(); context.moveTo(16.5, -0.4); context.quadraticCurveTo(20, -3.6, 22, -1.4); context.stroke();
  stroke(context, INK, 0.5, 0.8); context.beginPath(); context.moveTo(16.5, -0.9); context.quadraticCurveTo(20, -4.4, 22.4, -1.8); context.stroke();
  wake(context, -16, 20, 1.2, 2);
}, 24);

/** A serpent with its head low over the water and three small coils, a fin on each. */
registerSprite("g-serpent2", (context) => {
  hump(context, -2, 8, 4); hump(context, 7.5, 9, 5); hump(context, 17, 6, 3);
  head(context, -12, 8, 0.2);
  stroke(context, INK, 0.6); context.beginPath();
  for (const x of [-2, 7.5, 17]) { context.moveTo(x - 1.2, -(x === 7.5 ? 5.6 : 4.2)); context.lineTo(x - 0.4, -(x === 7.5 ? 8.4 : 6.8)); context.lineTo(x + 1.6, -(x === 7.5 ? 5.4 : 4)); }
  context.stroke();
  wake(context, -18, 22, 1.2, 2);
}, 24);

/** A whale with its back out of the water, a spout rising before it and its tail up behind. */
registerSprite("g-whale", (context) => {
  wake(context, -17, 19, 0.6, 2);
  const back = new Path2D();
  back.moveTo(-12, 0.8); back.bezierCurveTo(-13, -5.6, -4, -7.6, 3, -6.2); back.bezierCurveTo(8, -5.2, 11, -3, 13.5, -1.6);
  // The tail stock and the two flukes.
  back.quadraticCurveTo(15.5, -3.5, 17, -9); back.quadraticCurveTo(18.5, -7, 19.5, -9.8); back.quadraticCurveTo(20, -4, 16, -0.6);
  back.quadraticCurveTo(14, 0.8, 10, 0.8); back.closePath();
  fill(context, "#46606f"); context.fill(back);
  context.save(); context.clip(back);
  fill(context, "#7f9aa6", 0.85); context.beginPath(); context.ellipse(-3, -5.6, 8, 2.4, -0.1, 0, Math.PI * 2); context.fill();
  fill(context, INK, 0.28); context.fillRect(6, -10, 16, 12);
  // The pale throat grooves.
  stroke(context, palette.paper.light, 0.5, 0.6); context.beginPath();
  for (let i = 0; i < 4; i++) { context.moveTo(-10.5 + i * 0.4, -0.2 - i * 0.2); context.quadraticCurveTo(-5, 0.2 - i * 0.3, 1 - i, -0.2 - i * 0.2); }
  context.stroke();
  context.restore();
  stroke(context, INK, 0.8); context.stroke(back);
  // The eye and the blowhole.
  fill(context, palette.paper.light); context.beginPath(); context.arc(-9.4, -2, 0.7, 0, Math.PI * 2); context.fill();
  // The spout: three feathered strokes and the drops.
  stroke(context, palette.paper.light, 1.5, 0.95); context.beginPath();
  context.moveTo(-4, -6.4); context.quadraticCurveTo(-4.4, -12, -4, -15);
  context.moveTo(-4, -14); context.quadraticCurveTo(-7, -15.5, -8.6, -12.6);
  context.moveTo(-4, -14); context.quadraticCurveTo(-1, -15.6, 0.6, -12.4);
  context.stroke();
  stroke(context, INK, 0.45, 0.65); context.beginPath();
  context.moveTo(-4.9, -6.4); context.quadraticCurveTo(-5.3, -12, -4.9, -15.2);
  context.moveTo(-3.1, -6.4); context.quadraticCurveTo(-3.5, -12, -3.1, -15.2);
  context.stroke();
  fill(context, palette.paper.light, 0.9);
  for (const [x, y] of [[-9, -11], [1.2, -11.2], [-6.6, -16], [-1.6, -16.4]]) { context.beginPath(); context.arc(x, y, 0.55, 0, Math.PI * 2); context.fill(); }
  context.globalAlpha = 1;
}, 26);
