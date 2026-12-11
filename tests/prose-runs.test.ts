import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { applyProseRun, loadProseRun, prepareProseRun, triageOverview, type ProseRunInput } from "../lib/prose-runs";
import { viewFindings } from "../lib/prose/findings-view";
import { flagsInScope, triageCap, withinCap } from "../lib/prose/triage";
import type { Flag } from "../lib/prose/stats";
import { loadProjectSettings, saveProjectSettings } from "../lib/project-setup";
import { applyRun, listBackups, listRuns, prepareRun, restoreBackup, updateStatus } from "../lib/runs";
import { dismissedRecord, mergeFindings, type Finding, type FindingOutput } from "../lib/schema/findings";
import { answer, arrivalOutput, at, bookOutput, firstRun, folder, master, problems, read, request, runDirectory, temporary, tide, tideOutput, useRunProject } from "./run-project";

useRunProject();

const echoes = "The lantern swung. Ada watched the lantern.\n\nShe walked quickly and spoke softly.";
const chapterFile = (name: string) => path.join(temporary, "Chapters", name);
const prepare = (input: ProseRunInput) => prepareProseRun(master, input, at());
const context = async (id: string) => read(`runs/${id}/context.json`);

async function reply(id: string, findings: object[]) {
  await writeFile(path.join(runDirectory(id), "out", "findings.json"), JSON.stringify({ findings }));
  await writeFile(path.join(runDirectory(id), "out", "report.md"), "Read them.");
}

async function applyProse(id: string, options: { ownEdits?: boolean } = {}) {
  const run = await loadProseRun(master, id);
  return applyProseRun(master, id, { revision: run.revision, now: at(), ...options });
}

const note = (extra: Partial<FindingOutput> = {}): FindingOutput => ({
  id: "1", type: "clarity", chapterId: "arrival", quote: "The ledger was gone.", verdict: "problem", comment: "Which ledger?", ...extra,
});
const saved = async (): Promise<Finding[]> => (await read("manuscript.findings.json")).findings;

async function dismiss(finding: Finding | undefined, id = finding!.id) {
  const { revision } = await updateStatus(master);
  await saveManuscriptEdit(master, revision, { kind: "finding", id, record: finding && dismissedRecord(finding) });
}

describe("preparing a prose run", () => {
  it("copies only what it covers, with its own guide and prompt", async () => {
    const id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    const { chapters, kind } = await request(id);
    expect(kind).toBe("coach");
    expect(chapters.map(({ required, snapshots }) => [required, snapshots.length])).toEqual([[true, 1], [false, 0]]);
    expect(await readFile(path.join(runDirectory(id), "prose.md"), "utf8")).toContain("line editor");
    const prompt = await readFile(path.join(runDirectory(id), "prompt.md"), "utf8");
    expect(prompt).toContain("prose.md");
    expect(prompt).toContain("out/findings.json");
    expect((await listRuns(master))[0].hasOutput).toBe(false);
  });

  it("finds a pasted passage and refuses one that is not there", async () => {
    const id = await prepare({ kind: "coach", chapterIds: [], passage: "Ada reached the *old* quay.\nThe ledger was gone." });
    expect((await context(id)).scope).toEqual({ chapterIds: ["arrival"], passage: "Ada reached the old quay. The ledger was gone." });
    await expect(prepare({ kind: "coach", chapterIds: [], passage: "Nothing like this is in the book." })).rejects.toThrow("not found");
    await expect(prepare({ kind: "coach", chapterIds: [] })).rejects.toThrow("at least one chapter");
  });

  it("tells coaching where sentences are built alike", async () => {
    await writeFile(chapterFile("01 Arrival.md"), "She came. She sat. She waited. She left.\n\n“Go,” said Bo to nobody at all.");
    let id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    expect((await context(id)).sentenceRuns).toMatchObject([{ type: "run", sentence: "She came. She sat. She waited. She left." }]);
    await reply(id, []);
    expect(await problems(id)).toEqual([]);
    id = await prepare({ kind: "coach", chapterIds: [], passage: "“Go,” said Bo to nobody at all." });
    expect((await context(id)).sentenceRuns).toBeUndefined();
  });

  it("gives a voice run the reference chapters to read", async () => {
    const { title, rows, categories, guidance, watchWords, revision } = await loadProjectSettings(master);
    await saveProjectSettings(master, revision, {
      title, chapters: rows, categories, watchWords,
      guidance: { ...guidance, intentionalStyle: "Fragments.", voiceReferenceKeys: ["tide"] },
    });
    const id = await prepare({ kind: "voice", chapterIds: ["arrival"] });
    expect((await request(id)).chapters.map(({ required, snapshots }) => [required, snapshots.length])).toEqual([[true, 1], [false, 1]]);
    expect((await context(id)).guidance.intentionalStyle).toBe("Fragments.");
  });
});

