import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withWordCounts } from "../lib/chapter-inventory";
import { localManuscriptId, rememberedFileHashes, rememberedProjectSource } from "../lib/local-manuscripts";
import { loadManuscript, type Manuscript } from "../lib/manuscript";
import {
  applyRenames, createProject, inspectNewProject, loadProjectSettings, markAnalyzed, removeChapter, restoreChapter, saveProjectSettings,
} from "../lib/project-setup";
import { defaultCategories, fitPlotDescription, missingDefaults } from "../lib/schema/default-categories";
import type { SetupInput } from "../lib/schema/setup-input";

let temporary: string;
let chapters: string;
let master: string;

beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "atlas-setup-"));
  vi.stubEnv("ATLAS_STATE_DIR", path.join(temporary, "state"));
  chapters = path.join(temporary, "Book", "Chapters");
  master = path.join(temporary, "Book", "Manuscript Atlas", "manuscript.json");
  await mkdir(path.join(chapters, "Archive"), { recursive: true });
  await write("Chapter 01 - Arrival.md", "Ada arrived at the quay.");
  await write("Chapter 02 - Tide.md", "The tide rose over the steps.");
  await write("Chapter 02 - Tide again.md", "An older tide.");
  await write("Interlude.md", "Gulls.");
  await write("Archive/Chapter 01 - Old.md", "Old.");
  await write("picture.png", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true, force: true });
});

const write = (name: string, contents: string) => writeFile(path.join(chapters, name), contents);
const json = async (name: string) => JSON.parse(await readFile(path.join(path.dirname(master), name), "utf8"));
const file = (name: string) => `../Chapters/${name}`;
const row = (name: string, title: string, included = true) => ({ key: file(name), title, files: [file(name)], included });

function input(): SetupInput {
  return {
    title: "The Quay",
    chapters: [
      row("Chapter 01 - Arrival.md", "Arrival"),
      row("Chapter 02 - Tide.md", "Tide"),
      row("Chapter 02 - Tide again.md", "Tide again", false),
      row("Interlude.md", "Interlude", false),
    ],
    categories: [{ name: "Main story", description: "The debt." }, { name: "Family", description: "" }],
    guidance: { premise: "A debt.", intentionalStyle: "", doNotInfer: "", voiceReferenceKeys: [file("Chapter 02 - Tide.md")] },
    watchWords: ["suddenly"],
  };
}

const create = () => createProject(path.join(temporary, "Book"), chapters, input());
const settings = () => loadProjectSettings(master);
const states = async () => Object.fromEntries((await settings()).chapters.map(({ id, state }) => [id, state]));

/** The settings screen's current values, as it would send them back. */
async function currentInput(): Promise<SetupInput> {
  const { title, rows, categories, guidance, watchWords } = await settings();
  return { title, chapters: rows, categories, guidance, watchWords };
}

async function open() {
  const project = await loadManuscript(localManuscriptId(master));
  if ("error" in project) throw new Error(project.error);
  return project;
}

/** Stands in for an agent filling the master. */
async function analyse(data: Partial<Manuscript>) {
  await writeFile(master, JSON.stringify({ ...await json("manuscript.json"), ...data }));
}

