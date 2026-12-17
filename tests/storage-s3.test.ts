import { describe, expect, it, vi } from "vitest";
import { createS3Storage, s3SettingsFromEnv, type S3Options } from "../lib/storage/s3";
import { WriteConflict } from "../lib/storage/types";
import { createFakeS3 } from "./fake-s3";
import { storageContract } from "./storage-contract";

const settings = { endpoint: "https://example.invalid", bucket: "test", accessKeyId: "id", secretAccessKey: "secret" };

storageContract("S3", async () => createS3Storage({ ...settings, prefix: "/Reverence book//" }, createFakeS3(3)));

function setup(options: S3Options = {}, prefix = "Book") {
  const fake = createFakeS3();
  const time = { now: 0 };
  const storage = createS3Storage({ ...settings, prefix }, fake, { ttl: 2000, now: () => time.now, ...options });
  return { fake, time, storage };
}

describe("S3 storage", () => {
  it("keeps files under the prefix with their names as they are", async () => {
    const { fake, storage } = setup();
    await storage.write("Manuscript Atlas/Reliquiae Adfectūs.json", "{}");
    await storage.writeBytes("Manuscript Atlas/p.png", Uint8Array.from([1]));
    expect([...fake.objects.keys()]).toEqual(["Book/Manuscript Atlas/Reliquiae Adfectūs.json", "Book/Manuscript Atlas/p.png"]);
    expect([...fake.objects.values()].map(({ type }) => type)).toEqual(["application/json", "image/png"]);
    expect((await storage.list("")).map(({ key }) => key)).toEqual(["Manuscript Atlas"]);
  });

  it("sends the conditions as headers and strips the quotes from versions", async () => {
    const { fake, storage } = setup();
    const version = await storage.write("a.json", "1", { expected: "absent" });
    expect(version).toMatch(/^[0-9a-f]{32}$/);
    await storage.write("a.json", "2", { expected: version });
    expect(fake.calls.map(({ input }) => [input.IfNoneMatch, input.IfMatch])).toEqual([["*", undefined], [undefined, `"${version}"`]]);
    await expect(storage.write("gone.json", "x", { expected: version })).rejects.toBeInstanceOf(WriteConflict);
  });

  it("treats R2's conditional conflict as a refused write", async () => {
    const { storage } = setup();
    const refusing = createS3Storage({ ...settings }, { send: async () => { throw Object.assign(new Error("x"), { name: "ConditionalRequestConflict", $metadata: { httpStatusCode: 409 } }); } });
    await expect(refusing.write("a", "1", { expected: "absent" })).rejects.toBeInstanceOf(WriteConflict);
    expect(await storage.read("a")).toBeNull();
  });

  it("lists in pages and removes more than a page at once", async () => {
    const { fake, storage } = setup();
    for (let index = 0; index < 10; index++) await storage.write(`runs/r/${index}.txt`, "x");
    await storage.write("runs/keep.txt", "x");
    expect((await storage.list("runs/r")).length).toBe(10);
    expect(fake.count("ListObjectsV2Command")).toBeGreaterThan(3);
    await storage.remove("runs/r", { recursive: true });
    expect((await storage.list("runs", { recursive: true })).map(({ key }) => key)).toEqual(["runs/keep.txt"]);
  });

  it("hides the folder placeholders but keeps the folders", async () => {
    const { storage } = setup();
    expect(await storage.makeFolder("runs/x/out")).toBe(true);
    expect(await storage.list("runs/x")).toEqual([{ key: "runs/x/out", kind: "folder" }]);
    expect(await storage.list("runs/x/out")).toEqual([]);
    expect(await storage.makeFolder("runs/x")).toBe(false);
    await storage.write("other/f.txt", "x");
    expect(await storage.makeFolder("other")).toBe(false);
  });

  it("reports no permission bits and the bucket's times and sizes", async () => {
    const { storage } = setup();
    await storage.write("d/f.txt", "abc");
    const [entry] = await storage.list("d");
    expect(entry).toMatchObject({ key: "d/f.txt", size: 3 });
    expect(entry.modified).toBeGreaterThan(0);
    expect((await storage.stat("d/f.txt"))?.mode).toBeUndefined();
  });
});

describe("S3 read cache time limit", () => {
  const waits = async (ten: number) => {
    const fake = createFakeS3();
    const time = { now: 0 };
    const storage = createS3Storage({ ...settings, prefix: "Book" }, fake, { now: () => time.now });
    await storage.write("a.md", "one");
    await storage.read("a.md");
    time.now = ten;
    const before = fake.count("GetObjectCommand");
    await storage.read("a.md");
    return fake.count("GetObjectCommand") - before;
  };

  it("defaults to ten seconds and follows ATLAS_S3_CACHE_MS", async () => {
    expect(await waits(9000)).toBe(0);
    vi.stubEnv("ATLAS_S3_CACHE_MS", "500");
    expect(await waits(1000)).toBe(1);
    vi.stubEnv("ATLAS_S3_CACHE_MS", "nonsense");
    expect(await waits(9000)).toBe(0);
    vi.unstubAllEnvs();
  });
});

