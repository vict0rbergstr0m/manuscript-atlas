/** What every storage backend offers. Keys are POSIX paths relative to the backend's root, like `Book 1/Manuscript Atlas/manuscript.json`. */

/** An opaque token for one state of a file: a content hash for the file system, the ETag for S3. */
export type Version = string;

export type Entry = {
  key: string;
  /** Object stores have no links or devices, so they only report files and folders. */
  kind: "file" | "folder" | "other";
  size?: number;
  /** Milliseconds since the epoch. */
  modified?: number;
  /** Permission bits. Only the file system has them. */
  mode?: number;
};

export type WriteOptions = {
  /** The version the file must still have (an S3 `If-Match`), or "absent" if it must not exist (`If-None-Match: *`). Without it the write is unconditional. */
  expected?: Version | "absent";
  /** Permissions for a new file. An existing file keeps its own. Backends without permissions ignore it. */
  mode?: number;
};

export interface Storage {
  /** Null if the file does not exist. Throws for anything else, such as a link or a folder. */
  read(key: string): Promise<{ text: string; version: Version } | null>;
  readBytes(key: string): Promise<{ bytes: Uint8Array; version: Version } | null>;
  /** Replaces the file in one step, creating its folders. Throws WriteConflict when `expected` no longer holds. */
  write(key: string, contents: string, options?: WriteOptions): Promise<Version>;
  writeBytes(key: string, contents: Uint8Array, options?: WriteOptions): Promise<Version>;
  /** Null if nothing is there. */
  stat(key: string): Promise<Entry | null>;
  exists(key: string): Promise<boolean>;
  /** The files and folders directly under the prefix, or with `recursive` every file below it, sorted by key. A missing prefix lists nothing. */
  list(prefix: string, options?: { recursive?: boolean }): Promise<Entry[]>;
  /** Removes a file, or with `recursive` everything under the key. Removing what is not there is not an error. */
  remove(key: string, options?: { recursive?: boolean }): Promise<void>;
  /** Creates a folder that must not exist yet and says whether this call created it. Object stores mark it with a placeholder object. */
  makeFolder(key: string): Promise<boolean>;
  /** The canonical key, with links followed, or null if nothing is there or it leads outside the root. */
  realKey(key: string): Promise<string | null>;
}

export class WriteConflict extends Error {}

/** The error for a missing file. `code` lets `isMissingFile` treat it like the file system's own. */
export class NotFound extends Error {
  readonly code = "ENOENT";
  constructor(key: string) {
    super(`${key} was not found.`);
  }
}

export class InvalidKey extends Error {}

/** Rejects keys that could leave the root or are ambiguous. The empty key is the root itself. */
export function checkKey(key: string, { root = false } = {}) {
  if (key === "") {
    if (root) return key;
    throw new InvalidKey("A storage key cannot be empty.");
  }
  if (key.startsWith("/") || key.includes("\0")) throw new InvalidKey(`Invalid storage key: ${JSON.stringify(key)}.`);
  if (key.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new InvalidKey(`Invalid storage key: ${JSON.stringify(key)}.`);
  }
  return key;
}
