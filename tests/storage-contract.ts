import { describe, expect, it } from "vitest";
import { InvalidKey, WriteConflict, type Storage } from "../lib/storage/types";

const book = "Book 1 - The Tragedy of Gabriel";
const odd = "Reliquiae Adfectūs";

/**
 * What every `Storage` must do. Run it against each backend; `make` gives an empty storage and `cleanup` discards it.
 * `unicodeEquivalent`: the backend treats the composed and decomposed spellings of a name as one (Cloudflare R2 does).
 */
export function storageContract(name: string, make: () => Promise<Storage>, cleanup: () => Promise<void> = async () => {},
  { unicodeEquivalent = false } = {}) {
  describe(`${name} storage`, () => {
    async function fresh(run: (storage: Storage) => Promise<void>) {
      try {
        await run(await make());
      } finally {
        await cleanup();
      }
    }
    const reads = async (storage: Storage, key: string) => (await storage.read(key))?.text;

    it("writes, reads and creates folders on the way", () => fresh(async (storage) => {
      expect(await storage.read("a/b.json")).toBeNull();
      const version = await storage.write("a/b/c.json", "{}\n");
      expect(await storage.read("a/b/c.json")).toEqual({ text: "{}\n", version });
      expect(await storage.exists("a/b/c.json")).toBe(true);
      expect(await storage.exists("a/b/missing.json")).toBe(false);
    }));

    it("gives equal versions to equal contents and new ones to changes", () => fresh(async (storage) => {
      const first = await storage.write("v.txt", "one");
      expect(await storage.write("w.txt", "one")).toBe(first);
      expect(await storage.write("v.txt", "two")).not.toBe(first);
    }));

    it("replaces a file only when the expected version still holds", () => fresh(async (storage) => {
      const first = await storage.write("f.json", "1");
      const second = await storage.write("f.json", "2", { expected: first });
      await expect(storage.write("f.json", "3", { expected: first })).rejects.toBeInstanceOf(WriteConflict);
      expect(await reads(storage, "f.json")).toBe("2");
      await storage.write("f.json", "3", { expected: second });
      expect(await reads(storage, "f.json")).toBe("3");
    }));

    it("words a conflict by the file name", () => fresh(async (storage) => {
      await storage.write("x/manuscript.json", "1");
      await expect(storage.write("x/manuscript.json", "2", { expected: "absent" })).rejects.toThrow("manuscript.json changed while saving.");
    }));

    it("creates a file only if it is absent", () => fresh(async (storage) => {
      await storage.write("n.json", "1", { expected: "absent" });
      await expect(storage.write("n.json", "2", { expected: "absent" })).rejects.toBeInstanceOf(WriteConflict);
      expect(await reads(storage, "n.json")).toBe("1");
      await expect(storage.write("none.json", "2", { expected: "stale" })).rejects.toBeInstanceOf(WriteConflict);
      expect(await storage.exists("none.json")).toBe(false);
    }));

    it("reads and writes bytes unchanged", () => fresh(async (storage) => {
      const bytes = Uint8Array.from([0, 255, 128, 10, 13, 0x89, 0x50]);
      const version = await storage.writeBytes("img/p.png", bytes, { expected: "absent" });
      const read = await storage.readBytes("img/p.png");
      expect([...read!.bytes]).toEqual([...bytes]);
      expect(read!.version).toBe(version);
      expect(await storage.readBytes("img/none.png")).toBeNull();
      await expect(storage.writeBytes("img/p.png", bytes, { expected: "absent" })).rejects.toBeInstanceOf(WriteConflict);
    }));

    it("keeps spaces, unicode and punctuation in keys", () => fresh(async (storage) => {
      const keys = [`${book}/Manuscript Atlas/manuscript.json`, `${book}/Chapters/${odd}.md`, "Chapter 01 - Part 1 - Silent march.md", "a#b?c&d%20.md"];
      for (const key of keys) await storage.write(key, key);
      for (const key of keys) expect(await reads(storage, key)).toBe(key);
      expect((await storage.list(`${book}/Chapters`)).map(({ key }) => key)).toEqual([`${book}/Chapters/${odd}.md`]);
      expect(await storage.exists(`${book}/Chapters/${odd.normalize("NFD")}.md`)).toBe(unicodeEquivalent);
    }));

    it("lists the direct children, folders included, sorted", () => fresh(async (storage) => {
      for (const key of ["runs/b/request.json", "runs/a/out/book.json", "runs/a/request.json", "runs/z.txt", "other.txt"]) await storage.write(key, "x");
      const direct = await storage.list("runs");
      expect(direct.map(({ key, kind }) => [key, kind])).toEqual([["runs/a", "folder"], ["runs/b", "folder"], ["runs/z.txt", "file"]]);
      expect(direct.find(({ key }) => key === "runs/z.txt")?.size).toBe(1);
      expect((await storage.list("runs/a")).map(({ key }) => key)).toEqual(["runs/a/out", "runs/a/request.json"]);
    }));

    it("lists every file below a prefix when recursive", () => fresh(async (storage) => {
      for (const key of ["runs/b/request.json", "runs/a/out/book.json", "runs/a/request.json", "runs-other/x.json"]) await storage.write(key, "x");
      expect((await storage.list("runs", { recursive: true })).map(({ key }) => key))
        .toEqual(["runs/a/out/book.json", "runs/a/request.json", "runs/b/request.json"]);
      expect((await storage.list("", { recursive: true })).length).toBe(4);
    }));

    it("lists a missing prefix as empty", () => fresh(async (storage) => {
      expect(await storage.list("nothing")).toEqual([]);
      expect(await storage.list("nothing", { recursive: true })).toEqual([]);
    }));

    it("reports what is there with stat", () => fresh(async (storage) => {
      await storage.write("d/f.txt", "abc");
      expect(await storage.stat("d/f.txt")).toMatchObject({ key: "d/f.txt", kind: "file", size: 3 });
      expect((await storage.stat("d/f.txt"))?.modified).toBeGreaterThan(0);
      expect((await storage.stat("d"))?.kind).toBe("folder");
      expect(await storage.stat("d/none.txt")).toBeNull();
    }));

    it("removes files and whole prefixes, and ignores what is missing", () => fresh(async (storage) => {
      await storage.write("runs/a/1.txt", "1");
      await storage.write("runs/a/sub/2.txt", "2");
      await storage.write("runs/b/3.txt", "3");
      await storage.remove("runs/a/1.txt");
      expect(await storage.exists("runs/a/1.txt")).toBe(false);
      await storage.remove("runs/a", { recursive: true });
      expect((await storage.list("runs", { recursive: true })).map(({ key }) => key)).toEqual(["runs/b/3.txt"]);
      await storage.remove("runs/none.txt");
      await storage.remove("runs/none", { recursive: true });
    }));

    it("claims a folder once", () => fresh(async (storage) => {
      expect(await storage.makeFolder("runs/2026-03-07_1405-update")).toBe(true);
      expect(await storage.makeFolder("runs/2026-03-07_1405-update")).toBe(false);
      expect(await storage.makeFolder("runs/2026-03-07_1405-update-2")).toBe(true);
      await storage.write("runs/2026-03-07_1405-update/request.json", "{}");
      expect((await storage.list("runs/2026-03-07_1405-update", { recursive: true })).some(({ key }) => key.endsWith("request.json"))).toBe(true);
    }));

    it("gives the canonical key of what exists", () => fresh(async (storage) => {
      await storage.write("p/q/f.txt", "x");
      expect(await storage.realKey("p/q/f.txt")).toBe("p/q/f.txt");
      expect(await storage.realKey("p/q")).toBe("p/q");
      expect(await storage.realKey("p/none")).toBeNull();
    }));

    it("rejects keys that could leave the root", () => fresh(async (storage) => {
      for (const key of ["../outside.txt", "a/../../outside.txt", "a/../b.txt", "/abs.txt", "a//b.txt", "a/./b.txt", "a\0b.txt", ""]) {
        await expect(storage.write(key, "x"), key).rejects.toBeInstanceOf(InvalidKey);
        await expect(storage.read(key), key).rejects.toBeInstanceOf(InvalidKey);
        await expect(storage.remove(key), key).rejects.toBeInstanceOf(InvalidKey);
      }
      await expect(storage.list("../x")).rejects.toBeInstanceOf(InvalidKey);
      await expect(storage.stat("a/../x")).rejects.toBeInstanceOf(InvalidKey);
      await expect(storage.realKey("..")).rejects.toBeInstanceOf(InvalidKey);
    }));
  });
}
