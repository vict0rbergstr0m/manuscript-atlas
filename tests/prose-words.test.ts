import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { isLayered, projectRevision, readProjectFiles } from "../lib/project-files";

let folder: string;
let master: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "atlas-words-"));
  master = path.join(folder, "manuscript.json");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const content = { title: "Book", chapters: [], scenes: [], characters: [] };
async function revision() {
  const files = await readProjectFiles(master);
  return projectRevision(files, isLayered(files, JSON.parse(files.master)));
}

it("keeps watch and ignored words in the author file", async () => {
  await writeFile(master, JSON.stringify({ ...content, schemaVersion: 2 }));
  await writeFile(path.join(folder, "manuscript.setup.json"),
    JSON.stringify({ schemaVersion: 2, title: "Book", chapterFolder: ".", chapters: [] }));
  const change = async (list: "watch" | "ignored", word: string, remove = false) =>
    saveManuscriptEdit(master, await revision(), { kind: "words", list, word, remove });
  await change("watch", "suddenly");
  await change("ignored", "lantern");
  await change("watch", "Suddenly", true);
  expect(JSON.parse(await readFile(path.join(folder, "manuscript.author.json"), "utf8")))
    .toMatchObject({ watchWords: [], ignoredWords: ["lantern"] });
});

it("leaves a version 1 master unchanged", async () => {
  await writeFile(master, JSON.stringify(content));
  await expect(saveManuscriptEdit(master, await revision(), { kind: "words", list: "watch", word: "just", remove: false }))
    .rejects.toThrow("Upgrade");
  expect(await readFile(master, "utf8")).toBe(JSON.stringify(content));
});