describe("new project", () => {
  it("lists only the Markdown files directly in the chapter folder, and writes nothing", async () => {
    const result = await inspectNewProject(path.join(temporary, "Book"), chapters);
    expect(result.files.map((entry) => entry.file)).toEqual(
      ["Chapter 01 - Arrival.md", "Chapter 02 - Tide again.md", "Chapter 02 - Tide.md", "Interlude.md"].map(file));
    expect(result.files[0].words).toBe(5);
    expect(await readdir(path.join(temporary, "Book"))).toEqual(["Chapters"]);
  });

  it("creates a version 2 project that opens with its chapters and no analysis", async () => {
    const created = await create();
    expect(await readdir(created.folder)).toEqual(
      ["manuscript.author.json", "manuscript.json", "manuscript.setup.json"]);
    expect(await json("manuscript.json")).toMatchObject({ schemaVersion: 2, chapters: [], analysis: { chapters: {} } });
    expect(await json("manuscript.setup.json")).toMatchObject({
      chapterFolder: "../Chapters",
      chapters: [{ id: "arrival", title: "Arrival" }, { id: "tide", title: "Tide" }],
      excluded: [file("Chapter 02 - Tide again.md"), file("Interlude.md")],
      categories: [{ id: "main-story" }, { id: "family" }],
      guidance: { premise: "A debt.", voiceReferenceChapterIds: ["tide"] },
    });
    expect((await json("manuscript.author.json")).watchWords).toEqual(["suddenly"]);
    expect(await rememberedProjectSource(master)).toBe(chapters);

    const project = await open();
    expect(project.layers?.warnings).toEqual([]);
    expect(project.data.chapters.map(({ title }) => title)).toEqual(["Arrival", "Tide"]);
    expect((await withWordCounts(project.data, master)).chapters.map(({ wordCount }) => wordCount)).toEqual([5, 6]);
    expect(await states()).toEqual({ arrival: "new", tide: "new" });
    await expect(create()).rejects.toThrow("already exists");
  });

  it("refuses files outside the chapter folder", async () => {
    const bad = input();
    bad.chapters[0].files = [file("Archive/Chapter 01 - Old.md")];
    await expect(createProject(path.join(temporary, "Book"), chapters, bad)).rejects.toThrow("not a Markdown file");
    expect(await readdir(path.join(temporary, "Book"))).toEqual(["Chapters"]);
  });

  it("does not let the setup file widen what the app may read", async () => {
    await create();
    await mkdir(path.join(temporary, "Private"));
    await writeFile(path.join(temporary, "Private", "secret.md"), "Secret.");
    const setup = await json("manuscript.setup.json");
    setup.chapterFolder = "../../Private";
    setup.chapters[0].files = ["../../Private/secret.md"];
    await writeFile(path.join(path.dirname(master), "manuscript.setup.json"), JSON.stringify(setup));
    const result = await settings();
    expect(result.folderMessage).toBeDefined();
    expect(result.chapters[0].state).toBe("missing");
    expect(result.files.every(({ file: name, words }) => !name.includes("secret") || words === undefined)).toBe(true);
  });
});

