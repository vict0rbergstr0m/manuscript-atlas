import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { characterNames } from "../lib/character-names";
import { saveManuscriptEdit } from "../lib/manuscript-edits";
import { loadRun, prepareRun } from "../lib/runs";
import { editActionSchema, type EditAction } from "../lib/schema/edit-actions";
import { emptyAuthor, setupSchema, type Author } from "../lib/schema/layers";
import type { Manuscript } from "../lib/schema/manuscript";
import { merge } from "../lib/schema/merge";
import { fullName, splitName } from "../lib/schema/titles";
import {
  answer, apply, arrivalOutput, at, bookOutput, master, open, problems, read, runDirectory, tideOutput, useRunProject,
} from "./run-project";

const split = (name: string, ...terms: string[]) => {
  const result = splitName(name, new Set(terms.map((term) => term.toLowerCase())));
  return [result.title ?? "", result.name];
};

const person = (id: string, name: string, extra: object = {}) =>
  ({ id, name, role: "", startingSituation: "", goal: "", pressure: "", latestState: "", turningPoints: [], ...extra });
const book = (characters: ReturnType<typeof person>[], extra: Partial<Manuscript> = {}): Manuscript =>
  ({ title: "T", plotlines: [], plotConnections: [], acts: [], chapters: [], scenes: [], characters, ...extra });
const view = (analysis: Manuscript, author: Partial<Author> = {}) =>
  merge(setupSchema.parse({ schemaVersion: 2, title: "T", chapterFolder: "", chapters: [] }), analysis, { ...emptyAuthor(), ...author });

describe("splitting titles", () => {
  it("splits only when a real name remains", () => {
    expect(split("Sir Rolf")).toEqual(["Sir", "Rolf"]);
    expect(split("Reverend Guard Piet")).toEqual(["Reverend Guard", "Piet"]);
    expect(split("Grand Warden Osric Vell", "Warden")).toEqual(["Grand Warden", "Osric Vell"]);
    expect(split("Dr. Mira Holt")).toEqual(["Dr.", "Mira Holt"]);
    expect(split("Lady Ann van Reed")).toEqual(["Lady", "Ann van Reed"]);
    for (const whole of ["The Burned Man", "The head nurse", "The King", "The Giant", "Tobi's father", "A stranger", "Village elder",
      "Old Man Jenkins", "Old Tom", "Head Nurse", "Lady Queen", "Captain", "Mother Superior", "Mira Holt", "Warden Ilse"]) {
      expect(split(whole), whole).toEqual(["", whole]);
    }
  });

  it("splits what is stored, keeps IDs, and lets the author's title and name win", () => {
    const analysis = book([person("rolf", "Sir Rolf"), person("ora", "Equerry Ora Penn"), person("bram", "Captain Bram")],
      { glossary: [{ id: "g", term: "Equerry", definition: "d" }] });
    const plain = view(analysis).data.characters;
    expect(plain.map(({ id, title, name }) => [id, title, name]))
      .toEqual([["rolf", "Sir", "Rolf"], ["ora", "Equerry", "Ora Penn"], ["bram", "Captain", "Bram"]]);
    expect(analysis.characters[0].name).toBe("Sir Rolf");

    // A name edited before titles existed: the title stays apart and nothing looks like a disagreement.
    const renamed = view(analysis, { overrides: {
      "character:ora": { name: { value: "Ora", aiWas: "Equerry Ora Penn" } },
      "character:rolf": { title: { value: null, aiWas: "Sir" } },
      "character:bram": { name: { value: "Major Bram", aiWas: "Captain Bram" } },
    } });
    expect(renamed.data.characters.map(fullName)).toEqual(["Rolf", "Equerry Ora", "Major Bram"]);
    expect(renamed.data.characters[2]).toMatchObject({ title: "Major", name: "Bram" });
    expect(renamed.data.characters[0]).not.toHaveProperty("title");
    expect(Object.values(renamed.provenance.records).flatMap(({ fields }) => Object.values(fields)).some(({ conflict }) => conflict)).toBe(false);
  });

  it("keeps merged names leading to the one that remains", () => {
    const { data } = view(book([person("a", "Ada Vell"), person("b", "Dame Vell")]), { merged: { "character:b": "character:a" } });
    expect(data.characters[0].aliases).toEqual(["Dame Vell"]);
  });
});

