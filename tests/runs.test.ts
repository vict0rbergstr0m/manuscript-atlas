import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { loadProjectSettings, saveProjectSettings } from "../lib/project-setup";
import { applyRun, cancelRun, chapterLines, comparableChapters, listBackups, listRuns, loadRun, preparePlacesRun, prepareRun, reopenRun, restoreBackup, updateStatus } from "../lib/runs";
import {
  answer, answerPlaces, apply, arrival, arrivalOutput, at, bookOutput, character, firstRun, folder, master, open, problems, read, request,
  runDirectory, scene, temporary, tide, tideOutput, useRunProject,
} from "./run-project";

useRunProject();

describe("the out/ placeholder", () => {
  it("is not counted against the agent's output", async () => {
    const id = await prepareRun(master, "initial", at());
    await answer(id, bookOutput(), [arrivalOutput(), tideOutput()]);
    await writeFile(path.join(runDirectory(id), "out", "README.md"), "The agent writes its results here.\n");
    expect(await problems(id)).toEqual([]);
  });
});

describe("preparing a run", () => {
  it("copies the chapters under dated names, with a prompt, guides, and the current state", async () => {
    const id = await prepareRun(master, "initial", new Date(2026, 2, 7, 14, 5));
    expect(id).toBe("2026-03-07_1405-initial");
    expect(await readdir(path.join(runDirectory(id), "chapters"))).toEqual(
      ["01 Arrival (2026-03-07_1405).txt", "02 Tide (2026-03-07_1405).txt"]);
    expect(await readFile(path.join(runDirectory(id), "chapters", "01 Arrival (2026-03-07_1405).txt"), "utf8")).toBe(arrival);
    expect((await readdir(runDirectory(id))).sort()).toEqual(
      ["analysis.md", "chapters", "common.md", "context.json", "out", "prompt.md", "request.json", "text"]);
    // The raw copy keeps the comments; the agent's copy has none.
    const copy = await readFile(path.join(runDirectory(id), "text", "01 Arrival (2026-03-07_1405).txt"), "utf8");
    expect(copy).toBe("Ada reached the *old* quay. \n\n\tThe ledger was gone.");
    expect((await request(id)).chapters[0].snapshots[0]).toMatchObject({
      path: `runs/${id}/chapters/01 Arrival (2026-03-07_1405).txt`, read: `runs/${id}/text/01 Arrival (2026-03-07_1405).txt`,
    });
    const prompt = await readFile(path.join(runDirectory(id), "prompt.md"), "utf8");
    expect(prompt).toContain(`run --silent atlas -- validate ${JSON.stringify(runDirectory(id))}`);
    expect((await request(id)).chapters.map(({ required }) => required)).toEqual([true, true]);
    expect(await prepareRun(master, "initial", new Date(2026, 2, 7, 14, 5))).toBe("2026-03-07_1405-initial-2");
  });

  it("refuses an update with no analysis or nothing changed", async () => {
    await expect(prepareRun(master, "update", at())).rejects.toThrow("no analysis");
    await firstRun();
    await expect(prepareRun(master, "update", at())).rejects.toThrow("Nothing changed");
  });

  it("covers only the changed chapter, reusing the other's copy and giving the diff", async () => {
    const first = await firstRun();
    await writeFile(path.join(temporary, "Chapters", "02 Tide.md"), tide.replace("rose", "fell"));
    expect((await updateStatus(master)).changed.map(({ id }) => id)).toEqual(["tide"]);
    const id = await prepareRun(master, "update", at());
    const { chapters } = await request(id);
    expect(chapters.map(({ required }) => required)).toEqual([false, true]);
    expect(chapters[0].snapshots[0].path).toContain(first);
    expect(chapters[0].snapshots[0].read).toContain(first);
    expect(chapters[1].snapshots[0].path).toContain(id);
    expect(await readdir(path.join(runDirectory(id), "chapters"))).toHaveLength(1);
    expect(await readFile(path.join(folder, chapters[1].diff!), "utf8")).toContain("The tide [-rose.-] {+fell.+}");
    expect(await chapterLines(master, "tide", first)).toContain("The tide rose.");
    expect(await chapterLines(master, "tide", "current")).toContain("The tide fell.");
  });

  it("offers version comparison for copied chapters before any run is applied", async () => {
    await prepareRun(master, "initial", at());
    const { chapters } = await updateStatus(master);
    expect(comparableChapters(chapters, await listRuns(master)).map(({ id }) => id)).toEqual(["arrival", "tide"]);
  });

  it("is asked for when only the categories change", async () => {
    await firstRun();
    const { title, rows, categories, guidance, watchWords, revision } = await loadProjectSettings(master);
    categories[1].description = "Kin.";
    await saveProjectSettings(master, revision, { title, chapters: rows, categories, guidance, watchWords });
    expect((await updateStatus(master)).categoriesChanged).toBe(true);
    const id = await prepareRun(master, "update", at());
    expect((await request(id)).chapters.every(({ required }) => !required)).toBe(true);
    await answer(id, bookOutput(), []);
    expect(await problems(id)).toEqual([]);
    await apply(id);
    expect((await updateStatus(master)).categoriesChanged).toBe(false);
    expect((await open()).data.scenes).toHaveLength(2);
  });
});

