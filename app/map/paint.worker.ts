/// <reference lib="webworker" />
import type { ReliefGrid } from "../../lib/map-gen";
import { paintBase } from "../../lib/map-style";

/** Paints the base of a world off the main thread: 35 ms warm and 100 ms cold there would stall a terrain edit. Answers with a PNG where
 * the worker has OffscreenCanvas, else with the raw pixels for the page to encode. */
export type PaintRequest = { id: number; relief: ReliefGrid; width: number; height: number };
export type PaintReply = { id: number; blob?: Blob; pixels?: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }; error?: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async ({ data }: MessageEvent<PaintRequest>) => {
  try {
    const pixels = paintBase(data.relief, data.width, data.height);
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(pixels.width, pixels.height), context = canvas.getContext("2d");
      if (context) {
        context.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
        scope.postMessage({ id: data.id, blob: await canvas.convertToBlob() } satisfies PaintReply);
        return;
      }
    }
    scope.postMessage({ id: data.id, pixels } satisfies PaintReply, [pixels.data.buffer]);
  } catch (error) {
    scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) } satisfies PaintReply);
  }
};
