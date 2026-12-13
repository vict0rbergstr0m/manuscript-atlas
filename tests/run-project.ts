import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, vi } from "vitest";
import { localManuscriptId } from "../lib/local-manuscripts";
import { loadManuscript } from "../lib/manuscript";
import { createProject } from "../lib/project-setup";
import { checkRun, formatProblem } from "../lib/run-check";
import { applyRun, loadRun, prepareRun } from "../lib/runs";
import type { BookOutput, ChapterOutput, RunRequest } from "../lib/schema/run";

export let temporary: string;
export let folder: string;
export let master: string;
let minute = 0;
export const at = () => new Date(2026, 2, 7, 14, minute++);
export const arrival = "---\ndraft: 1\n---\nAda reached the *old* quay. %% fix later %%\n\n\tThe ledger was gone.";
export const tide = "The tide rose.\n\n\\*\n\n“Run!” said Bo.";

/** A two-chapter project in a temporary folder, with helpers to play the agent. */
export function useRunProject() {
  beforeEach(async () => {
    minute = 0;
    temporary = await mkdtemp(path.join(tmpdir(), "atlas-runs-"));
    vi.stubEnv("ATLAS_STATE_DIR", path.join(temporary, "state"));
    const chapters = path.join(temporary, "Chapters");
    await mkdir(chapters);
    await writeFile(path.join(chapters, "01 Arrival.md"), arrival);
    await writeFile(path.join(chapters, "02 Tide.md"), tide);
    await createProject(temporary, chapters, {
      title: "The Quay",
      chapters: ["01 Arrival.md", "02 Tide.md"].map((name) => ({ key: name, title: name.slice(3, -3), files: [`../Chapters/${name}`], included: true })),
      categories: [{ name: "Main story", description: "The debt." }, { name: "Family", description: "" }],
      guidance: { premise: "", intentionalStyle: "", doNotInfer: "", voiceReferenceKeys: [] },
      watchWords: [],
    });
    folder = path.join(temporary, "Manuscript Atlas");
    master = path.join(folder, "manuscript.json");
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(temporary, { recursive: true, force: true });
  });
}

export const read = async (name: string) => JSON.parse(await readFile(path.join(folder, name), "utf8"));
export const runDirectory = (id: string) => path.join(folder, "runs", id);
export const request = (id: string): Promise<RunRequest> => read(`runs/${id}/request.json`);

export const scene = (id: string, startQuote: string, extra = {}) => ({
  id, title: id, startQuote, characterIds: ["ada"], goal: "g", change: "c", readerNote: "r", ...extra,
});
export const arrivalOutput = (): ChapterOutput => ({
  id: "arrival", summary: "She arrives.",
  scenes: [scene("quay", "Ada reached the old quay.", { povId: "ada", excerpt: "The ledger was gone." })],
});
export const tideOutput = (): ChapterOutput => ({ id: "tide", summary: "Water.", scenes: [scene("steps", "The tide rose.", { characterIds: ["ada", "bo"] })] });
export const character = (id: string, name: string) =>
  ({ id, name, role: "", startingSituation: "", goal: "", pressure: "", latestState: "", turningPoints: [] });
export const bookOutput = (extra: Partial<BookOutput> = {}): BookOutput => ({
  genre: "Mystery", tense: "Past", pov: "Third",
  characters: [character("ada", "Ada"), character("bo", "Bo")],
  plotlines: [{ id: "debt", title: "The debt", category: "main-story", characterIds: ["ada"], beats: [{ sceneId: "quay", kind: "start", summary: "s" }] }],
  plotConnections: [], acts: [], glossary: [{ id: "ledger", term: "ledger", definition: "A book." }],
  placeAliases: {}, retired: [], ...extra,
});

export async function answer(id: string, book: object, chapters: object[]) {
  const out = path.join(runDirectory(id), "out");
  await writeFile(path.join(out, "book.json"), JSON.stringify(book));
  await writeFile(path.join(out, "report.md"), "Read it all.");
  for (const chapter of chapters) await writeFile(path.join(out, "chapters", `${(chapter as { id: string }).id}.json`), JSON.stringify(chapter));
}

/** Plays an agent on a places run. */
export async function answerPlaces(id: string, output: object) {
  const out = path.join(runDirectory(id), "out");
  await writeFile(path.join(out, "places.json"), JSON.stringify(output));
  await writeFile(path.join(out, "report.md"), "Read it all.");
}

export async function apply(id: string, options: { ownEdits?: boolean; useAi?: Set<string> } = {}) {
  const run = await loadRun(master, id);
  return applyRun(master, id, { revision: run.revision, now: at(), ...options });
}

export async function firstRun() {
  const id = await prepareRun(master, "initial", at());
  await answer(id, bookOutput(), [arrivalOutput(), tideOutput()]);
  await apply(id);
  return id;
}

export const problems = async (id: string) => (await checkRun(runDirectory(id))).problems.map(formatProblem);

export async function open() {
  const project = await loadManuscript(localManuscriptId(master));
  if ("error" in project) throw new Error(project.error);
  return project;
}