describe("names in the text", () => {
  const names = (data: Manuscript) => characterNames(view(data).data);

  it("matches the name, first name, title forms and the full written form, never a title alone", () => {
    const found = names(book([person("ora", "Equerry Ora Penn")], { glossary: [{ id: "g", term: "Equerry", definition: "d" }] })).get("ora")!;
    expect(found.sort()).toEqual(["Equerry Ora", "Equerry Ora Penn", "Equerry Penn", "Ora", "Ora Penn"]);
    expect(names(book([person("rolf", "Sir Rolf")])).get("rolf")).toEqual(["Rolf", "Sir Rolf"]);
  });

  it("leaves out forms that two characters could mean", () => {
    const found = names(book([person("a", "Sir Ada Penn"), person("b", "Bo", { aliases: ["Sir Penn"] })]));
    expect(found.get("a")).not.toContain("Sir Penn");
    expect(found.get("a")).toContain("Sir Ada");
  });
});

describe("editing titles", () => {
  useRunProject();

  async function edit(action: EditAction) {
    const project = await open();
    return saveManuscriptEdit(master, project.revision!, { kind: "record", action: editActionSchema.parse(action) });
  }
  const shown = async (id: string) => {
    const character = (await open()).data.characters.find((entry) => entry.id === id)!;
    return [character.title ?? "", character.name];
  };

  it("clears and corrects them, for the AI's characters and the author's, without rewriting the analysis", async () => {
    const output = bookOutput();
    output.characters[0] = { ...output.characters[0], name: "Captain Ada Vell" };
    const id = await prepareRun(master, "initial", at());
    await answer(id, output, [arrivalOutput(), tideOutput()]);
    expect(await problems(id)).toEqual([]);
    await apply(id);
    const ada = output.characters[0].id;
    const stored = await read("manuscript.json");
    expect(await shown(ada)).toEqual(["Captain", "Ada Vell"]);

    await edit({ type: "set", key: `character:${ada}`, values: { title: "" } });
    expect(await shown(ada)).toEqual(["", "Ada Vell"]);
    await edit({ type: "set", key: `character:${ada}`, values: { name: "Major Ada" } });
    expect(await shown(ada)).toEqual(["", "Major Ada"]);
    await edit({ type: "revert", key: `character:${ada}`, field: "title" });
    expect(await shown(ada)).toEqual(["Major", "Ada"]);
    await edit({ type: "set", key: `character:${ada}`, values: { title: "" } });
    expect(await shown(ada)).toEqual(["", "Ada"]);
    expect(await read("manuscript.json")).toEqual(stored);

    const added = (await edit({ type: "add", kind: "character", values: { title: "", name: "Sir Cy" } }))!;
    expect(await shown(added)).toEqual(["Sir", "Cy"]);
    await edit({ type: "set", key: `character:${added}`, values: { title: "" } });
    expect(await shown(added)).toEqual(["", "Cy"]);
    await edit({ type: "set", key: `character:${added}`, values: { title: "Lord" } });
    expect(await shown(added)).toEqual(["Lord", "Cy"]);
  });

  it("asks the agent for titles apart, and refuses one written twice", async () => {
    const first = await prepareRun(master, "initial", at());
    const output = bookOutput();
    output.characters[0] = { ...output.characters[0], title: "Captain", name: "Captain Ada" };
    await answer(first, output, [arrivalOutput(), tideOutput()]);
    expect((await problems(first)).join()).toContain("Leave the title");
    output.characters[0] = { ...output.characters[0], name: "Ada" };
    await answer(first, output, [arrivalOutput(), tideOutput()]);
    expect(await problems(first)).toEqual([]);
    expect(JSON.stringify((await loadRun(master, first)).review!.sections)).toContain("Captain Ada");
    await apply(first);

    await edit({ type: "set", key: `character:${output.characters[1].id}`, values: { title: "Sir" } });
    const second = await prepareRun(master, "initial", at());
    const context = JSON.parse(await readFile(path.join(runDirectory(second), "context.json"), "utf8"));
    expect(context.previous.characters[0]).toMatchObject({ title: "Captain", name: "Ada" });
    expect(context.current.characters[1]).toMatchObject({ title: "Sir", name: "Bo" });
  });
});
