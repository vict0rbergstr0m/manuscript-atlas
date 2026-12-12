import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createFsStorage } from "../lib/storage/fs";
import { pathStorage, toKey } from "../lib/storage/paths";
import { storageContract } from "./storage-contract";

let temporary: string[] = [];
async function folder() {
  const made = await mkdtemp(path.join(tmpdir(), "atlas-storage-"));
  temporary.push(made);
  return made;
}
const cleanup = async () => {
  await Promise.all(temporary.map((made) => rm(made, { recursive: true, force: true })));
  temporary = [];
};

storageContract("file system", async () => createFsStorage(await folder()), cleanup);

describe("file system storage", () => {
  it("leaves no temporary files and keeps an existing file's permissions", async () => {
    const root = await folder();
    const storage = createFsStorage(root);
    await storage.write("f.json", "1", { mode: 0o600 });
    await storage.write("f.json", "2", { mode: 0o644 });
    expect((await stat(path.join(root, "f.json"))).mode & 0o777).toBe(0o600);
    expect(await readdir(root)).toEqual(["f.json"]);
    await expect(storage.write("f.json", "3", { expected: "absent" })).rejects.toThrow();
    expect(await readdir(root)).toEqual(["f.json"]);
    await cleanup();
  });

  it("does not follow a link at the file itself", async () => {
    const root = await folder();
    await writeFile(path.join(root, "real.txt"), "x");
    await symlink(path.join(root, "real.txt"), path.join(root, "link.txt"));
    const storage = createFsStorage(root);
    await expect(storage.read("link.txt")).rejects.toThrow();
    expect((await storage.list("")).find(({ key }) => key === "link.txt")?.kind).toBe("other");
    await cleanup();
  });

  it("keeps links inside a confined root from leading out of it", async () => {
    const root = await folder();
    const outside = await folder();
    await writeFile(path.join(outside, "secret.txt"), "secret");
    await symlink(outside, path.join(root, "out"));
    const storage = createFsStorage(root);
    await expect(storage.read("out/secret.txt")).rejects.toThrow("leaves the storage root");
    await expect(storage.write("out/new.txt", "x")).rejects.toThrow("leaves the storage root");
    expect(await storage.realKey("out")).toBeNull();
    expect(await readdir(outside)).toEqual(["secret.txt"]);
    await cleanup();
  });

  it("follows a link that stays inside the root", async () => {
    const root = await folder();
    await mkdir(path.join(root, "real"));
    await writeFile(path.join(root, "real", "f.txt"), "x");
    await symlink(path.join(root, "real"), path.join(root, "alias"));
    const storage = createFsStorage(root);
    expect((await storage.read("alias/f.txt"))?.text).toBe("x");
    expect(await storage.realKey("alias")).toBe("real");
    await cleanup();
  });
});

describe("absolute paths as keys", () => {
  it("maps both ways and normalises", () => {
    expect(toKey("/home/me/Book 1/Manuscript Atlas/manuscript.json")).toBe("home/me/Book 1/Manuscript Atlas/manuscript.json");
    expect(toKey("/home/me/../you/x.json")).toBe("home/you/x.json");
    expect(toKey("/..")).toBe("");
    expect(() => toKey("relative/x.json")).toThrow("absolute");
  });

  it("works on real paths through a root of /", async () => {
    const root = await folder();
    const files = pathStorage(createFsStorage());
    const file = path.join(root, "Reliquiae Adfectūs", "a b.json");
    await files.write(file, "{}", { expected: "absent" });
    expect(await readFile(file, "utf8")).toBe("{}");
    expect(await files.readText(file)).toBe("{}");
    expect(await files.readText(`${file}.none`)).toBeNull();
    await expect(files.readRequired(`${file}.none`)).rejects.toMatchObject({ code: "ENOENT" });
    expect((await files.list(path.dirname(file))).map(({ path: entry, name }) => [entry, name])).toEqual([[file, "a b.json"]]);
    await symlink(path.dirname(file), path.join(root, "alias"));
    expect(await files.realPath(path.join(root, "alias"))).toBe(await files.realPath(path.dirname(file)));
    await cleanup();
  });
});
