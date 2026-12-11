import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import demo from "../examples/lantern-archive.json";
import { bibleModel, storyBible } from "../lib/bible";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { applyProseRun, loadProseRun, prepareProseRun } from "../lib/prose-runs";
import { viewFindings } from "../lib/prose/findings-view";
import { applyRun, loadRun, prepareRun, updateStatus } from "../lib/runs";
import { dismissedRecord, type Finding } from "../lib/schema/findings";
import { editActionSchema, type EditAction } from "../lib/schema/edit-actions";
import { validateManuscript, type Manuscript } from "../lib/schema/manuscript";
import type { BookOutput, ChapterOutput } from "../lib/schema/run";
import {
  absenceOrders, absences, chapterRange, characterOverview, chronology, knowledge, knowledgeColumns, objectStretches, objectTracking, openFindings,
  threads, threadSpan, timeline,
} from "../lib/story";
import { gapLabel } from "../lib/schema/story-time";
import {
  answer, apply, arrivalOutput, at, bookOutput, firstRun, master, open, problems, read, request, runDirectory, scene, tideOutput, useRunProject,
} from "./run-project";

useRunProject();

const book = (extra: Partial<BookOutput> = {}) => bookOutput({
  threads: [{ id: "gap", title: "The gap", openedSceneId: "quay", status: "paid-off", closedSceneId: "steps" }],
  facts: [{ id: "gone", fact: "The ledger is gone.", readerSceneId: "quay",
    knows: [{ characterId: "ada", sceneId: "quay", how: "Sees it" }, { characterId: "bo", sceneId: "steps" }] }],
  objects: [{ id: "book", name: "The ledger", events: [{ sceneId: "quay", state: "missing" }, { sceneId: "steps", holderId: "bo" }] }],
  ...extra,
});
const detailed = (): ChapterOutput[] => {
  const [first, second] = [arrivalOutput(), tideOutput()];
  first.scenes[0] = { ...first.scenes[0], purpose: "Opens.", conflict: "None yet.", outcome: "Loss.", openingHook: "Quay.",
    closingHook: "Gone.", storyOrder: 20, storyDay: 1, storyTime: "Dusk", storyCertainty: "stated" };
  second.scenes[0] = { ...second.scenes[0], purpose: "Turns.", storyOrder: 10, storyPeriod: "Childhood" };
  return [first, second];
};

async function run(output: BookOutput, chapters: ChapterOutput[], backfill = false) {
  const id = await prepareRun(master, backfill ? "update" : "initial", at(), { backfill });
  await answer(id, output, chapters);
  expect(await problems(id)).toEqual([]);
  const { review } = await loadRun(master, id);
  await apply(id);
  return { id, review: review!, ...await open() };
}

async function edit(action: EditAction) {
  const project = await open();
  return saveManuscriptEdit(master, project.revision!, { kind: "record", action: editActionSchema.parse(action) });
}

async function failing(output: object, chapters: object[] = detailed()) {
  const id = await prepareRun(master, "initial", at());
  await answer(id, output, chapters);
  return (await problems(id)).join("\n");
}