describe("S3 read cache", () => {
  it("serves a read inside the time limit without a request, then checks the ETag", async () => {
    const { fake, time, storage } = setup();
    await storage.write("a.md", "one");
    expect((await storage.read("a.md"))?.text).toBe("one");
    time.now = 1000;
    expect((await storage.read("a.md"))?.text).toBe("one");
    expect(fake.count("GetObjectCommand")).toBe(1);
    time.now = 2500;
    expect((await storage.read("a.md"))?.text).toBe("one");
    expect(fake.count("GetObjectCommand")).toBe(2);
    expect(fake.calls.filter(({ command }) => command === "GetObjectCommand")[1].input.IfNoneMatch).toMatch(/^"[0-9a-f]{32}"$/);
    time.now = 3000;
    await storage.read("a.md");
    expect(fake.count("GetObjectCommand")).toBe(2);
  });

  it("sees a change made by someone else once the time limit has passed", async () => {
    const { fake, time, storage } = setup();
    await storage.write("a.md", "one");
    await storage.read("a.md");
    await createS3Storage({ ...settings, prefix: "Book" }, fake).write("a.md", "two");
    expect((await storage.read("a.md"))?.text).toBe("one");
    time.now = 2500;
    expect((await storage.read("a.md"))?.text).toBe("two");
  });

  it("forgets what this process writes or removes", async () => {
    const { storage } = setup();
    await storage.write("a.md", "one");
    await storage.read("a.md");
    await storage.write("a.md", "two");
    expect((await storage.read("a.md"))?.text).toBe("two");
    await storage.remove("a.md");
    expect(await storage.read("a.md")).toBeNull();
  });

  it("drops the cached file when it is deleted behind the cache", async () => {
    const { fake, time, storage } = setup();
    await storage.write("a.md", "one");
    await storage.read("a.md");
    fake.objects.clear();
    time.now = 5000;
    expect(await storage.read("a.md")).toBeNull();
  });

  it("caches lists briefly and clears them on writes below the prefix", async () => {
    const { fake, time, storage } = setup();
    await storage.write("runs/a.txt", "x");
    await storage.list("runs");
    await storage.list("runs");
    expect(fake.count("ListObjectsV2Command")).toBe(1);
    await storage.write("elsewhere/b.txt", "x");
    await storage.list("runs");
    expect(fake.count("ListObjectsV2Command")).toBe(1);
    await storage.write("runs/c.txt", "x");
    expect((await storage.list("runs")).map(({ key }) => key)).toEqual(["runs/a.txt", "runs/c.txt"]);
    time.now = 2500;
    await storage.list("runs");
    expect(fake.count("ListObjectsV2Command")).toBe(3);
  });

  it("stays within its byte limit and still answers", async () => {
    const { fake, storage } = setup({ maxBytes: 10 });
    await storage.write("a", "123456");
    await storage.write("b", "123456");
    await storage.read("a");
    await storage.read("b");
    await storage.read("a");
    expect(fake.count("GetObjectCommand")).toBe(3);
    await storage.write("big", "x".repeat(50));
    expect((await storage.read("big"))?.text.length).toBe(50);
  });

  it("does not let a caller change what is cached", async () => {
    const { storage } = setup();
    await storage.writeBytes("p.png", Uint8Array.from([1, 2]));
    (await storage.readBytes("p.png"))!.bytes[0] = 9;
    expect([...(await storage.readBytes("p.png"))!.bytes]).toEqual([1, 2]);
  });
});

describe("S3 settings", () => {
  const env = { S3_ENDPOINT: "https://e", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "hunter2hunter2", ATLAS_ROOT: "Book" };

  it("reads the environment", () => {
    expect(s3SettingsFromEnv(env)).toMatchObject({ endpoint: "https://e", bucket: "b", prefix: "Book", region: undefined });
    expect(s3SettingsFromEnv({ ...env, S3_REGION: "eu" }).region).toBe("eu");
  });

  it("names what is missing and never shows a secret", () => {
    expect(() => s3SettingsFromEnv({ ...env, S3_BUCKET: "", S3_ACCESS_KEY_ID: undefined })).toThrow("needs S3_BUCKET, S3_ACCESS_KEY_ID.");
    try {
      s3SettingsFromEnv({ ...env, S3_ENDPOINT: undefined });
    } catch (error) {
      expect((error as Error).message).not.toContain("hunter2");
    }
  });
});
