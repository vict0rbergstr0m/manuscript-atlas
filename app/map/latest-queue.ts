/** One job at a time, and only the newest of the rest: a job pushed while another runs waits, and a later push replaces it. */
export function latestQueue<Job>(start: (id: number, job: Job) => void) {
  let seq = 0, running: number | undefined, waiting: { job: Job } | undefined;
  const begin = (job: Job) => { running = ++seq; start(running, job); };
  return {
    push(job: Job) { if (running === undefined) begin(job); else waiting = { job }; },
    /** A job ended. True when its result is the newest, false when it is stale or unknown and must be dropped. Starts the waiting job. */
    finish(id: number) {
      if (id !== running) return false;
      running = undefined;
      const next = waiting;
      waiting = undefined;
      if (next) begin(next.job);
      return !next;
    },
    /** The job being run or waiting, which makes the page show an older map. */
    get busy() { return running !== undefined; },
    /** Forget everything, as when the worker is gone. */
    reset() { running = undefined; waiting = undefined; },
  };
}