describe("story details in analysis runs", () => {
  it("applies them, reviews them and hands them to the next run", async () => {
    const { data, review } = await run(book(), detailed());
    expect(review.sections.map(({ title }) => title)).toEqual(expect.arrayContaining(["Setups and payoffs", "Who knows what", "Objects"]));
    expect(data.scenes[0]).toMatchObject({ purpose: "Opens.", storyOrder: 20, storyCertainty: "stated" });
    expect([data.threads, data.facts, data.objects].map((list) => list?.length)).toEqual([1, 1, 1]);
    const next = await prepareRun(master, "initial", at());
    const context = await read(`runs/${next}/context.json`);
    expect(context.previous.facts[0].id).toBe("gone");
    expect(context.previous.scenes[0].storyOrder).toBe(20);
  });

  it("keeps output and masters without them valid", async () => {
    await firstRun();
    const saved = await read("manuscript.json");
    expect([saved.threads, saved.facts, saved.objects]).toEqual([undefined, undefined, undefined]);
    expect(validateManuscript((await open()).data).issues).toBeUndefined();
  });

  it("checks references and how thread fields fit together", async () => {
    const report = await failing(book({
      threads: [
        { id: "a", title: "A", openedSceneId: "nowhere", status: "paid-off" },
        { id: "b", title: "B", openedSceneId: "steps", status: "open", closedSceneId: "quay" },
      ],
      facts: [{ id: "f", fact: "F", readerSceneId: "x", knows: [{ characterId: "zed" }, { characterId: "zed" }] }],
      objects: [{ id: "o", name: "O", events: [{ sceneId: "quay" }, { sceneId: "quay", holderId: "zed" }] }],
    }));
    for (const message of ['Unknown scene "nowhere"', "needs the scene that pays it off", "Only a paid-off thread",
      "comes before the opening scene", 'Unknown scene "x"', 'Unknown character "zed"', "listed twice", "Say who holds", "two events"]) {
      expect(report).toContain(message);
    }
  });

  it("requires existing story records to be kept or retired", async () => {
    await run(book(), detailed());
    const report = await failing(bookOutput(), detailed());
    for (const id of ["gap", "gone", "book"]) expect(report).toContain(`The existing ID "${id}" is missing`);
    const retired = ["gap", "gone", "book"].map((id) => ({ id, reason: "Cut." }));
    const { data } = await run(bookOutput({ retired }), detailed());
    expect([data.threads, data.facts, data.objects]).toEqual([undefined, undefined, undefined]);
  });

  it("offers to add them to unchanged chapters, and then requires them", async () => {
    await firstRun();
    expect((await updateStatus(master)).lackingStory.map(({ id }) => id)).toEqual(["arrival", "tide"]);
    await expect(prepareRun(master, "update", at())).rejects.toThrow("Nothing changed");
    const id = await prepareRun(master, "update", at(), { backfill: true });
    expect((await request(id)).chapters.map(({ required, backfill }) => [required, backfill])).toEqual([[true, true], [true, true]]);
    expect(await readFile(path.join(runDirectory(id), "prompt.md"), "utf8")).toContain("add the story details");
    await answer(id, bookOutput(), [arrivalOutput(), tideOutput()]);
    expect((await problems(id)).join("\n")).toContain("give every scene a storyOrder");
    expect((await problems(id)).join("\n")).toContain("give every scene a storyDay");
    await answer(id, book(), detailed());
    expect(await problems(id)).toEqual([]);
    await apply(id);
    expect((await updateStatus(master)).lackingStory).toEqual([]);
  });
});