describe("the findings validator", () => {
  it("wants exact quotes, known chapters, characters and types", async () => {
    const id = await prepare({ kind: "voice", chapterIds: ["arrival"] });
    await reply(id, [
      note({ type: "narration", quote: "Ada reached the new quay." }),
      note({ id: "1", type: "clarity", chapterId: "tide", quote: "The tide rose.", characterId: "nobody" }),
      note({ id: "3", type: "speech", verdict: "intentional", otherQuote: "fix later", flagKey: "x" }),
    ]);
    const found = (await problems(id)).join("\n");
    for (const expected of [
      "findings.0.quote: These words are not in the chapter's copy",
      'findings.1.id: The ID "1" is used twice.',
      'findings.1.chapterId: "tide" is not a chapter under review',
      'findings.1.characterId: Unknown character "nobody".',
      "findings.1.type: Use one of: narration, speech.",
      "findings.2.verdict:",
      "findings.2.otherQuote:",
      "findings.2.flagKey: Only verdict runs",
      "findings.2.characterId: Say whose speech this is.",
    ]) expect(found).toContain(expected);
    await expect(applyProse(id)).rejects.toThrow("problems");
  });

  it("keeps a passage run inside the passage and reports bad shapes", async () => {
    const id = await prepare({ kind: "coach", chapterIds: [], passage: "Ada reached the old quay." });
    await reply(id, [note()]);
    expect((await problems(id)).join("\n")).toContain("outside the passage");
    await reply(id, [{ ...note(), extra: 1 }]);
    expect((await problems(id)).join("\n")).toContain("out/findings.json findings.0:");
  });

  it("notices a findings file the agent wrote", async () => {
    const id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    await reply(id, [note()]);
    expect(await problems(id)).toEqual([]);
    await writeFile(path.join(folder, "manuscript.findings.json"), "{}");
    expect((await problems(id)).join("\n")).toContain("manuscript.findings.json: This file changed");
  });
});

describe("applying and merging findings", () => {
  it("replaces the same scope, keeps the rest, and backs up", async () => {
    let id = await prepare({ kind: "coach", chapterIds: ["arrival", "tide"] });
    await reply(id, [note(), note({ id: "2", chapterId: "tide", quote: "The tide rose." })]);
    expect((await loadProseRun(master, id)).review).toMatchObject({ replaced: 0, kept: 0 });
    await applyProse(id);
    expect((await saved()).map(({ chapterId, kind, runId }) => [chapterId, kind, runId])).toEqual([["arrival", "coach", id], ["tide", "coach", id]]);
    await expect(applyProse(id)).rejects.toThrow("already applied");
    await expect(applyRun(master, id, { revision: "" })).rejects.toThrow("already applied");

    id = await prepare({ kind: "voice", chapterIds: ["arrival"] });
    await reply(id, [note({ type: "narration", otherQuote: "The tide rose." })]);
    // The voice run's scope does not include the chapter the comparison is quoted from.
    expect((await problems(id)).join("\n")).toContain("findings.0.otherQuote");
    await reply(id, [note({ type: "narration", otherQuote: "Ada reached the old quay." })]);
    await applyProse(id);
    expect(await saved()).toHaveLength(3);

    id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    await reply(id, [note({ quote: "Ada reached the old quay.", comment: "New." })]);
    await applyProse(id);
    expect((await saved()).map(({ chapterId, kind, quote }) => [kind, chapterId, quote])).toEqual([
      ["coach", "tide", "The tide rose."], ["voice", "arrival", "The ledger was gone."], ["coach", "arrival", "Ada reached the old quay."],
    ]);

    // The master is untouched, and the findings can be put back.
    expect((await read("manuscript.json")).chapters).toEqual([]);
    const backups = await listBackups(master);
    expect(backups.map(({ label }) => label)).toEqual(["findings", "findings", "findings"]);
    await restoreBackup(master, backups[0].name, (await updateStatus(master)).revision, at());
    expect((await saved()).map(({ quote }) => quote)).toContain("The ledger was gone.");
    expect(await saved()).toHaveLength(3);
  });

  it("replaces only the findings inside a coached passage", async () => {
    let id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    await reply(id, [note(), note({ id: "2", quote: "Ada reached the old quay." })]);
    await applyProse(id);
    id = await prepare({ kind: "coach", chapterIds: [], passage: "Ada reached the old quay." });
    await reply(id, []);
    await applyProse(id);
    expect((await saved()).map(({ quote }) => quote)).toEqual(["The ledger was gone."]);
  });

  it("is not blocked by an analysis applied meanwhile, once confirmed", async () => {
    const id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    await reply(id, [note()]);
    const analysis = await prepareRun(master, "initial", at());
    await answer(analysis, bookOutput(), [arrivalOutput(), tideOutput()]);
    await applyRun(master, analysis, { revision: (await updateStatus(master)).revision, now: at() });
    await expect(applyProse(id)).rejects.toThrow("Confirm");
    await applyProse(id, { ownEdits: true });
    expect(await saved()).toHaveLength(1);
  });
});

