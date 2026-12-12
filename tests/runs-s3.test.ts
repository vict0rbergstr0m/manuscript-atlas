import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeS3 } from "./fake-s3";

const bucket = vi.hoisted(() => ({ fake: undefined as undefined | ReturnType<typeof createFakeS3> }));
vi.mock("../lib/storage/s3", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/storage/s3")>();
  const { createFakeS3 } = await import("./fake-s3");
  return { ...real, createS3Storage: (settings: Parameters<typeof real.createS3Storage>[0]) => real.createS3Storage(settings, (bucket.fake ??= createFakeS3())) };
});

import { findLocalRun, localTarget } from "../lib/local-run";
import { createProject } from "../lib/project-setup";
import { checkRun } from "../lib/run-check";
import { applyRun, listRuns, loadRun, prepareRun, runFolderName } from "../lib/runs";
import { files } from "../lib/storage";
import { localFiles } from "../lib/storage/paths";
import { arrival, arrivalOutput, at, bookOutput, tide, tideOutput } from "./run-project";

const master = "/Manuscript Atlas/manuscript.json";
let root: string;
const put = (file: string, text: string) => files().write(file, text);
const progress = async (id: string) => (await listRuns(master)).find(({ request }) => request.id === id)!.progress;
const out = (id: string, name: string, value: unknown) => put(`/Manuscript Atlas/runs/${id}/out/${name}`, typeof value === "string" ? value : JSON.stringify(value));

