import path from "node:path";
import { createFsStorage } from "./fs";
import { InvalidKey, NotFound, type Entry, type Storage, type WriteOptions } from "./types";

/** The app's absolute paths (`/home/me/Book/Manuscript Atlas/manuscript.json`) as storage keys (`home/me/Book/...`). */
export function toKey(file: string) {
  if (!path.isAbsolute(file)) throw new InvalidKey(`Expected an absolute path, got ${JSON.stringify(file)}.`);
  return path.posix.normalize(file).replace(/^\/+|\/+$/g, "");
}

export const toPath = (key: string) => `/${key}`;

export type PathEntry = Omit<Entry, "key"> & { path: string; name: string };

/** A storage addressed by the absolute paths the app already works with. Paths below the storage root only. */
export function pathStorage(storage: Storage) {
  const entry = ({ key, ...rest }: Entry): PathEntry => ({ ...rest, path: toPath(key), name: key.slice(key.lastIndexOf("/") + 1) });
  return {
    locate: (file: string) => ({ storage, key: toKey(file) }),
    async read(file: string) {
      return storage.read(toKey(file));
    },
    /** The text, or null if the file is missing. */
    async readText(file: string) {
      return (await storage.read(toKey(file)))?.text ?? null;
    },
    /** The text; a missing file throws an error `isMissingFile` recognises. */
    async readRequired(file: string) {
      const found = await storage.read(toKey(file));
      if (!found) throw new NotFound(file);
      return found.text;
    },
    async readBytes(file: string) {
      return storage.readBytes(toKey(file));
    },
    write: (file: string, contents: string, options?: WriteOptions) => storage.write(toKey(file), contents, options),
    writeBytes: (file: string, contents: Uint8Array, options?: WriteOptions) => storage.writeBytes(toKey(file), contents, options),
    async stat(file: string) {
      const found = await storage.stat(toKey(file));
      return found && entry(found);
    },
    exists: (file: string) => storage.exists(toKey(file)),
    async list(folder: string, options?: { recursive?: boolean }) {
      return (await storage.list(toKey(folder), options)).map(entry);
    },
    remove: (file: string, options?: { recursive?: boolean }) => storage.remove(toKey(file), options),
    makeFolder: (folder: string) => storage.makeFolder(toKey(folder)),
    /** The path with links followed. A missing file throws an error `isMissingFile` recognises. */
    async realPath(file: string) {
      const key = await storage.realKey(toKey(file));
      if (key === null) throw new NotFound(file);
      return toPath(key);
    },
  };
}

export type PathStorage = ReturnType<typeof pathStorage>;

/** The local file system, for tools that run outside the app, like the validate command. */
export const localFiles: PathStorage = pathStorage(createFsStorage());