describe("dismissing", () => {
  it("keeps a dismissed finding through reruns, sends it, and refuses it again", async () => {
    let id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    await reply(id, [note()]);
    await applyProse(id);
    const [finding] = await saved();
    await dismiss(finding);
    expect((await read("manuscript.author.json")).findingStatus[finding.id]).toMatchObject({ quote: "The ledger was gone.", type: "clarity" });

    id = await prepare({ kind: "coach", chapterIds: ["arrival"] });
    expect((await context(id)).dismissed).toEqual([dismissedRecord(finding)]);
    await reply(id, [note({ comment: "Again." })]);
    expect((await problems(id)).join("\n")).toContain("The author dismissed this finding");
    await reply(id, []);
    await applyProse(id);
    expect((await saved()).map(({ id: kept }) => kept)).toEqual([finding.id]);

    const view = async () => viewFindings(await saved(), (await read("manuscript.author.json")).findingStatus,
      new Map([["arrival", ["The ledger was gone."]]]));
    expect((await view())[0].dismissed).toBe(true);
    await dismiss(undefined, finding.id);
    expect((await view())[0].dismissed).toBe(false);
  });
});

describe("findings against the current text", () => {
  const finding = (extra: Partial<Finding> = {}): Finding =>
    ({ ...note(), id: "f-1", kind: "coach", runId: "r", createdAt: "now", ...extra });

  it("shows the quote in its paragraph, or marks it changed", () => {
    const chapters = new Map<string, string[] | null>([["arrival", ["Ada came. The *ledger* was gone. %% note %%\n\nShe sat."]], ["tide", null]]);
    const [there] = viewFindings([finding()], {}, chapters);
    expect(there).toMatchObject({ stale: false, context: { before: "Ada came. ", quote: "The ledger was gone.", after: "" } });
    expect(viewFindings([finding({ quote: "The ledger was found." })], {}, chapters)[0]).toMatchObject({ stale: true, context: undefined });
    expect(viewFindings([finding({ chapterId: "gone" })], {}, chapters)[0].stale).toBe(true);
    expect(viewFindings([finding({ chapterId: "tide" })], {}, chapters)[0].stale).toBe(false);
  });

  it("still lists a dismissal whose finding is gone from the file", () => {
    const status = { "f-9": dismissedRecord(finding({ id: "f-9" })), other: "unknown shape" };
    expect(viewFindings([], status, new Map())).toMatchObject([{ id: "f-9", dismissed: true }]);
  });
});

