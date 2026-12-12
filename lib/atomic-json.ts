import "server-only";
import path from "node:path";
import { files, WriteConflict } from "./storage";

export { WriteConflict };

let queue: Promise<unknown> = Promise.resolve();

/** Runs read-then-write tasks one at a time. */
export function queueWrite<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

export const readOptionalFile = (file: string) => files().readText(file);

/**
 * Replaces a JSON file in one step, only if it still holds `expected` (null means it must not exist).
 * An existing file keeps its permissions; `mode` applies to a new one.
 */
export async function writeJsonFile(file: string, value: unknown, { expected, mode }: { expected: string | null; mode?: number }) {
  const current = await files().read(file);
  if ((current?.text ?? null) !== expected) throw new WriteConflict(`${path.basename(file)} changed while saving.`);
  await files().write(file, `${JSON.stringify(value, null, 2)}\n`, { expected: current?.version ?? "absent", mode });
}
