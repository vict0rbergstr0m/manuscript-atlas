import { useCallback, useEffect, useRef, useState } from "react";
import { answer, build, type Answers, type BuildRequest, type EngineMessage, type EngineReply, type Query } from "./engine-run";
import { latestQueue } from "./latest-queue";

type Ask = { query: Query; resolve: (value: unknown) => void; reject: (error: Error) => void };
/** The live worker, if there is one, with the builds and questions it has not answered. */
type Link = { worker?: Worker; builds: ReturnType<typeof latestQueue<BuildRequest>>; asks: Map<number, Ask>; next: number };
const same = (a: BuildRequest, b: BuildRequest) => a.input === b.input && a.cityId === b.cityId && a.cityZoom === b.cityZoom;

/**
 * The solved map for an input. The first build of a mount is made on the main thread, so the page never starts empty; later ones go to a worker so an edit does not freeze the page, and until one lands the last map stays. Without a worker, or if it fails, everything is built here as before.
 */
export function useMapEngine(input: BuildRequest["input"], cityId?: string, cityZoom?: number) {
  const request: BuildRequest = { input, cityId, cityZoom };
  const [shown, setShown] = useState(() => ({ built: build(request), request }));
  const [pending, setPending] = useState(false);
  const wanted = useRef(request), showing = useRef(shown.request), link = useRef<Link>(undefined);
  wanted.current = request;
  showing.current = shown.request;

  useEffect(() => {
    const sent = new Map<number, BuildRequest>();
    let worker: Worker | undefined;
    const land = (from: BuildRequest, built: ReturnType<typeof build>) => { setShown({ built, request: from }); setPending(!same(from, wanted.current)); };
    const builds = latestQueue<BuildRequest>((id, job) => {
      sent.set(id, job);
      worker!.postMessage({ id, op: "build", request: job } satisfies EngineMessage);
    });
    const mine: Link = { builds, asks: new Map(), next: 1 };
    // Whatever the worker cannot do is done here, newest request first.
    const giveUp = () => {
      worker?.terminate();
      mine.worker = worker = undefined;
      builds.reset();
      sent.clear();
      for (const [id, ask] of mine.asks) {
        mine.asks.delete(id);
        try { ask.resolve(answer(ask.query)); } catch (error) { ask.reject(error as Error); }
      }
      land(wanted.current, build(wanted.current));
    };
    try { worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" }); } catch { worker = undefined; }
    if (worker) {
      worker.onerror = giveUp;
      worker.onmessageerror = giveUp;
      worker.onmessage = ({ data }: MessageEvent<EngineReply>) => {
        const ask = mine.asks.get(data.id);
        if (ask) {
          mine.asks.delete(data.id);
          if ("error" in data) ask.reject(new Error(data.error)); else if ("answer" in data) ask.resolve(data.answer);
          return;
        }
        const job = sent.get(data.id);
        sent.delete(data.id);
        const newest = builds.finish(data.id);
        if ("error" in data) giveUp(); else if (job && newest && "built" in data) land(job, data.built);
      };
    }
    mine.worker = worker;
    link.current = mine;
    return () => { worker?.terminate(); builds.reset(); link.current = undefined; };
  }, []);

  useEffect(() => {
    if (same(wanted.current, showing.current)) return setPending(false);
    const now = link.current;
    if (!now?.worker) { setShown({ built: build(wanted.current), request: wanted.current }); return setPending(false); }
    setPending(true);
    now.builds.push(wanted.current);
  }, [input, cityId, cityZoom]);

  const ask = useCallback(<K extends Query["kind"]>(query: Extract<Query, { kind: K }>) => new Promise<Answers[K]>((resolve, reject) => {
    const now = link.current;
    if (!now?.worker) { try { resolve(answer(query)); } catch (error) { reject(error); } return; }
    const id = -now.next++; // builds count up from 1, questions down from -1, so replies never mix
    now.asks.set(id, { query, resolve: resolve as Ask["resolve"], reject });
    now.worker.postMessage({ id, op: "ask", query } satisfies EngineMessage);
  }), []);

  return { world: shown.built.world, city: shown.built.city, pending, ask };
}