describe("chapter text", () => {
  it("shows what changed since it was recorded, ignoring comments", async () => {
    await create();
    await analyse({ chapters: [{ id: "arrival", title: "Arrival", summary: "She arrives." }] });
    expect(await states()).toEqual({ arrival: "unrecorded", tide: "new" });

    const before = await settings();
    await markAnalyzed(master, before.revision, [{ id: "arrival", hash: before.chapters[0].hash! }]);
    expect(await states()).toEqual({ arrival: "current", tide: "new" });
    expect((await json("manuscript.json")).chapters).toHaveLength(1);

    await write("Chapter 01 - Arrival.md", "%% note %%\nAda arrived at the quay.");
    expect((await states()).arrival).toBe("current");
    await write("Chapter 01 - Arrival.md", "Ada left the quay.");
    expect((await states()).arrival).toBe("changed");

    const stale = await settings();
    await write("Chapter 01 - Arrival.md", "Ada stayed.");
    await expect(markAnalyzed(master, stale.revision, [{ id: "arrival", hash: stale.chapters[0].hash! }])).rejects.toThrow("changed");
  });

  it("offers a renamed file for a chapter that was never analyzed", async () => {
    await create();
    await rename(path.join(chapters, "Chapter 02 - Tide.md"), path.join(chapters, "Chapter 03 - Tide.md"));
    const result = await settings();
    expect(result.chapters[1].state).toBe("missing");
    expect(result.renames).toMatchObject([{
      from: file("Chapter 02 - Tide.md"), to: file("Chapter 03 - Tide.md"), chapterId: "tide", confidence: "exact-text", sure: true,
    }]);
    expect(result.newFiles).toEqual([file("Chapter 03 - Tide.md")]);
    const pair = { from: file("Chapter 02 - Tide.md"), to: file("Chapter 03 - Tide.md") };

    await expect(applyRenames(master, result.revision, [{ ...pair, to: file("Interlude.md") }])).rejects.toThrow("changed");
    await expect(applyRenames(master, result.revision, [pair, pair])).rejects.toThrow("changed");
    await expect(applyRenames(master, "stale", [pair])).rejects.toThrow("changed");
    await applyRenames(master, result.revision, [pair]);
    expect((await json("manuscript.setup.json")).chapters[1]).toMatchObject({ id: "tide", files: [pair.to] });
    const after = await settings();
    expect(after.renames).toEqual([]);
    expect(after.chapters[1].state).toBe("new");
    expect(await rememberedFileHashes(master)).toHaveProperty([pair.to]);
    expect(await rememberedFileHashes(master)).not.toHaveProperty([pair.from]);
  });

  it("applies several renames at once, even when the text also changed", async () => {
    await create();
    await rename(path.join(chapters, "Chapter 01 - Arrival.md"), path.join(chapters, "Chapter 02 - Arrival.md"));
    await rename(path.join(chapters, "Chapter 02 - Tide.md"), path.join(chapters, "Chapter 03 - Tide.md"));
    await write("Chapter 03 - Tide.md", "The tide fell.");
    const result = await settings();
    expect(result.renames.map(({ confidence, sure }) => [confidence, sure])).toEqual([["exact-text", true], ["exact-title", true]]);
    await applyRenames(master, result.revision, result.renames);
    expect((await json("manuscript.setup.json")).chapters.map(({ id, files }: { id: string; files: string[] }) => [id, files]))
      .toEqual([["arrival", [file("Chapter 02 - Arrival.md")]], ["tide", [file("Chapter 03 - Tide.md")]]]);
  });

  describe("removing chapters", () => {
    const scene = { id: "s1", chapterId: "tide", title: "Quay", characterIds: [], goal: "", change: "", readerNote: "" };

    it("takes a chapter out of the rows and new files, keeps its data, and restores it", async () => {
      await create();
      await analyse({ chapters: [{ id: "tide", title: "Tide", summary: "Water.", sourcePath: file("Chapter 02 - Tide.md") }], scenes: [scene] });
      const before = await settings();
      expect(before.scenes).toEqual({ tide: 1 });
      await expect(removeChapter(master, "stale", "tide")).rejects.toThrow("changed");
      await removeChapter(master, before.revision, "tide");

      const setup = await json("manuscript.setup.json");
      expect(setup.chapters.map(({ id }: { id: string }) => id)).toEqual(["arrival"]);
      expect(setup.removedChapters).toEqual([{ id: "tide", title: "Tide", files: [file("Chapter 02 - Tide.md")] }]);
      expect(setup.excluded).toContain(file("Chapter 02 - Tide.md"));
      expect(setup.guidance.voiceReferenceChapterIds).toEqual([]);
      expect((await json("manuscript.json")).scenes).toHaveLength(1);

      const after = await settings();
      expect(after.rows.map(({ key }) => key)).not.toContain("tide");
      expect(after.rows.flatMap(({ files }) => files)).not.toContain(file("Chapter 02 - Tide.md"));
      expect(after.newFiles).not.toContain(file("Chapter 02 - Tide.md"));
      expect(after.removed).toEqual([{ id: "tide", title: "Tide", files: [file("Chapter 02 - Tide.md")], scenes: 1 }]);
      expect((await open()).data.scenes).toEqual([]);

      // Saving the form keeps it removed.
      await saveProjectSettings(master, after.revision, await currentInput());
      const saved = await json("manuscript.setup.json");
      expect(saved.removedChapters.map(({ id }: { id: string }) => id)).toEqual(["tide"]);
      expect(saved.excluded).toContain(file("Chapter 02 - Tide.md"));
      expect((await open()).data.chapters.map(({ id }) => id)).toEqual(["arrival"]);

      await restoreChapter(master, (await settings()).revision, "tide");
      const restored = await json("manuscript.setup.json");
      expect(restored.chapters.map(({ id }: { id: string }) => id)).toEqual(["arrival", "tide"]);
      expect(restored.removedChapters).toEqual([]);
      expect(restored.excluded).not.toContain(file("Chapter 02 - Tide.md"));
      expect((await open()).data.scenes.map(({ id }) => id)).toEqual(["s1"]);
    });

    it("refuses to remove the last chapter or to save a form row of a removed one", async () => {
      await create();
      await removeChapter(master, (await settings()).revision, "tide");
      await expect(removeChapter(master, (await settings()).revision, "arrival")).rejects.toThrow("at least one");
      const stale = await currentInput();
      stale.chapters.push({ key: "tide", id: "tide", title: "Tide", files: [file("Chapter 02 - Tide.md")], included: true });
      await expect(saveProjectSettings(master, (await settings()).revision, stale)).rejects.toThrow("Restore");
    });
  });
});

