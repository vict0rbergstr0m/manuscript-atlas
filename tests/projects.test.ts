import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeS3 } from "./fake-s3";

const bucket = vi.hoisted(() => ({ fake: undefined as undefined | ReturnType<typeof createFakeS3> }));
vi.mock("../lib/storage/s3", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/storage/s3")>();
  const { createFakeS3 } = await import("./fake-s3");
  return { ...real, createS3Storage: (settings: Parameters<typeof real.createS3Storage>[0]) => real.createS3Storage(settings, (bucket.fake ??= createFakeS3())) };
});

import { localManuscriptId, rememberedManuscript } from "../lib/local-manuscripts";
import { bundledDemo, loadManuscript, selectedManuscript } from "../lib/manuscript";
import { discoverProjects, listFolders } from "../lib/projects";
import { createProject } from "../lib/project-setup";
import { files, remoteStorage, stateDirectory } from "../lib/storage";
import { localFiles } from "../lib/storage/paths";

const json = (value: unknown) => JSON.stringify(value);
const master = (title: string, chapters?: number) => json({ schemaVersion: 2, title, chapters: Array.from({ length: chapters ?? 0 }, (_, index) => ({ id: `c${index}` })), scenes: [], characters: [], analysis: { chapters: {} } });
const setup = (title: string, count: number) => json({ schemaVersion: 2, title, chapterFolder: "../Chapters", chapters: Array.from({ length: count }, (_, index) => ({ id: `c${index}`, title: `C${index}`, files: [`../Chapters/${index}.md`] })), categories: [] });

/** A book folder: `Chapters/`, and a layered project, plus noise discovery must skip. */
async function bookTree(put: (file: string, text: string) => Promise<unknown>, root: string, title = "The Book") {
  await put(`${root}/Chapters/Chapter 01 - A.md`, "Text.");
  await put(`${root}/Manuscript Atlas/manuscript.json`, master(title));
  await put(`${root}/Manuscript Atlas/manuscript.setup.json`, setup(title, 2));
  await put(`${root}/Manuscript Atlas/manuscript.author.json`, "{}");
  await put(`${root}/Manuscript Atlas/runs/r1/manuscript.json`, master("Run copy"));
  await put(`${root}/Manuscript Atlas/runs/r1/manuscript.setup.json`, setup("Run copy", 1));
  await put(`${root}/Manuscript Atlas/history/old/manuscript.setup.json`, setup("History copy", 1));
  await put(`${root}/.obsidian/Manuscript Atlas/manuscript.json`, master("Hidden"));
  await put(`${root}/node_modules/x/Manuscript Atlas/manuscript.json`, master("Package"));
  await put(`${root}/a/b/c/d/e/Manuscript Atlas/manuscript.json`, master("Too deep"));
}

describe("discovery on the file system", () => {
  let temporary: string;
  beforeEach(async () => {
    temporary = await mkdtemp(path.join(tmpdir(), "atlas-find-"));
  });
  afterEach(() => rm(temporary, { recursive: true, force: true }));
  const put = async (file: string, text: string) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  };

  it("finds layered and older projects and skips runs, history, hidden, package and deep folders", async () => {
    await bookTree((file, text) => put(path.join(temporary, file), text), "Book 1");
    await put(path.join(temporary, "Other/Manuscript Atlas/manuscript.json"), master("Older one", 3));
    await put(path.join(temporary, "Book 1/Manuscript Atlas/broken/Manuscript Atlas/manuscript.json"), "{nope");
    const found = await discoverProjects(temporary, localFiles);
    expect(found.map(({ title, chapters, path: file }) => [title, chapters, path.relative(temporary, file)])).toEqual([
      ["Older one", 3, "Other/Manuscript Atlas/manuscript.json"],
      ["The Book", 2, "Book 1/Manuscript Atlas/manuscript.json"],
    ]);
  });

  it("lists chapter folder candidates without project, hidden or run folders", async () => {
    await bookTree((file, text) => put(path.join(temporary, file), text), "Book 1");
    expect((await listFolders(temporary, localFiles)).map((folder) => path.relative(temporary, folder)))
      .toEqual(["Book 1", "Book 1/Chapters", "Book 1/a", "Book 1/a/b", "Book 1/a/b/c"]);
  });
});

