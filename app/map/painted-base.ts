import { useEffect, useRef, useState } from "react";
import type { World } from "../../lib/map-gen";
import { paintBase, type Pixels } from "../../lib/map-style";
import type { PaintReply, PaintRequest } from "./paint.worker";

/**
 * The painted base of a world (see lib/map-style/wash.ts): made once, as a picture, and shown under the ink. It depends on the ground alone, so an
 * edit that leaves the ground as it is (a road, a name, a town) keeps the picture, and while a new ground paints the old picture stays.
 */
export type BaseImage = { href: string; width: number; height: number };

/** The picture as an object URL. */
function toUrl(pixels: Pixels) {
  return new Promise<string | null>((done) => {
    const canvas = document.createElement("canvas");
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const context = canvas.getContext("2d");
    if (!context) { done(null); return; }
    context.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    canvas.toBlob((blob) => done(blob ? URL.createObjectURL(blob) : null));
  });
}

/** One painter for the page, made on first use; null where a worker cannot be made, and then the page paints (see `paint`). */
let painter: { worker: Worker; next: number; waiting: Map<number, (reply: PaintReply) => void> } | null | undefined;
function painterOf() {
  if (painter !== undefined) return painter;
  try {
    const worker = new Worker(new URL("./paint.worker.ts", import.meta.url), { type: "module" }), waiting = new Map<number, (reply: PaintReply) => void>();
    worker.onmessage = ({ data }: MessageEvent<PaintReply>) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
    // A worker that fails gives its waiting pictures back to the page, and is not tried again.
    worker.onerror = () => { painter = null; for (const done of waiting.values()) done({ id: -1, error: "worker failed" }); waiting.clear(); };
    painter = { worker, next: 1, waiting };
  } catch { painter = null; }
  return painter;
}
/** The picture of a ground as an object URL, painted in the worker if there is one, else here. */
async function paint(relief: World["relief"], width: number, height: number): Promise<string | null> {
  const here = () => toUrl(paintBase(relief, width, height)), worker = painterOf();
  if (!worker) return here();
  const id = worker.next++;
  const reply = await new Promise<PaintReply>((done) => { worker.waiting.set(id, done); worker.worker.postMessage({ id, relief, width, height } satisfies PaintRequest); });
  if (reply.blob) return URL.createObjectURL(reply.blob);
  if (reply.pixels) return toUrl(reply.pixels);
  return here();
}

/** The picture of a world's ground, undefined until the first is made; nothing is made while `enabled` is false. */
export function usePaintedBase(world: World, enabled = true): BaseImage | undefined {
  const [image, setImage] = useState<{ key: string; base: BaseImage }>();
  const current = useRef<string | undefined>(undefined);
  const { relief, width, height } = world, latest = useRef(relief);
  latest.current = relief;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const key = latest.current.key;
    paint(latest.current, width, height).then((href) => {
      if (!href) return;
      if (!live) { URL.revokeObjectURL(href); return; }
      const old = current.current;
      current.current = href;
      setImage({ key, base: { href, width, height } });
      // The old picture goes once the new one is on screen.
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    });
    return () => { live = false; };
  }, [relief.key, width, height, enabled]);
  useEffect(() => () => { if (current.current) URL.revokeObjectURL(current.current); }, []);
  return enabled ? image?.base : undefined;
}