describe("settings", () => {
  const plot = (category: string) => ({
    id: "debt", title: "The debt", category,
    beats: [{ sceneId: "s1", kind: "start" as const, summary: "It starts." }],
  });
  const scene = (chapterId: string) => ({ id: "s1", chapterId, title: "Quay", characterIds: [], goal: "", change: "", readerNote: "" });

  it("keeps IDs through renames and leaves plots of a removed category Uncategorized", async () => {
    await create();
    await analyse({ scenes: [scene("arrival")], plotlines: [plot("main-story")] });
    expect((await open()).data.plotlines[0].category).toBe("Main story");

    const renamed = await currentInput();
    renamed.categories[0].name = "The debt";
    renamed.chapters[0].title = "Landing";
    await saveProjectSettings(master, (await settings()).revision, renamed);
    let project = await open();
    expect(project.data.plotlines[0].category).toBe("The debt");
    expect(project.data.chapters[0]).toMatchObject({ id: "arrival", title: "Landing" });

    const removed = await currentInput();
    removed.categories.shift();
    removed.categories.push({ name: "Weather", description: "" });
    await saveProjectSettings(master, (await settings()).revision, removed);
    project = await open();
    expect(project.data.plotlines[0].category).toBeUndefined();
    expect((await json("manuscript.setup.json")).categories.map(({ id }: { id: string }) => id)).toEqual(["family", "weather"]);
    expect((await json("manuscript.json")).plotlines[0].category).toBe("main-story");
  });

  it("merges two chapters and brings an excluded analyzed chapter back with its ID", async () => {
    await create();
    await analyse({ chapters: [
      { id: "arrival", title: "Arrival", summary: "", sourcePath: file("Chapter 01 - Arrival.md") },
      { id: "tide", title: "Tide", summary: "Water.", sourcePath: file("Chapter 02 - Tide.md") },
    ] });
    const merged = await currentInput();
    merged.chapters[0].files.push(...merged.chapters[1].files);
    merged.chapters.splice(1, 1);
    await saveProjectSettings(master, (await settings()).revision, merged);
    expect((await open()).data.chapters.map(({ id }) => id)).toEqual(["arrival"]);

    const split = await currentInput();
    split.chapters[0].files.pop();
    await saveProjectSettings(master, (await settings()).revision, split);
    expect((await open()).data.chapters.map(({ id }) => id)).toEqual(["arrival", "tide"]);

    const excluded = await currentInput();
    excluded.chapters.find(({ id }) => id === "tide")!.included = false;
    await saveProjectSettings(master, (await settings()).revision, excluded);
    expect((await open()).data.chapters.map(({ id }) => id)).toEqual(["arrival"]);
    expect((await settings()).rows.find(({ files }) => files[0] === file("Chapter 02 - Tide.md")))
      .toMatchObject({ id: "tide", title: "Tide", included: false });
  });

  it("refuses a stale page and keeps fields the app does not know", async () => {
    await create();
    const setupFile = path.join(path.dirname(master), "manuscript.setup.json");
    const { revision } = await settings();
    await writeFile(setupFile, JSON.stringify({ ...await json("manuscript.setup.json"), mine: true }));
    await expect(saveProjectSettings(master, revision, await currentInput())).rejects.toThrow("changed");
    await saveProjectSettings(master, (await settings()).revision, await currentInput());
    expect((await json("manuscript.setup.json")).mine).toBe(true);
  });
});

describe("default categories", () => {
  const plot = (list: { name: string; description: string }[]) => list.find(({ name }) => name === "Plot")!.description;
  const tick = (...names: string[]) => fitPlotDescription(defaultCategories
    .map((entry) => ({ ...entry, included: entry.ticked || names.includes(entry.name) })));

  it("starts with four ticked, and keeps Plot clear of what World and Mystery cover", () => {
    expect(defaultCategories.filter(({ ticked }) => ticked).map(({ name }) => name))
      .toEqual(["Plot", "Character", "Relationships", "Thematic"]);
    const original = "External goals, conflicts and events, including mysteries, factions and antagonists.";
    expect(plot(tick())).toBe(original);
    expect(plot(tick("World"))).toBe("External goals, conflicts and events, including mysteries and antagonists.");
    expect(plot(tick("Mystery"))).toBe("External goals, conflicts and events, including factions and antagonists.");
    const both = tick("World", "Mystery");
    expect(plot(both)).toBe("External goals, conflicts and events, including antagonists.");
    expect(plot(fitPlotDescription(both.map((entry) => ({ ...entry, included: entry.ticked }))))).toBe(original);
    const renamed = tick("World").map((entry) => entry.name === "World" ? { ...entry, name: "Politics" } : entry);
    expect(plot(fitPlotDescription(renamed))).not.toContain("factions");
    const edited = [{ name: "Plot", description: "Mine, factions too." }, { name: "World", description: "" }];
    expect(fitPlotDescription(edited)).toEqual(edited);
  });

  it("offers only the names a project lacks, ignoring case", () => {
    const names = missingDefaults([{ name: " plot ", description: "" }, { name: "WORLD", description: "" }]).map(({ name }) => name);
    expect(names).toEqual(["Character", "Relationships", "Thematic", "Mystery"]);
  });
});
