"use client";

import { memo, useEffect, useRef } from "react";
import { revealAt, type Reveal } from "../../lib/map-gen/reader";
import { creaturesIn, frameAt, K, KINDS, newPose, poseAt, zoomAlpha, type Life } from "../../lib/map-gen/life";
import { spriteImage, tilePixels, type View } from "./glyph-canvas";
import { LIFE_SPRITES } from "./life-sprites";

/**
 * The life of a sheet, drawn on one canvas over the glyphs and under the names: it covers `view` (what the camera shows, like the glyph tiles) and is
 * drawn in the sheet's own units. A frame is `drawImage` calls from cached sprites, one per creature in view, and nothing else: where each creature is
 * comes from `poseAt` (a pure function of time), so there is no state to keep, and React is never asked to render for a frame. The loop runs only while
 * the tab is shown, also through a wheel, pinch or drag (the canvas is part of the terrain and moves with it; a frame costs about a millisecond), and
 * the user has not asked for reduced motion, in which case one still frame is drawn. Frames are at most about 30 a second.
 */

/** Milliseconds between frames. */
export const FRAME_MS = 32;
/** The time of the still frame under reduced motion, seconds. */
export const STILL_TIME = 41;
/** How much smaller creatures are (sheet px) as the camera zooms in, so on screen they only grow a little: size is zoom to the power of this (the world's; a `Life` says its own). */
export const SIZE_ZOOM = -0.7;
/** Where a flock's shadow falls from it, sheet px: to the south east, away from the light. */
const SHADOW = [3.4, 5.2] as const;

/** Frame costs in ms are pushed here when a page sets `window.__lifeProfile = []`, for measuring. */
type Profile = { __lifeProfile?: number[] };

