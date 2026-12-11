import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rememberedManuscript, rememberManuscript, rememberProjectSource, localManuscriptId } from "../lib/local-manuscripts";
import { bundledDemo, loadManuscript } from "../lib/manuscript";
import { stateDirectory } from "../lib/vault";

let temporary: string;
let state: string;

beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "atlas-test-"));
  state = path.join(temporary, "state");
  vi.stubEnv("ATLAS_STATE_DIR", state);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true, force: true });
});

describe("ATLAS_STATE_DIR", () => {
  it("defaults to .local in the app directory", () => {
    vi.stubEnv("ATLAS_STATE_DIR", "");
    expect(stateDirectory()).toBe(path.join(process.cwd(), ".local"));
  });

  it("holds the project registry", async () => {
    const master = path.join(temporary, "book.json");
    await rememberManuscript(master);
    const id = localManuscriptId(master);
    expect(await readdir(path.join(state, "manuscripts"))).toEqual([id.split(":")[1]]);
    expect(await rememberedManuscript(id)).toBe(master);
  });

  it("holds the demo notes", async () => {
    const demo = await loadManuscript(bundledDemo.value);
    expect("notes" in demo && demo.notes.path).toBe(path.join(state, "lantern-archive.notes.json"));
  });
});

describe("opening a project", () => {
  it("writes nothing into its folder", async () => {
    const folder = path.join(temporary, "Manuscript Atlas");
    const master = path.join(folder, "manuscript.json");
    await mkdir(folder);
    await writeFile(master, JSON.stringify({ title: "Made-up", chapters: [], scenes: [], characters: [] }));
    await rememberManuscript(master);
    await rememberProjectSource(master, temporary);

    await loadManuscript(localManuscriptId(master));
    expect(await readdir(folder)).toEqual(["manuscript.json"]);
  });
});