beforeEach(async () => {
  // A new root gives each test its own storage, since the app keeps one per bucket and root.
  bucket.fake = undefined;
  root = `Vault/Book ${Math.random()}`;
  vi.stubEnv("ATLAS_STORAGE", "s3");
  vi.stubEnv("S3_ENDPOINT", "https://example.invalid");
  vi.stubEnv("S3_BUCKET", "test");
  vi.stubEnv("S3_ACCESS_KEY_ID", "id");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
  vi.stubEnv("ATLAS_ROOT", root);
  await put("/Chapters/01 Arrival.md", arrival);
  await put("/Chapters/02 Tide.md", tide);
  await createProject("/", "/Chapters", {
    title: "The Quay",
    chapters: ["01 Arrival.md", "02 Tide.md"].map((name) => ({ key: name, title: name.slice(3, -3), files: [`../Chapters/${name}`], included: true })),
    categories: [{ name: "Main story", description: "The debt." }, { name: "Family", description: "" }],
    guidance: { premise: "", intentionalStyle: "", doNotInfer: "", voiceReferenceKeys: [] },
    watchWords: [],
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("a run in a bucket", () => {
  it("names the run folder by its path in the book folder, not a server path", async () => {
    const id = await prepareRun(master, "initial", at());
    const prompt = (await files().readText(`/Manuscript Atlas/runs/${id}/prompt.md`))!;
    expect(prompt).toContain(`run in this folder: "Manuscript Atlas/runs/${id}"`);
    expect(prompt).toContain(`atlas -- run-path "Manuscript Atlas/runs/${id}"`);
    expect(prompt).toContain(`atlas -- validate "Manuscript Atlas/runs/${id}"`);
    expect(prompt).toContain("Create out/chapters/ yourself");
    expect(prompt).not.toContain("--prefix");
    expect(prompt).not.toContain(process.cwd());
    expect(prompt).not.toContain('"/Manuscript');
    expect(runFolderName(`/Manuscript Atlas/runs/${id}`)).toBe(`Manuscript Atlas/runs/${id}`);
    expect((await loadRun(master, id)).location).toEqual({ directory: `/Manuscript Atlas/runs/${id}`, relative: `Manuscript Atlas/runs/${id}` });
  });

  it("knows the folder on the laptop only when told", async () => {
    vi.stubEnv("ATLAS_LOCAL_ROOT", "/home/me/Book");
    const id = await prepareRun(master, "initial", at());
    expect((await loadRun(master, id)).location.local).toBe(`/home/me/Book/Manuscript Atlas/runs/${id}`);
  });

  it("goes from prepared through partly synced to complete, then applies with a backup", async () => {
    const id = await prepareRun(master, "initial", at());
    const keys = () => [...bucket.fake!.objects.keys()];
    expect(keys()).toContain(`${root}/Manuscript Atlas/runs/${id}/out/README.md`);
    // The placeholder and the empty out/chapters/ are not output.
    expect(await progress(id)).toMatchObject({ stage: "prepared", present: [] });

    await out(id, "book.json", bookOutput());
    expect(await progress(id)).toMatchObject({
      stage: "partial", present: ["book.json"], missing: ["report.md", "chapters/arrival.json", "chapters/tide.json"],
    });
    expect((await loadRun(master, id)).progress.stage).toBe("partial");

    await out(id, "report.md", "Read it all.");
    await out(id, "chapters/arrival.json", arrivalOutput());
    expect(await progress(id)).toMatchObject({ stage: "partial", missing: ["chapters/tide.json"] });

    await out(id, "chapters/tide.json", tideOutput());
    expect(await progress(id)).toMatchObject({ stage: "complete", missing: [] });
    const run = await loadRun(master, id);
    expect(run.problems).toEqual([]);
    expect(run.review).toBeDefined();

    const { backup } = await applyRun(master, id, { revision: run.revision, now: at() });
    const saved = `${root}/Manuscript Atlas/history/${backup}/manuscript.json`;
    expect(keys()).toContain(saved);
    // remotely-save skips dot paths, so the backup and the applied marker must have none.
    for (const key of [saved, `${root}/Manuscript Atlas/runs/${id}/applied.json`]) {
      expect(key.split("/").filter((part) => part.startsWith("."))).toEqual([]);
      expect(keys()).toContain(key);
    }
    expect((await listRuns(master))[0].appliedAt).toBeDefined();
    const applied = JSON.parse((await files().readText(master))!);
    expect(applied.analysis.chapters.arrival).toBeDefined();
  });

  it("shows invalid output as complete with problems", async () => {
    const id = await prepareRun(master, "initial", at());
    await out(id, "book.json", bookOutput());
    await out(id, "report.md", "Done.");
    await out(id, "chapters/arrival.json", { ...arrivalOutput(), id: "wrong" });
    await out(id, "chapters/tide.json", tideOutput());
    const run = await loadRun(master, id);
    expect(run.progress.stage).toBe("complete");
    expect(run.problems.length).toBeGreaterThan(0);
    await expect(applyRun(master, id, { revision: run.revision, now: at() })).rejects.toThrow("problems");
  });

  it("refuses to apply after the project changed since the page was loaded", async () => {
    const id = await prepareRun(master, "initial", at());
    await out(id, "book.json", bookOutput());
    await out(id, "report.md", "Done.");
    await out(id, "chapters/arrival.json", arrivalOutput());
    await out(id, "chapters/tide.json", tideOutput());
    const { revision } = await loadRun(master, id);
    await put(master, `${await files().readText(master)}\n`);
    await expect(applyRun(master, id, { revision, now: at() })).rejects.toThrow("changed");
  });

  it("validates on the laptop's copy, which lacks the dot placeholders", async () => {
    const id = await prepareRun(master, "initial", at());
    await out(id, "book.json", bookOutput());
    await out(id, "report.md", "Done.");
    await out(id, "chapters/arrival.json", arrivalOutput());
    await out(id, "chapters/tide.json", tideOutput());
    const laptop = await mkdtemp(path.join(tmpdir(), "atlas-laptop-"));
    try {
      // What remotely-save brings down: every object under the book folder, except dot paths and the README.
      for (const [key, { bytes }] of bucket.fake!.objects) {
        const relative = key.slice(root.length + 1);
        if (!key.startsWith(`${root}/`) || relative.split("/").some((part) => part.startsWith("."))) continue;
        await mkdir(path.dirname(path.join(laptop, relative)), { recursive: true });
        await writeFile(path.join(laptop, relative), bytes);
      }
      const folder = path.join(laptop, "Manuscript Atlas", "runs", id);
      expect((await checkRun(folder, localFiles)).problems).toEqual([]);

      // The CLI finds the folder from the book folder, by ID or by the prompt's path.
      const run = (...args: string[]) => promisify(execFile)("npx", ["tsx", "cli/atlas.ts", ...args], { cwd: process.cwd(), env: { ...process.env, ATLAS_LOCAL_ROOT: laptop } });
      expect((await run("run-path", id)).stdout.trim()).toBe(folder);
      expect((await run("run-path", `Manuscript Atlas/runs/${id}`)).stdout.trim()).toBe(folder);
      expect((await run("validate", `Manuscript Atlas/runs/${id}`)).stdout).toContain("OK.");
      await expect(run("run-path", "Manuscript Atlas/runs/2000-01-01_0000-initial")).rejects.toMatchObject({ code: 2 });
    } finally {
      await rm(laptop, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("finding a run on this computer", () => {
  it("takes the book folder from an argument, the environment, or agent-target.json", async () => {
    const app = await mkdtemp(path.join(tmpdir(), "atlas-app-"));
    try {
      expect(await localTarget(app, {})).toEqual({ root: undefined, master: undefined });
      expect(await localTarget(app, { ATLAS_LOCAL_ROOT: "/env" })).toMatchObject({ root: "/env" });
      expect(await localTarget(app, { ATLAS_LOCAL_ROOT: "/env" }, "/arg")).toMatchObject({ root: "/arg" });
      await mkdir(path.join(app, ".local"));
      await writeFile(path.join(app, ".local", "agent-target.json"), JSON.stringify({ master: "/v/Book/Manuscript Atlas/manuscript.json" }));
      expect(await localTarget(app, {})).toEqual({ root: "/v/Book", master: "/v/Book/Manuscript Atlas/manuscript.json" });
      expect(await localTarget(app, { ATLAS_LOCAL_ROOT: "/env" })).toMatchObject({ root: "/env" });
    } finally {
      await rm(app, { recursive: true, force: true });
    }
  });

  it("reports where it looked when the sync has not brought the run", async () => {
    expect(await findLocalRun("2026-03-07_1405-initial", { root: "/nowhere" }, "/")).toEqual({
      tried: ["/nowhere/Manuscript Atlas/runs/2026-03-07_1405-initial"],
    });
  });
});