describe("the validator", () => {
  it("reports every problem with its file and path", async () => {
    const id = await prepareRun(master, "initial", at());
    expect(await problems(id)).toEqual(expect.arrayContaining([
      "out/book.json: The file is missing.",
      "out/chapters/arrival.json: This chapter is required and has no output file.",
    ]));

    const chapter = arrivalOutput();
    chapter.scenes[0] = { ...chapter.scenes[0], povId: "nobody", startQuote: "Ada reached the new quay.", excerpt: "fix later" };
    await answer(id, bookOutput({
      plotlines: [{ id: "debt", title: "The debt", category: "Main story",
        beats: [{ sceneId: "quay", kind: "development", summary: "s" }, { sceneId: "nowhere", kind: "turn", summary: "s" }] }],
      acts: [{ id: "one", title: "One", startChapterId: "arrival", endChapterId: "gone" }],
      glossary: [{ id: "a-mine", term: "x", definition: "y" }],
      retired: [{ id: "never", reason: "r" }],
    }), [chapter, tideOutput()]);
    const found = (await problems(id)).join("\n");
    for (const expected of [
      'out/chapters/arrival.json scenes.0.povId: Unknown character "nobody".',
      "out/chapters/arrival.json scenes.0.startQuote:",
      "out/chapters/arrival.json scenes.0.excerpt:",
      'out/book.json plotlines.0.category: "Main story" is not a category ID',
      'out/book.json plotlines.0.beats.1.sceneId: Unknown scene "nowhere".',
      'out/book.json acts.0.endChapterId: Unknown chapter "gone".',
      "out/book.json glossary.0.id:",
      'out/book.json retired.0.id: "never" was not an existing record.',
    ]) expect(found).toContain(expected);
  });

  it("reports shape problems in every file at once", async () => {
    const id = await prepareRun(master, "initial", at());
    await answer(id, { ...bookOutput(), genre: undefined, extra: 1 }, [{ ...arrivalOutput(), summary: "" }, { id: "tide" }]);
    const found = (await problems(id)).join("\n");
    expect(found).toContain("out/book.json genre:");
    expect(found).toContain("extra");
    expect(found).toContain("out/chapters/arrival.json summary:");
    expect(found).toContain("out/chapters/tide.json scenes:");
  });

  it("refuses dropped IDs and changed inputs", async () => {
    await firstRun();
    await writeFile(path.join(temporary, "Chapters", "01 Arrival.md"), `${arrival}\n\nShe left.`);
    const id = await prepareRun(master, "update", at());
    await answer(id, bookOutput({ characters: [character("ada", "Ada")], glossary: [] }),
      [{ ...arrivalOutput(), scenes: [scene("harbor", "Ada reached")] }]);
    let found = (await problems(id)).join("\n");
    expect(found).toContain('out/book.json characters: The existing ID "bo" is missing.');
    expect(found).toContain('out/book.json glossary: The existing ID "ledger" is missing.');
    expect(found).toContain('out/chapters/arrival.json scenes: The existing scene "quay" is missing.');

    const { chapters } = await request(id);
    await writeFile(path.join(folder, chapters[0].snapshots[0].path), "tampered");
    await writeFile(path.join(folder, chapters[0].snapshots[0].read!), "tampered too");
    await writeFile(path.join(runDirectory(id), "context.json"), "{}");
    await writeFile(path.join(folder, "manuscript.setup.json"), `${await readFile(path.join(folder, "manuscript.setup.json"), "utf8")}\n`);
    await writeFile(master, `${await readFile(master, "utf8")}\n`);
    found = (await problems(id)).join("\n");
    expect(found).toContain("This chapter snapshot is missing or was changed");
    expect(found).toContain("context.json: This run input was changed");
    expect(found).toContain("manuscript.setup.json: This file changed");
    expect(found).toContain("manuscript.json: The master changed");
    await expect(apply(id, { ownEdits: true })).rejects.toThrow("problems");
  });
});

