import { createHash, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { chmod, mkdir, open, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkKey, WriteConflict, type Entry, type Storage, type Version, type WriteOptions } from "./types";

const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const code = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
const temporary = /^\.[0-9a-f-]{36}\.tmp$/;

/** The local file system below `root`. With the default root "/" keys are absolute paths without the leading slash. */
export function createFsStorage(root = "/"): Storage {
  const top = path.resolve(root);
  const confined = top !== path.parse(top).root;
  const locate = (key: string) => key === "" ? top : path.join(top, ...checkKey(key, { root: true }).split("/"));
  const realTop = () => confined ? realpath(top) : top;

  /** A link inside a confined root must not lead out of it. The last name is left to O_NOFOLLOW. */
  async function guard(file: string) {
    if (!confined || file === top) return file;
    const base = await realTop();
    let folder = path.dirname(file);
    for (;;) {
      try {
        const real = await realpath(folder);
        if (real !== base && !real.startsWith(base + path.sep)) throw new Error("That path leaves the storage root.");
        return file;
      } catch (error) {
        if (code(error) !== "ENOENT" || folder === top) throw error;
        folder = path.dirname(folder);
      }
    }
  }

  async function load(key: string) {
    const file = await guard(locate(checkKey(key)));
    let handle;
    try {
      handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (error) {
      if (code(error) === "ENOENT") return null;
      throw error;
    }
    try {
      if (!(await handle.stat()).isFile()) throw new Error("Expected a regular file.");
      const bytes = await handle.readFile();
      return { bytes, version: hash(bytes) };
    } finally {
      await handle.close();
    }
  }

  async function put(key: string, contents: Uint8Array | string, { expected, mode }: WriteOptions = {}): Promise<Version> {
    const destination = await guard(locate(checkKey(key)));
    const folder = path.dirname(destination);
    const scratch = path.join(folder, `.${randomUUID()}.tmp`);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    try {
      const permissions = (await stat(destination).catch(() => undefined))?.mode;
      const bits = permissions === undefined ? mode : permissions & 0o777;
      await writeFile(scratch, contents, { flag: "wx" });
      if (bits !== undefined) await chmod(scratch, bits);
      if (expected !== undefined) {
        const current = (await load(key))?.version;
        if (expected === "absent" ? current !== undefined : current !== expected) {
          throw new WriteConflict(`${path.basename(destination)} changed while saving.`);
        }
      }
      await rename(scratch, destination);
    } finally {
      await rm(scratch, { force: true });
    }
    return hash(contents);
  }

  const describe = (key: string, info: Stats): Entry => ({
    key, size: info.size, modified: info.mtimeMs, mode: info.mode & 0o777,
    kind: info.isDirectory() ? "folder" : info.isFile() ? "file" : "other",
  });

  async function walk(prefix: string, recursive: boolean, found: Entry[]) {
    const entries = await readdir(locate(prefix), { withFileTypes: true }).catch((error) => {
      if (["ENOENT", "ENOTDIR"].includes(code(error) ?? "")) return [];
      throw error;
    });
    await Promise.all(entries.filter((entry) => !temporary.test(entry.name)).map(async (entry) => {
      const key = prefix ? `${prefix}/${entry.name}` : entry.name;
      const kind = entry.isFile() ? "file" : entry.isDirectory() ? "folder" : "other";
      if (recursive && kind === "folder") return walk(key, true, found);
      if (recursive && kind !== "file") return;
      const info = await stat(locate(key)).catch(() => undefined);
      found.push({ key, kind, ...(info && { size: info.size, modified: info.mtimeMs, mode: info.mode & 0o777 }) });
    }));
  }

  async function statKey(key: string) {
    const file = await guard(locate(checkKey(key, { root: true })));
    try {
      return describe(key, await stat(file));
    } catch (error) {
      if (["ENOENT", "ENOTDIR"].includes(code(error) ?? "")) return null;
      throw error;
    }
  }

  return {
    async read(key) {
      const loaded = await load(key);
      return loaded && { text: Buffer.from(loaded.bytes).toString("utf8"), version: loaded.version };
    },
    readBytes: load,
    write: put,
    writeBytes: put,
    stat: statKey,
    async exists(key) {
      return (await statKey(key)) !== null;
    },
    async list(prefix, { recursive = false } = {}) {
      checkKey(prefix, { root: true });
      await guard(locate(prefix));
      const found: Entry[] = [];
      await walk(prefix, recursive, found);
      return found.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    },
    async remove(key, { recursive = false } = {}) {
      await rm(await guard(locate(checkKey(key))), { force: true, recursive });
    },
    async makeFolder(key) {
      const folder = await guard(locate(checkKey(key)));
      await mkdir(path.dirname(folder), { recursive: true, mode: 0o700 });
      try {
        await mkdir(folder, { mode: 0o700 });
        return true;
      } catch (error) {
        if (code(error) === "EEXIST") return false;
        throw error;
      }
    },
    async realKey(key) {
      try {
        const real = await realpath(locate(checkKey(key, { root: true })));
        const relative = path.relative(await realTop(), real);
        return relative === ".." || relative.startsWith(`..${path.sep}`) ? null : relative.split(path.sep).join("/");
      } catch (error) {
        if (["ENOENT", "ENOTDIR"].includes(code(error) ?? "")) return null;
        throw error;
      }
    },
  };
}