export const LifeCanvas = memo(function LifeCanvas({ life, width, height, view, pixelScale, zoom, reveal }: {
  life: Life; width: number; height: number; view?: View; pixelScale: number; zoom: number;
  /** The reading map's open ground: a creature shows only as far as the ground it stands on is open (see `Reveal`). */
  reveal?: Reveal;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const x0 = view?.x0 ?? 0, y0 = view?.y0 ?? 0, x1 = view?.x1 ?? width, y1 = view?.y1 ?? height;
  useEffect(() => {
    const element = canvas.current;
    if (!element || !(pixelScale > 0) || !(x1 > x0) || !(y1 > y0)) return;
    const context = element.getContext("2d");
    if (!context) return;
    // The canvas covers the view at the sheet's resolution, at most twice the screen's; a huge view is drawn a little coarser.
    let res = pixelScale * Math.min(window.devicePixelRatio || 1, 2);
    res = Math.min(res, 4096 / (x1 - x0), 4096 / (y1 - y0));
    element.width = tilePixels(x1 - x0, res); element.height = tilePixels(y1 - y0, res);
    Object.assign(element.style, { left: `${x0 / width * 100}%`, top: `${y0 / height * 100}%`, width: `${(x1 - x0) / width * 100}%`, height: `${(y1 - y0) / height * 100}%` });

    // A city's people are drawn smaller than the road's travellers (`unit`), and show from a nearer view (`reveal`).
    const size = zoom ** life.shrink * life.unit;
    // A picture of each kind, made (once, then cached by the glyph canvas) for the size it is drawn at, and how much of the kind shows at this zoom.
    const pictures = KINDS.map((_, kind) => LIFE_SPRITES[kind].map((name) => spriteImage(name, res * size * (kind >= K.SHIP1 && kind <= K.SHIP3 ? 1.5 : 1.2))));
    const shown = KINDS.map((info) => zoomAlpha(info, zoom / life.reveal));
    const area = { x0, y0, x1, y1 };
    const active = creaturesIn(life, area, 16).filter((i) => shown[life.kind[i]] > 0.01);
    const n = active.length, order = new Int32Array(n), ys = new Float32Array(n), xs = new Float32Array(n), dxs = new Float32Array(n), dys = new Float32Array(n), alphas = new Float32Array(n), frames = new Uint8Array(n), who = new Int32Array(n), shapes = new Uint8Array(n);
    const dirty = new Float32Array(4 * n);
    let dirtyCount = 0;
    const pose = newPose();
    const profile = (window as unknown as Profile).__lifeProfile;

    const draw = (t: number) => {
      const began = profile ? performance.now() : 0;
      for (let d = 0; d < dirtyCount; d++) context.clearRect(dirty[4 * d], dirty[4 * d + 1], dirty[4 * d + 2], dirty[4 * d + 3]);
      dirtyCount = 0;
      context.setTransform(1, 0, 0, 1, 0, 0);
      let count = 0;
      for (let a = 0; a < n; a++) {
        const i = active[a], kind = life.kind[i];
        poseAt(life, i, t, pose);
        const alpha = pose.alpha * shown[kind] * (reveal ? revealAt(reveal, pose.x, pose.y) : 1);
        if (alpha < 0.03 || pose.x < x0 - 16 || pose.x > x1 + 16 || pose.y < y0 - 16 || pose.y > y1 + 16) continue;
        // What it is drawn as: a bird that has taken off is another picture.
        const shape = pose.air ? KINDS[kind].flies ?? kind : kind;
        who[count] = i; xs[count] = pose.x; ys[count] = pose.y; dxs[count] = pose.dx; dys[count] = pose.dy; alphas[count] = alpha; shapes[count] = shape;
        frames[count] = frameAt(KINDS[shape], i, t, pose.pace);
        // In the air last, the rest by how far down the sheet they stand, so what is nearer is in front: an insertion sort of a list that hardly changes.
        const air = KINDS[shape].air ? 1e5 : 0, key = ys[count] + air;
        let j = count;
        while (j > 0 && ys[order[j - 1]] + (KINDS[shapes[order[j - 1]]].air ? 1e5 : 0) > key) { order[j] = order[j - 1]; j--; }
        order[j] = count;
        count++;
      }
      const put = (c: number, offX: number, offY: number, fade: number) => {
        const i = who[c], kind = shapes[c], picture = pictures[kind][frames[c]];
        if (!picture) return;
        const info = KINDS[kind], scale = size * life.size[i];
        // A boat or a bird comes about by narrowing; the rest turn at once.
        const turn = info.turns ? Math.max(-1, Math.min(1, dxs[c] * 2.5)) : dxs[c] < 0 ? -1 : 1, flip = Math.abs(turn) < 0.12 ? (turn < 0 ? -0.12 : 0.12) : turn;
        const cx = (xs[c] + offX - x0) * res, cy = (ys[c] + offY - y0) * res, r = picture.reach * scale * res + 2;
        context.globalAlpha = alphas[c] * fade;
        if (info.tilts) {
          // Turned to the way it heads: the picture faces right, so a heading to the left is the mirror image, tilted by the reversed heading.
          const s = dxs[c] < 0 ? -1 : 1, tilt = Math.atan2(dys[c] * s, dxs[c] * s), cos = Math.cos(tilt) * res * scale, sin = Math.sin(tilt) * res * scale;
          context.setTransform(cos * s, sin * s, -sin, cos, cx, cy);
        } else context.setTransform(res * scale * flip, 0, 0, res * scale, cx, cy);
        context.drawImage(picture.image, -picture.reach, -picture.reach, picture.side, picture.side);
        if (dirtyCount < n) { dirty[4 * dirtyCount] = Math.floor(cx - r - SHADOW[0] * res); dirty[4 * dirtyCount + 1] = Math.floor(cy - r - 1); dirty[4 * dirtyCount + 2] = Math.ceil(2 * r + SHADOW[0] * res + 2); dirty[4 * dirtyCount + 3] = Math.ceil(2 * r + SHADOW[1] * res + 2); dirtyCount++; }
      };
      // The shadows of what flies, then the rest.
      for (let c = 0; c < count; c++) if (KINDS[shapes[c]].air && shapes[c] !== K.GULL) put(c, SHADOW[0] * size, SHADOW[1] * size, 0.14);
      for (let o = 0; o < count; o++) put(order[o], 0, 0, 1);
      context.globalAlpha = 1;
      context.setTransform(1, 0, 0, 1, 0, 0);
      if (profile) profile.push(performance.now() - began);
    };

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, last = 0;
    const clock = () => performance.now() / 1000 + 40;
    const tick = (now: number) => { frame = requestAnimationFrame(tick); if (now - last >= FRAME_MS - 2) { last = now; draw(clock()); } };
    const sync = () => {
      cancelAnimationFrame(frame); frame = 0;
      if (reduced.matches) { draw(STILL_TIME); return; }
      if (document.visibilityState === "visible") frame = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", sync);
    reduced.addEventListener("change", sync);
    // The first frame at once, so a settled view is never blank for a frame.
    draw(reduced.matches ? STILL_TIME : clock());
    sync();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
    };
  }, [life, width, height, x0, y0, x1, y1, pixelScale, zoom, reveal]);
  return (
    <div data-layer="life" aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none", userSelect: "none" }}>
      <canvas ref={canvas} style={{ position: "absolute", display: "block", pointerEvents: "none", userSelect: "none" }} />
    </div>
  );
});
