/// <reference lib="webworker" />
import { answer, build, type EngineMessage, type EngineReply } from "./engine-run";

/** The map engine off the main thread. It keeps the engine's caches, so building on the same inputs stays cheap. */
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<EngineMessage>) => {
  let reply: EngineReply;
  try {
    reply = data.op === "build" ? { id: data.id, built: build(data.request) } : { id: data.id, answer: answer(data.query) };
  } catch (error) {
    reply = { id: data.id, error: error instanceof Error ? error.message : String(error) };
  }
  scope.postMessage(reply);
};
