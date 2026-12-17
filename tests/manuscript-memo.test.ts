import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import demo from "../examples/lantern-archive.json";

const validations = vi.hoisted(() => ({ count: 0 }));
vi.mock("../lib/schema/manuscript", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/schema/manuscript")>();
  return { ...real, validateManuscript: (input: unknown) => { validations.count += 1; return real.validateManuscript(input); } };
});

import { bundledDemo, clearManuscriptMemo, loadManuscript, openSelectedManuscript } from "../lib/manuscript";

let temporary: string;
let master: string;

beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "atlas-memo-"));
  master = path.join(temporary, "manuscript.json");
  vi.stubEnv("ATLAS_STATE_DIR", path.join(temporary, "state"));
  clearManuscriptMemo();
  validations.count = 0;
  await writeFile(master, JSON.stringify(demo));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true, force: true });
});

describe("the parsed manuscript memo", () => {
  it("serves an unchanged project without validating it again", async () => {
    const first = await openSelectedManuscript(master);
    const again = await openSelectedManuscript(master);
    expect("data" in first && "data" in again).toBe(true);
    expect(validations.count).toBe(1);
    expect(again).toBe(first);
  });

  it("parses again when a file changes", async () => {
    const first = await openSelectedManuscript(master);
    await writeFile(master, JSON.stringify({ ...demo, title: "Another title" }));
    const changed = await openSelectedManuscript(master);
    expect(validations.count).toBe(2);
    expect("data" in first && first.data.title).toBe(demo.title);
    expect("data" in changed && changed.data.title).toBe("Another title");
    expect("data" in changed && changed.revision).not.toBe("data" in first && first.revision);
  });

  it("does not remember errors", async () => {
    await writeFile(master, "{nope");
    expect(await openSelectedManuscript(master)).toEqual({ error: expect.stringContaining("invalid JSON") });
    await writeFile(master, JSON.stringify({ title: "Broken" }));
    expect("error" in await openSelectedManuscript(master)).toBe(true);
    const failed = validations.count;
    await openSelectedManuscript(master);
    expect(validations.count).toBe(failed + 1);
    await writeFile(master, JSON.stringify(demo));
    expect("data" in await openSelectedManuscript(master)).toBe(true);
  });

  it("keeps the bundled demo parsed once, with notes following the state directory", async () => {
    const first = await loadManuscript(bundledDemo.value);
    vi.stubEnv("ATLAS_STATE_DIR", path.join(temporary, "elsewhere"));
    const again = await loadManuscript(bundledDemo.value);
    expect(validations.count).toBe(1);
    if (!("data" in first) || !("data" in again)) throw new Error("demo failed to load");
    expect(again.data).toBe(first.data);
    expect(first.notes.path).toBe(path.join(temporary, "state", "lantern-archive.notes.json"));
    expect(again.notes.path).toBe(path.join(temporary, "elsewhere", "lantern-archive.notes.json"));
  });

  it("shares objects callers must not change", async () => {
    const loaded = await loadManuscript(bundledDemo.value);
    if (!("data" in loaded)) throw new Error("demo failed to load");
    expect(() => { loaded.data.title = "Changed"; }).toThrow();
  });

  it("keeps only a handful of projects", async () => {
    for (let index = 0; index < 12; index++) {
      const file = path.join(temporary, `book-${index}.json`);
      await writeFile(file, JSON.stringify({ ...demo, title: `Book ${index}` }));
      await openSelectedManuscript(file);
    }
    validations.count = 0;
    await openSelectedManuscript(path.join(temporary, "book-11.json"));
    expect(validations.count).toBe(0);
    await openSelectedManuscript(path.join(temporary, "book-0.json"));
    expect(validations.count).toBe(1);
  });
});
