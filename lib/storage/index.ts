import "server-only";
import path from "node:path";
import { createFsStorage } from "./fs";
import { localFiles, pathStorage, type PathStorage } from "./paths";
import { createS3Storage, s3SettingsFromEnv } from "./s3";

export { toKey, toPath, type PathEntry, type PathStorage } from "./paths";
export { InvalidKey, NotFound, WriteConflict, type Entry, type Storage, type Version, type WriteOptions } from "./types";

/** Where the app keeps its own files (project registry, demo notes). Always on the local disk. */
export function stateDirectory() {
  const directory = process.env.ATLAS_STATE_DIR;
  return directory ? path.resolve(directory) : path.join(process.cwd(), ".local");
}

/** True when project files live in a bucket, where folders are only placeholders and `out/` needs a visible file to sync. */
export const remoteStorage = () => (process.env.ATLAS_STORAGE || "fs") === "s3";

/** The bucket's storage, with the state folder kept on the local disk (it moves to the bucket in a later phase). */
function routed(remote: PathStorage): PathStorage {
  const local = (file: string) => {
    const relative = path.relative(stateDirectory(), file);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  };
  return Object.fromEntries(Object.keys(remote).map((name) => [
    name, (file: string, ...rest: unknown[]) => ((local(file) ? localFiles : remote) as never as Record<string, (...args: unknown[]) => unknown>)[name](file, ...rest),
  ])) as PathStorage;
}

let bucket: { signature: string; files: PathStorage } | undefined;

/**
 * The app's file storage, chosen by `ATLAS_STORAGE`: unset or `fs` is the local file system, `s3` a bucket.
 * With `s3` the app's absolute paths are virtual: `/Manuscript Atlas/manuscript.json` is the object
 * `<ATLAS_ROOT>/Manuscript Atlas/manuscript.json`.
 */
export function files(): PathStorage {
  const name = process.env.ATLAS_STORAGE || "fs";
  if (name === "fs") return localFiles;
  if (name !== "s3") throw new Error(`Unknown ATLAS_STORAGE "${name}". Use "fs" or "s3".`);
  const settings = s3SettingsFromEnv();
  const signature = JSON.stringify(settings);
  if (bucket?.signature !== signature) bucket = { signature, files: routed(pathStorage(createS3Storage(settings))) };
  return bucket.files;
}

/** The storage and key for one of the app's absolute paths. */
export const storageFor = (file: string) => files().locate(file);

export { createFsStorage, pathStorage };