describe("verdict runs", () => {
  const verdicts = (flags: { key: string; type: string; chapterId: string; sentence: string }[], verdict = "problem") =>
    flags.map((flag, index) => ({
      id: String(index), flagKey: flag.key, type: flag.type, chapterId: flag.chapterId, quote: flag.sentence, verdict, comment: "c",
    }));

  it("puts the flagged sentences with their keys and surroundings in the context", async () => {
    await writeFile(chapterFile("01 Arrival.md"), echoes);
    const id = await prepare({ kind: "triage", chapterIds: ["arrival"], types: ["echo", "adverb"] });
    const { flags, scope, flagTypes } = await context(id);
    const { book } = await triageOverview(master);
    expect(flags.map(({ key }: Flag) => key).sort()).toEqual(flagsInScope(book, ["arrival"], ["echo", "adverb"]).map(({ key }) => key).sort());
    expect(flags).toContainEqual(expect.objectContaining({
      type: "echo", chapterId: "arrival", sentence: "Ada watched the lantern.", matched: ["lantern"],
      paragraph: "The lantern swung. Ada watched the lantern.", earlier: "The lantern swung.",
    }));
    expect(scope.types).toEqual(["echo", "adverb"]);
    expect(scope.present).toHaveLength(flags.length);
    expect(Object.keys(flagTypes)).toEqual(["echo", "adverb"]);
    await expect(prepare({ kind: "triage", chapterIds: ["arrival"], types: ["passive"] })).rejects.toThrow("Nothing");
    await expect(prepare({ kind: "triage", chapterIds: ["arrival"], types: [] })).rejects.toThrow("kind of flag");
  });

  it("wants one verdict per known key", async () => {
    await writeFile(chapterFile("01 Arrival.md"), echoes);
    const id = await prepare({ kind: "triage", chapterIds: ["arrival"], types: ["echo", "adverb"] });
    const { flags } = await context(id);
    const [first, second] = verdicts(flags);
    await reply(id, [first, { ...first, id: "again" }, { ...second, flagKey: "arrival:echo:made-up" }]);
    const found = (await problems(id)).join("\n");
    expect(found).toContain("already has a verdict");
    expect(found).toContain("Copy the key of one of the flags");
    expect(found).toContain(`The flag "${second.flagKey}" has no verdict.`);
    await reply(id, verdicts(flags).map((entry) => ({ ...entry, quote: "The lantern swung. Ada" })));
    expect((await problems(id)).join("\n")).toContain("Quote words from this flag's sentence.");
  });

  it("skips what is settled, and drops verdicts on sentences that are gone", async () => {
    await writeFile(chapterFile("01 Arrival.md"), echoes);
    const types = ["echo", "adverb"];
    let id = await prepare({ kind: "triage", chapterIds: ["arrival"], types });
    const first = (await context(id)).flags;
    await reply(id, verdicts(first));
    await applyProse(id);
    await expect(prepare({ kind: "triage", chapterIds: ["arrival"], types, skipJudged: true })).rejects.toThrow("already has a verdict");

    const echo = (await saved()).find(({ type }) => type === "echo")!;
    await dismiss(echo);
    await writeFile(chapterFile("01 Arrival.md"), echoes.replace("walked quickly", "ran quickly") + "\n\nHe left slowly.");
    id = await prepare({ kind: "triage", chapterIds: ["arrival"], types, skipJudged: true });
    const next = (await context(id)).flags;
    // The changed sentence and the new one; not the dismissed echo.
    expect(next.map(({ sentence }: Flag) => sentence).sort()).toEqual(["He left slowly.", "She ran quickly and spoke softly."]);
    await reply(id, verdicts(next, "intentional"));
    await applyProse(id);
    expect((await saved()).map(({ quote }) => quote).sort())
      .toEqual(["Ada watched the lantern.", "He left slowly.", "She ran quickly and spoke softly."]);

    // Asking about echoes only leaves the adverb verdicts alone.
    await writeFile(chapterFile("02 Tide.md"), `${tide}\n\nThe lamp burned. A lamp fell.`);
    id = await prepare({ kind: "triage", chapterIds: ["tide"], types: ["echo"] });
    await reply(id, verdicts((await context(id)).flags));
    await applyProse(id);
    expect(await saved()).toHaveLength(4);
  });

  it("caps a run, taking from every chapter and kind", () => {
    const flags = ["a", "b"].flatMap((chapterId) => ["echo", "adverb"].flatMap((type) => Array.from({ length: 100 }, (_, index) =>
      ({ key: `${chapterId}:${type}:${index}`, chapterId, type, sentence: "", marks: [], terms: [] }) as Flag)));
    const taken = withinCap(flags);
    expect(taken).toHaveLength(triageCap);
    expect(new Set(taken.map(({ chapterId, type }) => `${chapterId}:${type}`)).size).toBe(4);
    expect(taken[0].key).toBe("a:echo:0");
  });

  it("merges by key", () => {
    const old = (flagKey: string, chapterId = "arrival"): Finding =>
      ({ ...note({ chapterId, flagKey, type: "echo" }), id: flagKey, kind: "triage", runId: "r", createdAt: "" });
    const result = mergeFindings([old("judged"), old("other"), old("vanished"), old("elsewhere", "tide")], [old("judged")], {
      kind: "triage", scope: { chapterIds: ["arrival"], types: ["echo"], present: ["judged", "other"] }, sent: ["judged"], dismissed: new Set(),
    });
    expect(result.findings.map(({ id }) => id)).toEqual(["other", "elsewhere", "judged"]);
    expect(result.replaced.map(({ id }) => id)).toEqual(["judged", "vanished"]);
  });
});
