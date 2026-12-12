import "server-only";
import { createFsStorage } from "./fs";
import { localFiles, pathStorage, type PathStorage } from "./paths";

export { toKey, toPath, type PathEntry, type PathStorage } from "./paths";
export { InvalidKey, NotFound, WriteConflict, type Entry, type Storage, type Version, type WriteOptions } from "./types";

/**
 * The app's file storage, chosen by `ATLAS_STORAGE`: unset or `fs` is the local file system.
 * Everything, including the project registry under the state folder, goes through it.
 */
export function files(): PathStorage {
  const name = process.env.ATLAS_STORAGE || "fs";
  if (name !== "fs") throw new Error(`Unknown ATLAS_STORAGE "${name}". Use "fs".`);
  return localFiles;
}

/** The storage and key for one of the app's absolute paths. */
export const storageFor = (file: string) => files().locate(file);

export { createFsStorage, pathStorage };