describe("applying a run", () => {
  it("records the text captured at prepare time and backs up the master", async () => {
    const id = await prepareRun(master, "initial", at());
    await answer(id, bookOutput(), [arrivalOutput(), tideOutput()]);
    await writeFile(path.join(temporary, "Chapters", "02 Tide.md"), "Written while the agent worked.");
    const before = await readFile(master, "utf8");
    const { backup } = await apply(id);
    expect(await readFile(path.join(folder, "history", backup, "manuscript.json"), "utf8")).toBe(before);
    expect((await read("manuscript.json")).analysis).toMatchObject({ runId: id, chapters: { tide: { runId: id } } });
    expect((await updateStatus(master)).chapters.map(({ state }) => state)).toEqual(["current", "changed"]);
    expect((await open()).data.book).toEqual({ genre: "Mystery", tense: "Past", pov: "Third" });
    expect((await listRuns(master))[0].appliedAt).toBeDefined();
    await expect(apply(id)).rejects.toThrow("already applied");
  });

  it("keeps the author's edits through a conflicting update and asks which to use", async () => {
    await firstRun();
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "plot", id: "debt", category: "Family", characterIds: ["ada", "bo"] });
    const author = await read("manuscript.author.json");
    await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...author,
      overrides: { ...author.overrides, "book:book": { genre: { value: "Thriller", aiWas: "Mystery" } } } }));
    await writeFile(path.join(temporary, "Chapters", "02 Tide.md"), `${tide}\n\nHe ran.`);

    const id = await prepareRun(master, "update", at());
    const plot = bookOutput().plotlines[0];
    await answer(id, bookOutput({ genre: "Crime", plotlines: [{ ...plot, characterIds: ["bo"] }] }), [tideOutput()]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    expect(review!.conflicts.map(({ key, field }) => `${key} ${field}`).sort())
      .toEqual(["book:book genre", "plot:debt characterIds"]);
    await apply(id, { useAi: new Set(["book:book|genre"]) });

    const project = await open();
    expect(project.data.plotlines[0]).toMatchObject({ category: "Family", characterIds: ["ada", "bo"] });
    expect(project.data.book!.genre).toBe("Crime");
    expect(project.data.scenes.map(({ id: sceneId }) => sceneId)).toEqual(["quay", "steps"]);
    expect((await read("manuscript.json")).plotlines[0].characterIds).toEqual(["bo"]);
    expect((await read("manuscript.author.json")).overrides["plot:debt"].characterIds.aiWas).toEqual(["bo"]);
  });

  it("needs confirmation when the author's files changed during the run", async () => {
    await firstRun();
    await writeFile(path.join(temporary, "Chapters", "02 Tide.md"), `${tide}\n\nHe ran.`);
    const id = await prepareRun(master, "update", at());
    await answer(id, bookOutput(), [tideOutput()]);
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "plot", id: "debt", category: "Family", characterIds: ["ada"] });
    await expect(apply(id)).rejects.toThrow("Confirm");
    await apply(id, { ownEdits: true });
    expect((await open()).data.plotlines[0].category).toBe("Family");
  });

  it("follows a retired character into carried scenes, and can be undone", async () => {
    await firstRun();
    await writeFile(path.join(temporary, "Chapters", "01 Arrival.md"), `${arrival}\n\nShe left.`);
    const id = await prepareRun(master, "update", at());
    await answer(id, bookOutput({ characters: [character("ada", "Ada")], retired: [{ id: "bo", reason: "Same person.", replacedBy: "ada" }] }),
      [arrivalOutput()]);
    await apply(id);
    expect((await read("manuscript.json")).scenes[1].characterIds).toEqual(["ada"]);

    const backups = await listBackups(master);
    expect(backups).toHaveLength(2);
    await restoreBackup(master, backups[0].name, (await updateStatus(master)).revision, at());
    expect((await read("manuscript.json")).characters).toHaveLength(2);
    expect((await updateStatus(master)).changed.map(({ id: chapter }) => chapter)).toEqual(["arrival"]);
    expect(await listBackups(master)).toHaveLength(3);
  });
});

