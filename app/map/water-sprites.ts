import { palette } from "../../lib/map-style";
import { registerSprite, type Context } from "./glyph-canvas";

/**
 * The small marks of water and marsh, drawn by code: three waves for open sea and, for a marsh, a tuft of reeds and a pool. Hand-drawn in
 * feel (curves that end in a flick, no two alike), in the palette's own colours. Registered under the names the world's glyphs use.
 */

const pen = (context: Context, color: string, width: number, alpha = 1) => {
  context.strokeStyle = color; context.lineWidth = width; context.lineCap = "round"; context.lineJoin = "round"; context.globalAlpha = alpha;
  context.beginPath();
};

/** A long swell with a flick at the end. */
registerSprite("g-wave1", (context) => {
  pen(context, palette.sea.wave, 1);
  context.moveTo(-8, 0.5); context.quadraticCurveTo(-5, -3.4, -1.5, -0.4); context.quadraticCurveTo(1.5, 2.4, 4.5, -0.8); context.quadraticCurveTo(6.2, -2.6, 8, -1.6);
  context.stroke();
}, 10);

/** A swell with a short one below it. */
registerSprite("g-wave2", (context) => {
  pen(context, palette.sea.wave, 1);
  context.moveTo(-7, -1.5); context.quadraticCurveTo(-3.8, -5, -0.5, -1.8); context.quadraticCurveTo(1.6, 0.2, 4, -1.3);
  context.moveTo(-3, 3.6); context.quadraticCurveTo(-0.5, 1, 2.4, 3.2);
  context.stroke();
}, 10);

/** Three small humps in a row, the last lower. */
registerSprite("g-wave3", (context) => {
  pen(context, palette.sea.wave, 0.9, 0.9);
  context.moveTo(-9, 1); context.quadraticCurveTo(-7, -2.6, -4.6, 0.4); context.quadraticCurveTo(-2.6, -2.8, -0.4, 0.5); context.quadraticCurveTo(1.6, -2, 3.4, 1.2); context.quadraticCurveTo(4.6, 2.4, 6.8, 2);
  context.stroke();
}, 10);

/** A tuft of reeds standing in a little water, one with a seed head. */
registerSprite("g-reed", (context) => {
  pen(context, palette.marsh.reed, 1);
  context.moveTo(-1.2, 3); context.quadraticCurveTo(-3, -1, -5.2, -4.4);
  context.moveTo(0, 3); context.quadraticCurveTo(-0.4, -2.5, -1, -7.6);
  context.moveTo(1.2, 3); context.quadraticCurveTo(2.4, -1.5, 4.6, -5.2);
  context.moveTo(2.4, 3); context.quadraticCurveTo(4.4, 0, 6.8, -1.4);
  context.stroke();
  pen(context, palette.marsh.reed, 1.7);
  context.moveTo(-1, -6.2); context.lineTo(-1.1, -8.2);
  context.stroke();
  pen(context, palette.marsh.water, 0.8, 0.8);
  context.moveTo(-6.5, 3.6); context.lineTo(-2.5, 3.6); context.moveTo(2.5, 3.9); context.lineTo(7, 3.9);
  context.stroke();
}, 11);

/** A pool: a few short level strokes of water, and a blade or two beside it. */
registerSprite("g-bog", (context) => {
  pen(context, palette.marsh.water, 0.95, 0.9);
  context.moveTo(-5, -2.8); context.lineTo(0.6, -2.8);
  context.moveTo(-7.6, 0); context.lineTo(-0.4, 0); context.moveTo(2, 0); context.lineTo(6.6, 0);
  context.moveTo(-4.2, 2.8); context.lineTo(1.4, 2.8);
  context.stroke();
  pen(context, palette.marsh.reed, 0.9, 0.9);
  context.moveTo(5.4, -1); context.lineTo(5.8, -5.4); context.moveTo(6.6, -1); context.lineTo(8, -4.4);
  context.stroke();
}, 10);