describe("your story records", () => {
  it("overrides, adds, removes and keeps them through later runs", async () => {
    await run(book(), detailed());
    await edit({ type: "set", key: "scene:quay", values: { purpose: "Mine.", storyOrder: "5", closingHook: "" } });
    await edit({ type: "set", key: "thread:gap", values: { status: "abandoned", closedSceneId: "" } });
    await edit({ type: "set", key: "fact:gone", values: { "knows.bo": { sceneId: "", how: "Guessed" } } });
    await edit({ type: "set", key: "object:book", values: { "events.quay": { holderId: "ada", state: "" } } });
    const thread = await edit({ type: "add", kind: "thread", values: { title: "Rope", openedSceneId: "quay" } });
    const fact = await edit({ type: "add", kind: "fact", values: { fact: "Bo can swim." } });
    await edit({ type: "add", kind: "object", values: { name: "Rope" } });
    await edit({ type: "set", key: `fact:${fact}`, values: { "knows.bo": { how: "Always" } } });
    await expect(edit({ type: "set", key: "scene:quay", values: { storyOrder: "soon" } })).rejects.toThrow("number");
    await expect(edit({ type: "set", key: "object:book", values: { "events.steps": { holderId: "zed" } } })).rejects.toThrow("character");

    const changed = detailed();
    changed[0].scenes[0].purpose = "The AI's new idea.";
    const { data, review, layers } = await run(book(), changed);
    expect(review.conflicts.map(({ key, field }) => `${key}.${field}`)).toEqual(["scene:quay.purpose"]);
    expect(data.scenes[0]).toMatchObject({ purpose: "Mine.", storyOrder: 5 });
    expect(data.scenes[0].closingHook).toBeUndefined();
    expect(data.threads!.find(({ id }) => id === "gap")).toMatchObject({ status: "abandoned" });
    expect(data.threads!.find(({ id }) => id === thread)).toMatchObject({ title: "Rope", status: "open" });
    expect(data.facts!.find(({ id }) => id === "gone")!.knows[1]).toEqual({ characterId: "bo", how: "Guessed" });
    expect(data.facts!.find(({ id }) => id === fact)!.knows).toEqual([{ characterId: "bo", how: "Always" }]);
    expect(data.objects![0].events[0]).toEqual({ sceneId: "quay", holderId: "ada" });
    expect(data.objects!.map(({ name }) => name)).toEqual(["The ledger", "Rope"]);
    expect(layers!.warnings).toEqual([]);

    await edit({ type: "remove", key: "object:book" });
    await edit({ type: "remove", key: `thread:${thread}` });
    const after = (await open()).data;
    expect(after.objects!.map(({ name }) => name)).toEqual(["Rope"]);
    expect(after.threads!.map(({ id }) => id)).toEqual(["gap"]);
  });

  it("follows merged and removed characters", async () => {
    await run(book(), detailed());
    await edit({ type: "merge", key: "character:bo", into: "character:ada" });
    let { data } = await open();
    expect(data.facts![0].knows.map(({ characterId }) => characterId)).toEqual(["ada"]);
    expect(data.objects![0].events[1].holderId).toBe("ada");
    expect(validateManuscript(data).issues).toBeUndefined();
    await edit({ type: "unmerge", key: "character:bo" });
    await edit({ type: "remove", key: "character:bo" });
    ({ data } = await open());
    expect(data.facts![0].knows).toHaveLength(1);
    // The only thing known about that moment was who held it.
    expect(data.objects![0].events).toHaveLength(1);
    expect(validateManuscript(data).issues).toBeUndefined();
  });

  it("refuses an agent record that repeats one of yours", async () => {
    await run(book(), detailed());
    await edit({ type: "add", kind: "object", values: { name: "Rope" } });
    expect(await failing(book({ objects: [...book().objects!, { id: "rope", name: "rope", events: [] }] }))).toContain("already added");
  });
});

describe("continuity runs", () => {
  const note = { id: "1", type: "continuity", chapterId: "tide", quote: "The tide rose.", otherQuote: "The ledger was gone.",
    verdict: "problem", comment: "These disagree." };
  async function reply(id: string, findings: object[]) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(runDirectory(id), "out", "findings.json"), JSON.stringify({ findings }));
    await writeFile(path.join(runDirectory(id), "out", "report.md"), "Read.");
  }

  it("needs two exact passages and keeps a dismissal", async () => {
    await run(book(), detailed());
    const id = await prepareProseRun(master, { kind: "continuity", chapterIds: ["tide"] }, at());
    expect((await request(id)).chapters.map(({ required, snapshots }) => [required, snapshots.length])).toEqual([[false, 1], [true, 1]]);
    expect(await readFile(path.join(runDirectory(id), "continuity.md"), "utf8")).toContain("continuity reader");
    expect((await read(`runs/${id}/context.json`)).story.facts).toHaveLength(1);
    await reply(id, [{ ...note, otherQuote: undefined }]);
    expect((await problems(id)).join()).toContain("needs both passages");
    await reply(id, [{ ...note, otherQuote: "Never written." }]);
    expect((await problems(id)).join()).toContain("not in the chapter's copy");
    await reply(id, [note]);
    expect(await problems(id)).toEqual([]);
    await expect(applyRun(master, id, { revision: (await loadRun(master, id)).revision })).rejects.toThrow("does not change the analysis");
    await applyProseRun(master, id, { revision: (await loadProseRun(master, id)).revision, now: at() });
    const [finding]: Finding[] = (await read("manuscript.findings.json")).findings;
    expect(finding).toMatchObject({ kind: "continuity", otherChapterId: "arrival" });

    const chapters = new Map([["arrival", ["The ledger was gone."]], ["tide", ["The tide rose."]]]);
    expect(viewFindings([finding], {}, chapters)[0].stale).toBe(false);
    expect(viewFindings([finding], {}, new Map([...chapters, ["arrival", ["It was back."]]]))[0].stale).toBe(true);

    await saveManuscriptEdit(master, (await updateStatus(master)).revision, { kind: "finding", id: finding.id, record: dismissedRecord(finding) });
    const again = await prepareProseRun(master, { kind: "continuity", chapterIds: ["tide"] }, at());
    await reply(again, [note]);
    expect((await problems(again)).join()).toContain("dismissed");
  });
});

