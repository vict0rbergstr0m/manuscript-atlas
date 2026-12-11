import "server-only";
import { randomUUID } from "node:crypto";
import { chmod, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isMissingFile, readRegularFile } from "./vault";

export class WriteConflict extends Error {}

let queue: Promise<unknown> = Promise.resolve();

/** Runs read-then-write tasks one at a time. */
export function queueWrite<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

export async function readOptionalFile(file: string) {
  try {
    return await readRegularFile(file);
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

/**
 * Replaces a JSON file in one step, only if it still holds `expected` (null means it must not exist).
 * An existing file keeps its permissions; `mode` applies to a new one.
 */
export async function writeJsonFile(file: string, value: unknown, { expected, mode }: { expected: string | null; mode?: number }) {
  const temporary = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  try {
    const permissions = expected === null ? mode : (await stat(file)).mode & 0o777;
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
    if (permissions !== undefined) await chmod(temporary, permissions);
    if (await readOptionalFile(file) !== expected) throw new WriteConflict(`${path.basename(file)} changed while saving.`);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