describe("place types and parents", () => {
  const places = [{ id: "vell", name: "Vell" }, { id: "slum", name: "Northern slum" }, { id: "inn", name: "The Gull" }, { id: "a-yard", name: "Yard" }];

  /** An analysed project whose master has locations, with chapter 2 changed so an update can run. */
  async function withPlaces(extra: object = {}) {
    await firstRun();
    const raw = await read("manuscript.json");
    await writeFile(path.join(folder, "manuscript.json"), JSON.stringify({ ...raw, map: { locations: places.filter(({ id }) => id !== "a-yard") } }));
    if (Object.keys(extra).length) {
      const author = await read("manuscript.author.json");
      await writeFile(path.join(folder, "manuscript.author.json"), JSON.stringify({ ...author, ...extra }));
    }
    await writeFile(path.join(temporary, "Chapters", "02 Tide.md"), `${tide}\n\nHe ran.`);
    return prepareRun(master, "update", at());
  }
  const propose = (id: string, locations: object[]) => answer(id, bookOutput({ locations } as never), [tideOutput()]);

  it("reviews and applies population estimates, then protects and reverts a manual map override", async () => {
    const id = await withPlaces();
    await propose(id, [{ id: "vell", type: "town", population: 8000 }]);
    expect(await problems(id)).toEqual([]);
    const review = (await loadRun(master, id)).review!;
    expect(review.sections.flatMap(({ changed }) => changed).find(({ id }) => id === "vell")?.fields)
      .toContainEqual({ field: "population", before: undefined, after: 8000 });
    await apply(id);
    const estimate = await open();
    expect(estimate.data.map!.locations.find(({ id }) => id === "vell")!.population).toBe(8000);
    await saveManuscriptEdit(master, estimate.revision!, { kind: "settlement", id: "map-vell", settings: { population: 12000, density: 6000 } });
    const manual = await open();
    expect(manual.data.map!.locations.find(({ id }) => id === "vell")).toMatchObject({ population: 12000, density: 6000 });
    expect(manual.layers?.provenance.records["location:vell"].fields.population.conflict).toBe(false);
    const next = await preparePlacesRun(master, at());
    expect((await read(`runs/${next}/context.json`)).locations.find(({ id }: { id: string }) => id === "vell"))
      .toMatchObject({ population: 12000, authorSet: expect.arrayContaining(["population"]) });
    await answerPlaces(next, { locations: [{ id: "vell", population: 9000 }] });
    expect(await problems(next)).toEqual([]);
    expect((await loadRun(master, next)).review!.kept).toContainEqual({
      id: "vell", label: "Vell", fields: [{ field: "population", mine: 12000, proposed: 9000 }],
    });
    await apply(next);
    expect((await open()).data.map!.locations.find(({ id }) => id === "vell")!.population).toBe(12000);
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "settlement", id: "map-vell", settings: { population: null, density: null } });
    expect((await open()).data.map!.locations.find(({ id }) => id === "vell")!.population).toBe(8000);
    // Editing on the location page changes exactly the same population.
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "record", action: { type: "set", key: "place:map-vell", values: { population: 15000 } } });
    expect((await open()).data.map!.locations.find(({ id }) => id === "vell")!.population).toBe(15000);
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "record", action: { type: "set", key: "place:map-vell", values: { population: null } } });
    await saveManuscriptEdit(master, (await open()).revision!, { kind: "settlement", id: "map-vell", settings: { density: 8000 } });
    const cleared = await open();
    expect(cleared.data.map!.locations.find(({ id }) => id === "vell")!.population).toBeUndefined();
    expect(cleared.data.map!.locations.find(({ id }) => id === "vell")!.density).toBe(8000);
    expect(cleared.layers?.provenance.records["location:vell"].fields.population).toMatchObject({ aiValue: 8000, conflict: false });
  });

  it("rejects population estimates for non-settlements and invalid populations", async () => {
    const id = await withPlaces();
    await propose(id, [{ id: "inn", type: "inn", population: 500 }]);
    expect((await problems(id)).join("\n")).toContain("Estimate population only");
    await propose(id, [{ id: "vell", type: "town", population: -1 }]);
    expect((await problems(id)).join("\n")).toContain("population");
  });

  it("rejects unknown places, types and parents, and loops", async () => {
    const id = await withPlaces();
    await propose(id, [
      { id: "nowhere", type: "inn" }, { id: "inn", type: "city" }, { id: "slum", parentId: "nowhere" },
      { id: "vell", parentId: "slum" }, { id: "slum", parentId: "vell" }, { id: "inn", parentId: "inn" }, { id: "vell" },
    ]);
    const found = (await problems(id)).join("\n");
    expect(found).toContain('locations.0.id: "nowhere" is not a location');
    expect(found).toContain('locations.2.parentId: "nowhere" is not a location');
    expect(found).toContain('locations.3.parentId: "vell" inside "slum" makes a loop');
    expect(found).toContain('locations.4.parentId: "slum" inside "vell" makes a loop');
    expect(found).toContain('locations.5.parentId: "inn" cannot be inside itself');
    expect(found).toContain('locations.6: Give a type, a parentId, conditions or an estimated population for "vell"');
    expect(found).toContain('The location "slum" is listed twice');
  });

  it("rejects a type that is not on the list", async () => {
    const id = await withPlaces();
    await propose(id, [{ id: "inn", type: "tavern" }]);
    expect((await problems(id)).join("\n")).toContain('locations.0.type: Unknown place type "tavern". Use one of: realm, region,');
  });

  it("applies good proposals and shows them in plain fields", async () => {
    const id = await withPlaces();
    await propose(id, [{ id: "vell", type: "city" }, { id: "slum", type: "district", parentId: "vell" }, { id: "inn", type: "inn", parentId: "slum" }]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    const section = review!.sections.find(({ title }) => title === "Place types, parents, conditions and population")!;
    expect(section.changed.map(({ label, fields }) => [label, fields.map(({ field, before, after }) => `${field}: ${before} -> ${after}`)])).toEqual([
      ["Vell", ["type: undefined -> city"]],
      ["Northern slum", expect.arrayContaining(["type: undefined -> district", "parentId: undefined -> vell"])],
      ["The Gull", expect.arrayContaining(["type: undefined -> inn", "parentId: undefined -> slum"])],
    ]);
    expect(review!.kept).toEqual([]);
    await apply(id);
    expect((await open()).data.map!.locations.find((location) => location.id === "inn")).toMatchObject({ type: "inn", parentId: "slum" });
  });

  it("never overrides what the author set: author type and parent beat the analysis", async () => {
    const id = await withPlaces({ overrides: {
      "location:inn": { type: { value: "building", aiWas: null } },
      "location:slum": { parentId: { value: null, aiWas: null } },
    } });
    expect((await read(`runs/${id}/context.json`)).locations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "inn", authorSet: ["type"] }), expect.objectContaining({ id: "slum", authorSet: ["parentId"] }),
    ]));
    await propose(id, [{ id: "inn", type: "inn", parentId: "slum" }, { id: "slum", type: "district", parentId: "vell" }]);
    const { review, problems: found } = await loadRun(master, id);
    expect(found).toEqual([]);
    expect(review!.kept.map(({ label, fields }) => [label, fields.map(({ field, mine, proposed }) => [field, mine, proposed])])).toEqual([
      ["The Gull", [["type", "building", "inn"]]],
      ["Northern slum", [["parentId", undefined, "vell"]]],
    ]);
    await apply(id);
    const { data } = await open();
    expect(data.map!.locations.find((location) => location.id === "inn")).toMatchObject({ type: "building", parentId: "slum" });
    expect(data.map!.locations.find((location) => location.id === "slum")).toMatchObject({ type: "district" });
    expect(data.map!.locations.find((location) => location.id === "slum")!.parentId).toBeUndefined();
    expect(review!.conflicts).toEqual([]);
  });
});