describe("derived views", () => {
  const data = (): Manuscript => ({
    title: "T", plotlines: [], plotConnections: [], acts: [],
    chapters: ["one", "two", "three", "four"].map((id) => ({ id, title: id, summary: `About ${id}.` })),
    scenes: [["a", "one", ["x", "y"], 10], ["b", "two", ["y"], 30], ["c", "three", ["y"], 20], ["d", "four", ["x"], undefined]]
      .map(([id, chapterId, characterIds, storyOrder]) => ({ id, chapterId, characterIds, storyOrder, title: id,
        goal: "", change: "", readerNote: "" }) as Manuscript["scenes"][number]),
    characters: [["x", "Xan"], ["y", "Yve"], ["z", "Zed"]].map(([id, name]) => ({ id, name, role: "", startingSituation: "",
      goal: `${name} wants`, pressure: "", latestState: `${name} at the end`, turningPoints: [] })),
    threads: [{ id: "t", title: "Late payoff", openedSceneId: "a", status: "paid-off", closedSceneId: "c", payoff: "It was Zed." },
      { id: "u", title: "Left", openedSceneId: "b", status: "abandoned" }],
    facts: [{ id: "f", fact: "The secret.", readerSceneId: "c", knows: [{ characterId: "x" }, { characterId: "y", sceneId: "c" }] },
      { id: "g", fact: "The end.", readerSceneId: "d", knows: [] }],
    objects: [{ id: "o", name: "Cup", events: [{ sceneId: "c", holderId: "y" }, { sceneId: "a", state: "full" }] }],
  });

  it("orders story time and marks what goes back", () => {
    const { told, unplaced } = chronology(data());
    expect(told.map(({ scene, back }) => [scene.id, back])).toEqual([["a", false], ["c", true], ["b", false]]);
    expect(unplaced.map(({ scene }) => scene.id)).toEqual(["d"]);
  });

  it("lays out undated scenes by story order and chapter, without labels", () => {
    const manuscript = data();
    manuscript.acts = [{ id: "act", title: "Act", startChapterId: "two", endChapterId: "four" }];
    manuscript.scenes = manuscript.scenes.map((scene) => ({ ...scene,
      storyTime: { a: "Monday", b: "Friday", c: "Tuesday" }[scene.id] }));
    manuscript.scenes.push({ ...manuscript.scenes[0], id: "e", storyOrder: 30, storyTime: "Friday" });
    const result = timeline(manuscript);
    expect(result.points.map(({ id, order, back }) => [id, order, back]))
      .toEqual([["a", 0, false], ["e", 2, false], ["b", 2, false], ["c", 1, true]]);
    expect(result.rows.map(({ kind, label }) => [kind, label])).toEqual(Array(3).fill(["undated", undefined]));
    expect(result.undated).toBe(4);
    // Two scenes need more room than one; points sit inside their own chapter's column.
    expect(result.width).toBe(36 + 28 + 28);
    expect(result.points[0].x).toBeCloseTo(9 / 92 * 100);
    expect(result.columns.map(({ number }) => number)).toEqual([1, 2, 3]);
    expect(result.acts[0].x).toBeCloseTo(36 / 92 * 100);
    expect(result.acts[0].width).toBeCloseTo(56 / 92 * 100);
    expect(result.reading[0].when).toBe("Monday – Friday");
    expect(result.story.map(({ number, scenes }) => [number, scenes.map(({ id }) => id)]))
      .toEqual([[1, ["a"]], [3, ["c"]], [1, ["e"]], [2, ["b"]]]);
    expect(result.unplaced.map(({ id }) => id)).toEqual(["d"]);
  });

  it("lays out days with breaks, times of day, periods below and undated scenes last", () => {
    const manuscript = data();
    const base = manuscript.scenes[0];
    const scene = (id: string, chapterId: string, extra: Partial<typeof base>) =>
      ({ ...base, id, chapterId, storyOrder: undefined, ...extra });
    manuscript.scenes = [
      scene("late", "one", { storyDay: 25, storyOrder: 60 }),
      scene("night", "one", { storyDay: 1, timeOfDay: "night", storyOrder: 40 }),
      scene("morning", "two", { storyDay: 1, timeOfDay: "morning", storyOrder: 30, approximate: true }),
      scene("youth", "two", { storyPeriod: "Youth", storyOrder: 5 }),
      scene("war", "three", { storyPeriod: "The war", storyOrder: 10 }),
      scene("next", "three", { storyDay: 2, storyOrder: 50 }),
      scene("loose", "four", { storyOrder: 45 }),
    ];
    const result = timeline(manuscript);
    expect(result.rows.map(({ kind, label }) => [kind, label])).toEqual([
      ["day", "Day 25"], ["gap", "about 3 weeks"], ["day", "Day 2"], ["day", "Day 1"],
      ["heading", "Before the story"], ["period", "The war"], ["period", "Youth"],
      ["heading", "No day yet"], ["undated", undefined],
    ]);
    const y = Object.fromEntries(result.points.map((point) => [point.id, point.y]));
    expect(y.night).toBeLessThan(y.morning);
    expect(y.next).toBeLessThan(y.night);
    expect(y.war).toBeLessThan(y.youth);
    expect(result.points.map(({ id, back }) => [id, back])).toEqual([["late", false], ["night", true], ["morning", true],
      ["youth", true], ["war", true], ["next", true], ["loose", true]]);
    expect(result.reading.map(({ when }) => when)).toEqual(["Days 1–25", "Youth, Day 1", "The war, Day 2", undefined]);
    expect(result.points[2].when).toBe("about Day 1, morning");
    // The author's order of periods wins over story order.
    expect(timeline({ ...manuscript, periodOrder: ["The war", "Youth"] }).rows.filter(({ kind }) => kind === "period")
      .map(({ label }) => label)).toEqual(["Youth", "The war"]);
    expect([gapLabel(3), gapLabel(21), gapLabel(100), gapLabel(800)]).toEqual(["3 days", "about 3 weeks", "about 3 months", "about 2 years"]);
    expect(storyBible(manuscript)).toContain("**two** (Youth, Day 1)");
  });

  it("groups threads and follows knowledge and objects as of a chapter", () => {
    expect(threads(data()).paid[0].chaptersBetween).toBe(2);
    expect(threads(data()).abandoned.map(({ id }) => id)).toEqual(["u"]);
    const early = knowledge(data(), { through: "two", character: "y" });
    expect(early.facts.map(({ id, knows, own }) => [id, knows.length, own])).toEqual([["f", 1, undefined]]);
    expect(early.later).toBe(1);
    expect(knowledge(data(), { through: "three", character: "y" }).facts[0].own?.at?.label).toBe("Ch. 3, Sc. 1");
    expect(objectTracking(data())[0].events.map(({ sceneId }) => sceneId)).toEqual(["a", "c"]);
    expect(objectTracking(data(), "two")[0].last?.state).toBe("full");
  });

  it("finds gaps between appearances, skipping unanalyzed chapters", () => {
    const [x, y] = absences(data());
    expect(x).toMatchObject({ id: "x", longest: 2, gaps: [{ from: 2, to: 3, length: 2 }], goneFor: 0 });
    expect(y).toMatchObject({ id: "y", longest: 0, goneFor: 1, lastSeen: 3 });
    const partial = data();
    partial.scenes = partial.scenes.filter(({ id }) => id !== "b");
    expect(absences(partial)[0].gaps).toEqual([{ from: 3, to: 3, length: 1 }]);
  });

  it("places setups on the chapter axis", () => {
    const { paid, abandoned } = threads(data());
    expect(threadSpan(paid[0], 4)).toEqual({ from: 1, to: 3 });
    expect(threadSpan(abandoned[0], 4)).toEqual({ from: 2, to: 2 });
    expect(threadSpan({ ...paid[0], status: "open" }, 4)).toEqual({ from: 1, to: 4 });
    // A payoff the author moved before the setup still draws between the two.
    expect(threadSpan({ ...paid[0], opened: paid[0].closed, closed: paid[0].opened }, 4)).toEqual({ from: 1, to: 3 });
    expect(threadSpan({ ...paid[0], opened: undefined }, 4)).toBeUndefined();
    expect([chapterRange({ from: 2, to: 2 }), chapterRange({ from: 2, to: 5 })]).toEqual(["2", "2–5"]);
  });

  it("lists the characters of the facts, the chosen one first", () => {
    expect(knowledgeColumns(data()).map(({ id }) => id)).toEqual(["x", "y"]);
    expect(knowledgeColumns(data(), "y").map(({ id }) => id)).toEqual(["y", "x"]);
    expect(knowledgeColumns(data(), "z").map(({ id }) => id)).toEqual(["z", "x", "y"]);
  });

  it("stretches an object from each appearance to the next or the cutoff", () => {
    const [cup] = objectTracking(data());
    expect(objectStretches(cup.events, 4).map(({ from, to, holderId, state }) => [from, to, holderId, state]))
      .toEqual([[1, 2, undefined, "full"], [3, 4, "y", undefined]]);
    const twice = objectTracking({ ...data(), objects: [{ id: "o", name: "Cup",
      events: [{ sceneId: "a", state: "full" }, { sceneId: "a", holderId: "x" }] }] });
    expect(twice[0].events).toHaveLength(2);
    expect(objectStretches(twice[0].events, 2)).toMatchObject([{ from: 1, to: 2, holderId: "x", events: [{}, {}] }]);
    expect(objectStretches([], 4)).toEqual([]);
  });

  it("orders absences both ways and counts findings still open", () => {
    expect(absenceOrders(absences(data()))).toEqual({ gap: ["x", "y"], appearances: ["y", "x"] });
    const findings = [{ dismissed: false }, { dismissed: true }, { dismissed: false, verdict: "intentional" }, { dismissed: false, verdict: "unsure" }];
    expect(openFindings(findings)).toEqual([findings[0], findings[3]]);
  });

  it("writes a bible without later chapters", () => {
    const early = storyBible(data(), "two");
    expect(early).toContain("through chapter 2 of 4");
    expect(early).not.toMatch(/About three|wants|at the end|The secret|It was Zed|### Zed|The end\./);
    expect(early).toContain("Late payoff** (set up in Ch. 1, Sc. 1; open)");
    const whole = storyBible(data());
    expect(whole).toContain("Latest state: Xan at the end");
    expect(whole).toContain("paid off in Ch. 3, Sc. 1: It was Zed.");
  });

  it("filters the bible page and its Markdown in one place", () => {
    const late = /About three|wants|at the end|The secret|It was Zed|"name":"Zed"|The end\./;
    const early = bibleModel(data(), "two");
    expect(JSON.stringify(early)).not.toMatch(late);
    expect(early.characters.every((character) => !("goal" in character))).toBe(true);
    // Everything the page can list is in the export, and the export is written from nothing else.
    for (const through of [undefined, ...data().chapters.map(({ id }) => id)]) {
      const model = bibleModel(data(), through);
      const headings = [...storyBible(data(), through).matchAll(/^### (.*)$/gm)].map((match) => match[1]);
      expect(headings).toEqual([...model.characters.map(({ name }) => name), ...model.places.map(({ name }) => name),
        ...model.plots.map(({ title }) => title), ...model.objects.map(({ name }) => name)]);
      expect(model.chapters).toHaveLength(through ? data().chapters.findIndex(({ id }) => id === through) + 1 : data().chapters.length);
    }
    expect(JSON.stringify(bibleModel(data()))).toMatch(late);
  });

  it("derives what a character’s page shows", () => {
    const overview = characterOverview(data(), "y");
    expect(overview.scenes.length).toBe(overview.chapters.flatMap(({ scenes }) => scenes).length);
    expect(overview.chapters).toHaveLength(data().chapters.length);
    expect(overview.holds).toEqual([{ id: expect.any(String), name: "Cup", chapters: [3], now: true }]);
  });

  it("has a valid demo with the new data", () => {
    const result = validateManuscript(demo);
    expect(result.issues).toBeUndefined();
    expect(chronology(result.data!).read.filter(({ back }) => back).map(({ scene }) => scene.id)).toEqual(["pilot-signal"]);
    expect(threads(result.data!).abandoned).toHaveLength(1);
  });
});
