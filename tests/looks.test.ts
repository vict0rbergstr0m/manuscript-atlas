import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { automaticColors, characterLooks, contrast, ink, palette } from "../lib/character-colors";
import { imageExtension, saveManuscriptEdit, type ManuscriptChange } from "../lib/manuscript-edits";
import { prepareRun } from "../lib/runs";
import { authorSchema } from "../lib/schema/layers";
import { mapImageContentType } from "../lib/schema/map";
import {
  answer, apply, arrivalOutput, at, bookOutput, character, folder, master, open, read, runDirectory, tideOutput, useRunProject,
} from "./run-project";

const ids = (count: number) => Array.from({ length: count }, (_, at) => ({ id: `person-${at}` }));
const chapters = (count: number) => Array.from({ length: count }, (_, at) => ({ id: `c${at}` }));
const scenes = (count: number, cast: string[]) => Array.from({ length: count }, (_, at) => ({ chapterId: `c${at}`, characterIds: cast }));

describe("character colours", () => {
  it("keeps white initials readable on every palette colour, and picks dark ink for a light custom one", () => {
    for (const [, color] of palette) expect(contrast(color, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(ink("#ffe680")).not.toBe("#ffffff");
    expect(ink("#101010")).toBe("#ffffff");
  });

  it("gives recurring characters different colours that new chapters leave alone", () => {
    const characters = ids(30);
    const main = characters.slice(0, palette.length).map(({ id }) => id);
    const data = { characters, chapters: chapters(8), scenes: scenes(4, main) };
    const before = automaticColors(data);
    expect(new Set(main.map((id) => before.get(id))).size).toBe(palette.length);

    const later = { ...data, scenes: [...data.scenes, { chapterId: "c6", characterIds: [...main, "person-20"] }] };
    const after = automaticColors(later);
    for (const id of main) expect(after.get(id)).toBe(before.get(id));
    expect(automaticColors(structuredClone(data))).toEqual(before);
  });

  it("lets the author's colour win and keeps the automatic one to go back to", () => {
    const data = { characters: ids(2), chapters: [], scenes: [], looks: { "person-0": { color: "#123456", portrait: "face.png" } } };
    const looks = characterLooks(data, "project.json");
    expect(looks["person-0"].color).toBe("#123456");
    expect(looks["person-0"].auto).toBe(automaticColors(data).get("person-0"));
    expect(looks["person-0"].portrait).toContain("image=face.png");
    expect(looks["person-1"].portrait).toBeUndefined();
    expect(characterLooks(data)["person-0"].portrait).toBeUndefined();
  });
});

describe("portrait files", () => {
  it("accepts PNG, JPEG and WebP by their bytes and never SVG", () => {
    const png = Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d", "hex"), Buffer.from("IHDR"), Buffer.alloc(17)]);
    expect(imageExtension(png)).toBe("png");
    expect(imageExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(imageExtension(Buffer.from("RIFF0000WEBPVP8 "))).toBe("webp");
    expect(imageExtension(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeUndefined();
    expect(mapImageContentType("face.svg")).toBeUndefined();
    expect(mapImageContentType("../face.png")).toBeUndefined();
  });

  it("drops a hand-written colour or file name that is not safe", () => {
    const author = authorSchema.parse({ schemaVersion: 2, looks: { someone: { color: "url(x)", portrait: "../secret.png" } } });
    expect(author.looks.someone).toEqual({ color: undefined, portrait: undefined });
  });
});

describe("the author's colour and portrait", () => {
  useRunProject();
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d", "hex"), Buffer.from("IHDR"), Buffer.alloc(17)]);
  const save = async (change: ManuscriptChange) => saveManuscriptEdit(master, (await open()).revision!, change);
  const run = async () => {
    const id = await prepareRun(master, "initial", at());
    await answer(id, bookOutput({ characters: [character("ada", "Ada"), character("bo", "Bo")] }), [arrivalOutput(), tideOutput()]);
    await apply(id);
    return id;
  };

  it("stays in the author file, out of the agent's context, through updates, merges and removal", async () => {
    await run();
    await save({ kind: "look", id: "bo", color: "#123456" });
    await save({ kind: "portrait", id: "bo", bytes: png, extension: "png" });
    const file = (await read("manuscript.author.json")).looks.bo.portrait as string;
    expect(file).toMatch(/^manuscript-portrait-.*\.png$/);
    await expect(save({ kind: "look", id: "nobody", color: "#123456" })).rejects.toThrow("no longer");

    const id = await run();
    const context = await readFile(path.join(runDirectory(id), "context.json"), "utf8");
    for (const mine of [`"looks"`, "#123456", file]) expect(context).not.toContain(mine);
    expect((await open()).data.looks).toEqual({ bo: { color: "#123456", portrait: file } });

    await save({ kind: "record", action: { type: "merge", key: "character:bo", into: "character:ada" } });
    expect((await open()).data.looks?.ada).toEqual({ color: "#123456", portrait: file });

    await save({ kind: "record", action: { type: "unmerge", key: "character:bo" } });
    await save({ kind: "look", id: "bo", color: null, portrait: null });
    expect((await read("manuscript.author.json")).looks).toEqual({});
    // The picture itself is left where it is.
    await expect(stat(path.join(folder, file))).resolves.toBeTruthy();
  });
});
