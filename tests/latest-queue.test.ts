import { describe, expect, it } from "vitest";
import { latestQueue } from "../app/map/latest-queue";

const setup = () => {
  const started: [number, string][] = [];
  return { started, queue: latestQueue<string>((id, job) => started.push([id, job])) };
};

describe("latest queue", () => {
  it("starts a job at once when idle", () => {
    const { queue, started } = setup();
    queue.push("a");
    expect(started).toEqual([[1, "a"]]);
    expect(queue.busy).toBe(true);
    expect(queue.finish(1)).toBe(true);
    expect(queue.busy).toBe(false);
  });

  it("keeps only the newest job waiting and drops the stale reply", () => {
    const { queue, started } = setup();
    queue.push("a");
    queue.push("b");
    queue.push("c");
    expect(started).toEqual([[1, "a"]]);
    expect(queue.finish(1)).toBe(false);
    expect(started).toEqual([[1, "a"], [2, "c"]]);
    expect(queue.finish(2)).toBe(true);
    expect(queue.busy).toBe(false);
  });

  it("ignores replies it does not know", () => {
    const { queue, started } = setup();
    queue.push("a");
    queue.push("b");
    expect(queue.finish(9)).toBe(false);
    expect(started).toEqual([[1, "a"]]);
  });

  it("forgets everything on reset", () => {
    const { queue, started } = setup();
    queue.push("a");
    queue.push("b");
    queue.reset();
    expect(queue.busy).toBe(false);
    expect(queue.finish(1)).toBe(false);
    queue.push("c");
    expect(started.at(-1)).toEqual([2, "c"]);
  });
});