describe("in a bucket", () => {
  let root: number;
  beforeEach(() => {
    bucket.fake = undefined;
    root = Math.random();
    vi.stubEnv("ATLAS_STORAGE", "s3");
    vi.stubEnv("S3_ENDPOINT", "https://example.invalid");
    vi.stubEnv("S3_BUCKET", "test");
    vi.stubEnv("S3_ACCESS_KEY_ID", "id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("ATLAS_ROOT", `Vault/Book ${root}`);
  });
  afterEach(() => vi.unstubAllEnvs());
  const put = (file: string, text: string) => files().write(file.startsWith("/") ? file : `/${file}`, text);

  it("finds projects under ATLAS_ROOT with virtual paths", async () => {
    await bookTree(put, "");
    expect(await discoverProjects()).toEqual([
      { title: "The Book", path: "/Manuscript Atlas/manuscript.json", folder: "/Manuscript Atlas", chapters: 2 },
    ]);
  });

  /** A real project made the way the app makes one, with its chapter folder beside it. */
  async function newProject(parent: string, title: string) {
    const chapters = `${parent === "/" ? "" : parent}/Chapters`;
    await put(`${chapters}/Chapter 01 - A.md`, "Ada arrived.");
    const file = "../Chapters/Chapter 01 - A.md";
    return createProject(parent, chapters, {
      title, chapters: [{ key: file, title: "A", files: [file], included: true }], categories: [{ name: "Main story", description: "" }],
      guidance: { premise: "", intentionalStyle: "", doNotInfer: "", voiceReferenceKeys: [] }, watchWords: [],
    });
  }
  const masterPath = "/Manuscript Atlas/manuscript.json";

  it("keeps state in the bucket's .atlas-state folder, not on the disk", async () => {
    expect(remoteStorage()).toBe(true);
    expect(stateDirectory()).toBe("/.atlas-state");
    const { filename } = await newProject("/", "New");
    expect(await rememberedManuscript(filename)).toBe(masterPath);
    expect(filename).toBe(localManuscriptId(masterPath));
    const keys = [...bucket.fake!.objects.keys()].filter((key) => key.includes(".atlas-state"));
    expect(keys.sort()).toEqual([`.source`, ``, `.hashes`].map((suffix) => `Vault/Book ${root}/.atlas-state/manuscripts/${filename.split(":")[1]}${suffix}`).sort());
    const loaded = await loadManuscript(filename);
    expect("sourcePath" in loaded && loaded.sourcePath).toBe(masterPath);
  });

  it("keeps the demo's notes in the bucket", async () => {
    const demo = await loadManuscript(bundledDemo.value);
    expect("notes" in demo && demo.notes.path).toBe("/.atlas-state/lantern-archive.notes.json");
  });

  it("opens the only project when nothing is selected", async () => {
    const { filename } = await newProject("/", "Only one");
    const opened = await selectedManuscript(undefined);
    expect("data" in opened && opened.data.title).toBe("Only one");
    expect("filename" in opened && opened.filename).toBe(filename);
  });

  it("shows the demo with several projects or none, and respects a selection", async () => {
    const label = async (selected?: string) => (await selectedManuscript(selected) as { label: string }).label;
    expect(await label()).toBe(bundledDemo.label);
    const { filename } = await newProject("/", "First");
    await newProject("/Second", "Second");
    await put("Second/placeholder.txt", "x");
    expect((await discoverProjects()).map(({ title }) => title)).toEqual(["First", "Second"]);
    expect(await label()).toBe(bundledDemo.label);
    expect(await label(filename)).toBe("manuscript.json");
  });

  it("says so when the selected project is gone or unknown", async () => {
    const { filename } = await newProject("/", "Gone soon");
    await files().remove("/Manuscript Atlas", { recursive: true });
    expect(await loadManuscript(filename)).toEqual({ error: expect.stringMatching(/was not found.*Choose a project below/) });
    expect(await loadManuscript(localManuscriptId("/Nowhere/manuscript.json"))).toEqual({ error: expect.stringMatching(/Choose one below/) });
  });

  it("creates a project from a chosen chapters folder and reads its chapters", async () => {
    await put("Chapters/Chapter 01 - A.md", "Ada arrived.");
    expect(await listFolders()).toEqual(["/Chapters"]);
    await newProject("/", "New");
    expect((await discoverProjects()).map(({ title, path: file, chapters }) => [title, file, chapters])).toEqual([["New", masterPath, 1]]);
    expect(await listFolders()).toEqual(["/Chapters"]);
  });
});
