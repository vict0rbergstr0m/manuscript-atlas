import { describe, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { loadRun, prepareRun } from "../lib/runs";
import { editActionSchema, type EditAction } from "../lib/schema/edit-actions";
import { orderPeriods } from "../lib/schema/story-time";
import type { ChapterOutput } from "../lib/schema/run";
import { answer, apply, at, bookOutput, master, open, problems, read, scene, useRunProject } from "./run-project";

useRunProject();

type Extra = Record<string, unknown>;
const quotes = { arrival: "Ada reached the old quay.", tide: "The tide rose." };
const chapter = (id: "arrival" | "tide", scenes: [string, Extra][]): ChapterOutput =>
  ({ id, summary: "s", scenes: scenes.map(([name, extra]) => scene(name, quotes[id], extra)) as ChapterOutput["scenes"] });

/** quay is Day 1, loft the same night, steps Day 2, pier Day 3. */
const days = (extra: Record<string, Extra> = {}) => {
  const of = (id: string, given: Extra): [string, Extra] => [id, { purpose: "p", ...given, ...extra[id] }];
  return [
    chapter("arrival", [of("quay", { storyOrder: 10, storyDay: 1 }), of("loft", { storyOrder: 20, storyDay: 1, timeOfDay: "night" })]),
    chapter("tide", [of("steps", { storyOrder: 30, storyDay: 2 }), of("pier", { storyOrder: 40, storyDay: 3 })]),
  ];
};

async function run(chapters: ChapterOutput[]) {
  const id = await prepareRun(master, "initial", at());
  await answer(id, bookOutput(), chapters);
  expect(await problems(id)).toEqual([]);
  const { review } = await loadRun(master, id);
  await apply(id);
  return review!;
}

async function edit(action: EditAction) {
  const project = await open();
  await saveManuscriptEdit(master, project.revision!, { kind: "record", action: editActionSchema.parse(action) });
}

const shown = async (field: "storyDay" | "storyPeriod" = "storyDay") =>
  Object.fromEntries((await open()).data.scenes.map((entry) => [entry.id, entry[field]]));

describe("moving the timeline", () => {
  it("moves Day 1, keeps it through an update and undoes it", async () => {
    await run(days());
    await edit({ type: "set", key: "scene:pier", values: { storyDay: "9" } });
    await edit({ type: "dayOne", sceneId: "steps" });
    expect(await shown()).toEqual({ quay: 0, loft: 0, steps: 1, pier: 8 });
    // The AI counts from elsewhere next time; your scene stays Day 1.
    const review = await run(days({ quay: { storyDay: 11 }, loft: { storyDay: 11 }, steps: { storyDay: 14 }, pier: { storyDay: 15 } }));
    expect(await shown()).toEqual({ quay: -2, loft: -2, steps: 1, pier: 8 });
    expect(review.conflicts).toMatchObject([{ field: "storyDay", mine: 8, ai: 2, raw: 15 }]);
    await edit({ type: "dayOne", sceneId: null });
    expect(await shown()).toEqual({ quay: 11, loft: 11, steps: 14, pier: 21 });
    // Typing the number that shows anyway gives the day back to the AI.
    await edit({ type: "dayOne", sceneId: "steps" });
    await edit({ type: "set", key: "scene:pier", values: { storyDay: "2" } });
    expect((await read("manuscript.author.json")).overrides["scene:pier"]).toBeUndefined();
  });

  it("changes a gap once, moving that scene and all later ones, through updates", async () => {
    await run(days());
    await edit({ type: "set", key: "scene:pier", values: { storyDay: "5" } });
    await edit({ type: "gap", sceneId: "steps", days: 4 });
    expect(await shown()).toEqual({ quay: 1, loft: 1, steps: 5, pier: 8 });
    // An AI that now counts the same gap does not add it twice, and a scene it puts in between does not eat it.
    await run(days({ steps: { storyDay: 5 }, pier: { storyDay: 6 } }));
    expect(await shown()).toEqual({ quay: 1, loft: 1, steps: 5, pier: 8 });
    const added = days();
    added[0].scenes.push(scene("walk", quotes.arrival, { purpose: "p", storyOrder: 25, storyDay: 1 }) as ChapterOutput["scenes"][number]);
    await run(added);
    expect(await shown()).toEqual({ quay: 1, loft: 1, walk: 1, steps: 5, pier: 8 });
    await edit({ type: "gap", sceneId: "steps", days: null });
    expect(await shown()).toEqual({ quay: 1, loft: 1, walk: 1, steps: 2, pier: 5 });
    await expect(edit({ type: "gap", sceneId: "quay", days: 2 })).rejects.toThrow("earlier day");
  });

  it("keeps Day 1 where it is when a gap before it changes", async () => {
    await run(days());
    await edit({ type: "dayOne", sceneId: "steps" });
    await edit({ type: "gap", sceneId: "steps", days: 10 });
    expect(await shown()).toEqual({ quay: -9, loft: -9, steps: 1, pier: 2 });
  });

  it("renames and reorders periods, and gives a scene a day or a period", async () => {
    const backstory = { quay: { storyDay: undefined, storyPeriod: "Childhood" }, loft: { storyDay: undefined, storyPeriod: "The war", timeOfDay: undefined } };
    await run(days(backstory));
    await edit({ type: "renamePeriod", from: "Childhood", to: "Youth" });
    await edit({ type: "movePeriod", name: "The war", earlier: true });
    let { data } = await open();
    expect(orderPeriods(data.scenes, data.periodOrder)).toEqual(["The war", "Youth"]);
    await run(days(backstory));
    expect((await shown("storyPeriod")).quay).toBe("Youth");

    await expect(edit({ type: "set", key: "scene:steps", values: { storyDay: "2", storyPeriod: "Youth" } })).rejects.toThrow("not both");
    await edit({ type: "set", key: "scene:steps", values: { storyPeriod: "Youth" } });
    ({ data } = await open());
    expect(data.scenes.find(({ id }) => id === "steps")).toMatchObject({ storyPeriod: "Youth" });
    expect((await shown()).steps).toBeUndefined();
    await edit({ type: "set", key: "scene:steps", values: { storyDay: "4", approximate: "yes" } });
    ({ data } = await open());
    expect(data.scenes.find(({ id }) => id === "steps")).toMatchObject({ storyDay: 4, approximate: true });
    expect((await shown("storyPeriod")).steps).toBeUndefined();
  });
});

describe("checking story days from a run", () => {
  async function report(chapters: ChapterOutput[]) {
    const id = await prepareRun(master, "initial", at());
    await answer(id, bookOutput(), chapters);
    return (await problems(id)).join("\n");
  }

  it("wants a day or a period, in story order", async () => {
    expect(await report(days({ quay: { storyPeriod: "Youth" } }))).toContain("not both");
    expect(await report(days({ steps: { storyDay: 0 } }))).toContain("Days must follow storyOrder");
    expect(await report(days({ loft: { storyOrder: 10, storyDay: 2 } }))).toContain("Days must follow storyOrder");
    expect(await report(days({ steps: { storyDay: undefined, storyPeriod: "Youth" } }))).toContain("periods before every day");
    expect(await report(days({ pier: { storyOrder: undefined } }))).toContain("needs a storyOrder");
    expect(await report(days({ quay: { storyDay: undefined, storyPeriod: "Youth" } }))).toBe("");
  });
});
