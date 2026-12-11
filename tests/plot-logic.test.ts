import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { applyProseRun, loadProseRun, prepareProseRun, type ProseRunInput } from "../lib/prose-runs";
import { viewFindings } from "../lib/prose/findings-view";
import { listRuns, updateStatus } from "../lib/runs";
import { dismissedRecord, type Finding } from "../lib/schema/findings";
import { at, firstRun, master, problems, read, request, runDirectory, useRunProject } from "./run-project";

useRunProject();

const hole = { id: "1", type: "plot-logic", chapterId: "tide", quote: "The tide rose.", verdict: "unsure",
  comment: "Why does nobody leave?", needs: "A reason to stay." };
const clash = { id: "1", type: "continuity", chapterId: "tide", quote: "The tide rose.", otherQuote: "The ledger was gone.",
  verdict: "problem", comment: "These disagree." };

const prepare = (input: ProseRunInput) => prepareProseRun(master, input, at());
const context = (id: string) => read(`runs/${id}/context.json`);
const saved = async (): Promise<Finding[]> => (await read("manuscript.findings.json")).findings;

async function reply(id: string, findings: object[]) {
  await writeFile(path.join(runDirectory(id), "out", "findings.json"), JSON.stringify({ findings }));
  await writeFile(path.join(runDirectory(id), "out", "report.md"), "Read.");
}

async function applied(input: ProseRunInput, findings: object[]) {
  const id = await prepare(input);
  await reply(id, findings);
  await applyProseRun(master, id, { revision: (await loadProseRun(master, id)).revision, now: at() });
  return id;
}