describe("cancelling a run", () => {
  it("sets an unapplied run aside without touching its files, and reopening restores it", async () => {
    const id = await prepareRun(master, "initial", at());
    await answer(id, bookOutput(), [arrivalOutput(), tideOutput()]);
    const files = async () => (await readdir(runDirectory(id), { recursive: true })).sort();
    const before = await files();
    const revision = (await loadRun(master, id)).revision;
    await cancelRun(master, id, new Date(2026, 5, 1));
    const run = (await listRuns(master))[0];
    expect(run.cancelledAt).toBeDefined();
    expect(run.appliedAt).toBeUndefined();
    expect((await files()).filter((name) => name !== "cancelled.json")).toEqual(before);
    expect((await loadRun(master, id)).review).toBeUndefined();
    await expect(cancelRun(master, id)).rejects.toThrow("already cancelled");
    await expect(applyRun(master, id, { revision })).rejects.toThrow("cancelled. Reopen it");
    await reopenRun(master, id);
    expect((await listRuns(master))[0].cancelledAt).toBeUndefined();
    expect(await files()).toEqual(before);
    expect((await loadRun(master, id)).review).toBeDefined();
    await expect(reopenRun(master, id)).rejects.toThrow("not cancelled");
    await apply(id);
  });

  it("refuses to cancel an applied run", async () => {
    const id = await prepareRun(master, "initial", at());
    await answer(id, bookOutput(), [arrivalOutput(), tideOutput()]);
    await apply(id);
    await expect(cancelRun(master, id)).rejects.toThrow("already applied");
  });
});