describe("plot logic runs", () => {
  it("works without an analysis, copies the whole book, and carries the author's note", async () => {
    const id = await prepare({ kind: "plot-logic", chapterIds: ["tide"], note: "  Book 1 of a series. " });
    expect((await request(id)).chapters.map(({ required, snapshots }) => [required, snapshots.length])).toEqual([[false, 1], [true, 1]]);
    expect(await context(id)).toMatchObject({ note: "Book 1 of a series.", story: { scenes: [], threads: [] }, guidance: { premise: "" } });
    expect(await readFile(path.join(runDirectory(id), "plot-logic.md"), "utf8")).toContain("sceptical");
    expect(await readFile(path.join(runDirectory(id), "prompt.md"), "utf8")).toContain("whole book");
    // The kind has a hyphen, and the run must still be listed.
    expect((await listRuns(master)).map(({ request: run }) => run.id)).toEqual([id]);
    expect((await loadProseRun(master, id)).note).toBe("Book 1 of a series.");
    await expect(prepare({ kind: "plot-logic", chapterIds: ["tide"], note: "x".repeat(2001) })).rejects.toThrow("note");
  });

  it("sends the analysis story details when there are any", async () => {
    await firstRun();
    const id = await prepare({ kind: "plot-logic", chapterIds: ["arrival"] });
    const { story, note } = await context(id);
    expect(story.scenes[0]).toMatchObject({ goal: "g" });
    expect(note).toBeUndefined();
  });

  it("validates quotes, scope, the answer needed, and what does not belong", async () => {
    const id = await prepare({ kind: "plot-logic", chapterIds: ["tide"] });
    await reply(id, [
      { ...hole, needs: undefined, rewrite: "No.", verdict: "intentional" },
      { ...hole, id: "2", chapterId: "arrival", quote: "The ledger was gone." },
      { ...hole, id: "3", quote: "Never written.", otherQuote: "Nor this." },
      { ...hole, id: "4", type: "continuity", otherQuote: hole.quote },
    ]);
    const found = (await problems(id)).join("\n");
    for (const expected of [
      "findings.0.needs: Say what the book would need",
      "findings.0.rewrite:",
      "findings.0.verdict:",
      'findings.1.chapterId: "arrival" is not a chapter under review',
      "findings.2.quote: These words are not in the chapter's copy",
      "findings.2.otherQuote: These words are not",
      "findings.3.type: Use one of: plot-logic.",
      "findings.3.otherQuote: Quote another passage",
    ]) expect(found).toContain(expected);

    // A second passage is optional, and may come from a chapter outside the scope.
    await reply(id, [hole, { ...hole, id: "2", quote: "“Run!” said Bo.", otherQuote: "The ledger was gone." }]);
    expect(await problems(id)).toEqual([]);

    const other = await prepare({ kind: "continuity", chapterIds: ["tide"] });
    await reply(other, [{ ...clash, needs: "Nothing." }]);
    expect((await problems(other)).join("\n")).toContain("findings.0.needs: Only plot logic runs");
  });

  it("replaces only its own kind in its scope, and continuity leaves it alone", async () => {
    await applied({ kind: "continuity", chapterIds: ["tide"] }, [clash]);
    await applied({ kind: "plot-logic", chapterIds: ["arrival", "tide"] },
      [hole, { ...hole, id: "2", chapterId: "arrival", quote: "The ledger was gone." }]);
    const kinds = async () => (await saved()).map(({ kind, chapterId }) => `${kind} ${chapterId}`).sort();
    expect(await kinds()).toEqual(["continuity tide", "plot-logic arrival", "plot-logic tide"]);

    await applied({ kind: "plot-logic", chapterIds: ["tide"] }, []);
    expect(await kinds()).toEqual(["continuity tide", "plot-logic arrival"]);

    await applied({ kind: "plot-logic", chapterIds: ["tide"] }, [hole]);
    await applied({ kind: "continuity", chapterIds: ["arrival", "tide"] }, []);
    expect(await kinds()).toEqual(["plot-logic arrival", "plot-logic tide"]);
  });

  it("keeps a dismissal through reruns until restored, and notices changed text", async () => {
    await applied({ kind: "plot-logic", chapterIds: ["tide"] }, [{ ...hole, otherQuote: "The ledger was gone." }]);
    const [finding] = await saved();
    expect(finding).toMatchObject({ kind: "plot-logic", needs: "A reason to stay.", otherChapterId: "arrival" });

    const chapters = new Map([["arrival", ["The ledger was gone."]], ["tide", ["The tide rose."]]]);
    expect(viewFindings([finding], {}, chapters)[0].stale).toBe(false);
    expect(viewFindings([finding], {}, new Map([...chapters, ["tide", ["It fell."]]]))[0].stale).toBe(true);
    expect(viewFindings([finding], {}, new Map([...chapters, ["arrival", ["It was back."]]]))[0].stale).toBe(true);

    const dismiss = async (record?: ReturnType<typeof dismissedRecord>) =>
      saveManuscriptEdit(master, (await updateStatus(master)).revision, { kind: "finding", id: finding.id, record });
    await dismiss(dismissedRecord(finding));
    expect(viewFindings([], (await read("manuscript.author.json")).findingStatus, chapters))
      .toMatchObject([{ dismissed: true, needs: "A reason to stay." }]);

    const id = await prepare({ kind: "plot-logic", chapterIds: ["tide"] });
    expect((await context(id)).dismissed).toEqual([dismissedRecord(finding)]);
    await reply(id, [{ ...hole, comment: "Asked another way." }]);
    expect((await problems(id)).join("\n")).toContain("The author dismissed this finding");
    await reply(id, []);
    await applyProseRun(master, id, { revision: (await loadProseRun(master, id)).revision, now: at() });
    expect((await saved()).map(({ id: kept }) => kept)).toEqual([finding.id]);

    // A continuity note on the same words is a different matter.
    const other = await prepare({ kind: "continuity", chapterIds: ["tide"] });
    expect((await context(other)).dismissed).toEqual([]);

    await dismiss(undefined);
    expect((await read("manuscript.author.json")).findingStatus).toEqual({});
  });
});
