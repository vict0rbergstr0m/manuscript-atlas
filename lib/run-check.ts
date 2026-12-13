/** Checks an agent's output against its run folder. Pure file reading, shared by the CLI and the app. */
import { createHash } from "node:crypto";
import path from "node:path";
import type { z } from "zod";
import { containsQuote, squeeze, visibleText } from "./quote-match";
import { splitCharacter, titleTerms } from "./schema/titles";
import {
  findingsOutputSchema, findingTypes, isProseKind, proseContextSchema, wasDismissed,
  type FindingOutput, type ProseContext, type ProseKind,
} from "./schema/findings";
import { localFiles, type PathStorage } from "./storage/paths";
import { leadsTo } from "./schema/place-types";
import { isSizedSettlement } from "./schema/settlement";
import { checkActs, scenesInChapter } from "./schema/manuscript";
import { checkPlotlines, plotlineSchema } from "./schema/plotlines";
import {
  bookOutputSchema, chapterOutputSchema, contextSchema, placesOutputSchema, requestSchema,
  type BookOutput, type ChapterOutput, type PlaceProposal, type PlacesOutput, type RunContext, type RunRequest,
} from "./schema/run";

export type Problem = {
  file: string;
  /** JSON path inside the file. */
  path?: string;
  message: string;
  /** A file the author may have changed themselves while the agent worked. */
  own?: boolean;
};
export type RunCheck = {
  problems: Problem[];
  request?: RunRequest;
  context?: RunContext;
  /** Set when every output file could be read and has the right shape. */
  output?: { book: BookOutput; chapters: Map<string, ChapterOutput> };
  /** Places runs: set when places.json has the right shape. */
  places?: PlacesOutput;
  /** Prose runs: set when findings.json has the right shape. */
  prose?: { context: ProseContext; findings: FindingOutput[]; texts: Map<string, string> };
};

export const sha256 = (contents: string) => createHash("sha256").update(contents).digest("hex");

const optional = (files: PathStorage, file: string) => files.readText(file);

async function readJson<T>(files: PathStorage, root: string, file: string, schema: z.ZodType<T>, problems: Problem[]): Promise<T | undefined> {
  const source = await optional(files, path.join(root, file));
  if (source === null) {
    problems.push({ file, message: "The file is missing." });
    return;
  }
  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch (error) {
    problems.push({ file, message: `Invalid JSON. ${(error as Error).message}` });
    return;
  }
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  problems.push(...result.error.issues.map((issue) => ({ file, path: issue.path.join("."), message: issue.message })));
}

async function checkProtected(files: PathStorage, runDirectory: string, request: RunRequest, problems: Problem[]) {
  const project = path.resolve(runDirectory, "../..");
  for (const [name, expected] of Object.entries(request.protected)) {
    const contents = await optional(files, path.join(project, name));
    if ((contents === null ? null : sha256(contents)) === expected) continue;
    // Prose runs do not write the master, so an analysis applied meanwhile does not spoil them.
    const master = name === request.master && !isProseKind(request.kind);
    problems.push({ file: name, own: !master, message: master
      ? "The master changed since this run was prepared. The agent must not write it; if another run was applied, prepare a new run."
      : "This file changed since the run was prepared (applying another run does that). The agent must not write it." });
  }
  const context = await optional(files, path.join(runDirectory, "context.json"));
  if (context === null || sha256(context) !== request.contextHash) {
    problems.push({ file: "context.json", message: "This run input was changed. Write only under out/." });
  }
}

/** Reader-visible text of each chapter, from the copies the agent was given to read. */
async function snapshotTexts(files: PathStorage, runDirectory: string, request: RunRequest, problems: Problem[]) {
  const project = path.resolve(runDirectory, "../..");
  const texts = new Map<string, string>();
  for (const chapter of request.chapters) {
    const parts = [];
    for (const snapshot of chapter.snapshots) {
      const intact = async (file: string, expected?: string) => {
        const contents = await optional(files, path.join(project, file));
        if (contents !== null && sha256(contents) === expected) return contents;
        problems.push({ file, message: "This chapter snapshot is missing or was changed. Snapshots are read only." });
      };
      const raw = await intact(snapshot.path, snapshot.sha256);
      // Runs prepared by an earlier version have only the raw copy.
      const contents = snapshot.read ? await intact(snapshot.read, snapshot.readSha256) : raw;
      if (contents !== undefined) parts.push(visibleText(contents));
    }
    texts.set(chapter.id, parts.join(" "));
  }
  return texts;
}

async function readChapters(files: PathStorage, runDirectory: string, request: RunRequest, problems: Problem[]) {
  const chapters = new Map<string, ChapterOutput>();
  const names = (await files.list(path.join(runDirectory, "out", "chapters"))).map(({ name }) => name);
  const known = new Set(request.chapters.map(({ id }) => id));
  const present = new Set<string>();
  let complete = true;
  for (const name of names.sort()) {
    const file = `out/chapters/${name}`;
    const id = name.replace(/\.json$/, "");
    if (!name.endsWith(".json") || !known.has(id)) {
      problems.push({ file, message: "No chapter in request.json has this ID. Name the file <chapter id>.json or remove it." });
      continue;
    }
    present.add(id);
    const output = await readJson(files, runDirectory, file, chapterOutputSchema, problems);
    if (!output) complete = false;
    else if (output.id !== id) problems.push({ file, path: "id", message: `Expected "${id}", the file's name.` });
    else chapters.set(id, output);
  }
  for (const { id, required } of request.chapters) {
    if (required && !present.has(id)) {
      problems.push({ file: `out/chapters/${id}.json`, message: "This chapter is required and has no output file." });
      complete = false;
    }
  }
  return { chapters, complete };
}

async function checkReport(files: PathStorage, runDirectory: string, problems: Problem[]) {
  if ((await optional(files, path.join(runDirectory, "out", "report.md")))?.trim()) return;
  problems.push({ file: "out/report.md", message: "Write a short report of what you did and what is uncertain." });
}

async function checkProseRun(files: PathStorage, runDirectory: string, request: RunRequest, kind: ProseKind, problems: Problem[]): Promise<RunCheck> {
  const context = await readJson(files, runDirectory, "context.json", proseContextSchema, problems);
  await checkProtected(files, runDirectory, request, problems);
  const texts = await snapshotTexts(files, runDirectory, request, problems);
  const output = await readJson(files, runDirectory, "out/findings.json", findingsOutputSchema, problems);
  await checkReport(files, runDirectory, problems);
  if (!context || !output) return { problems, request };
  checkFindings(kind, context, output.findings, texts, problems);
  return { problems, request, prose: { context, findings: output.findings, texts } };
}

function checkFindings(kind: ProseKind, context: ProseContext, findings: FindingOutput[], texts: Map<string, string>,
  problems: Problem[]) {
  const { scope } = context;
  const chapters = new Set(scope.chapterIds);
  const characters = new Set(context.characters.map(({ id }) => id));
  const flags = new Map(context.flags.map((flag) => [flag.key, flag]));
  const ids = new Set<string>();
  const points = new Set<string>();
  const judged = new Set<string>();
  const notThere = "These words are not in the chapter's copy. Copy them exactly from the file named under \"read\".";

  findings.forEach((finding, index) => {
    const report = (field: string, message: string) =>
      problems.push({ file: "out/findings.json", path: ["findings", index, field].filter((part) => part !== "").join("."), message });
    if (ids.has(finding.id)) report("id", `The ID "${finding.id}" is used twice.`);
    ids.add(finding.id);
    if (!chapters.has(finding.chapterId)) {
      report("chapterId", `"${finding.chapterId}" is not a chapter under review. Use one of: ${[...chapters].join(", ")}.`);
    } else if (!containsQuote(texts.get(finding.chapterId) ?? "", finding.quote)) {
      report("quote", notThere);
    } else if (scope.passage !== undefined && !containsQuote(scope.passage, finding.quote)) {
      report("quote", "This is outside the passage the author asked about (context.json scope.passage).");
    }
    if (finding.otherQuote && ![...texts.values()].some((text) => containsQuote(text, finding.otherQuote!))) {
      report("otherQuote", notThere);
    }
    if (kind === "continuity") {
      if (!finding.otherQuote) report("otherQuote", "A contradiction needs both passages: quote the one this disagrees with.");
      else if (squeeze(finding.otherQuote) === squeeze(finding.quote)) report("otherQuote", "Quote the other passage, not the same words.");
      if (finding.rewrite) report("rewrite", "Leave rewrites out of a continuity run.");
    }
    if (kind === "plot-logic") {
      if (!finding.needs) report("needs", "Say what the book would need to answer the question.");
      if (finding.otherQuote && squeeze(finding.otherQuote) === squeeze(finding.quote)) {
        report("otherQuote", "Quote another passage, or leave this out.");
      }
      if (finding.rewrite) report("rewrite", "Leave rewrites out of a plot logic run.");
    } else if (finding.needs) report("needs", "Only plot logic runs have this field. Leave it out.");
    if (finding.characterId && !characters.has(finding.characterId)) report("characterId", `Unknown character "${finding.characterId}".`);
    if (finding.rewrite && squeeze(finding.rewrite) === squeeze(finding.quote)) {
      report("rewrite", "The rewrite is the same as the quote. Leave it out.");
    }

    if (kind === "triage") {
      const flag = finding.flagKey === undefined ? undefined : flags.get(finding.flagKey);
      if (!flag) {
        report("flagKey", "Copy the key of one of the flags in context.json.");
        return;
      }
      if (judged.has(flag.key)) report("flagKey", "This flag already has a verdict. Give each key one.");
      judged.add(flag.key);
      if (finding.type !== flag.type) report("type", `This flag's type is "${flag.type}".`);
      if (finding.chapterId !== flag.chapterId) report("chapterId", `This flag is in "${flag.chapterId}".`);
      else if (!containsQuote(squeeze(flag.sentence), finding.quote)) report("quote", "Quote words from this flag's sentence.");
      return;
    }

    if (finding.flagKey) report("flagKey", "Only verdict runs have flag keys. Leave it out.");
    const types: readonly string[] = findingTypes[kind];
    if (!types.includes(finding.type)) report("type", `Use one of: ${types.join(", ")}.`);
    if (finding.verdict === "intentional") report("verdict", "Raise only what is a problem or may be one: use problem or unsure.");
    if (kind === "voice" && finding.type === "speech" && !finding.characterId) {
      report("characterId", "Say whose speech this is. If the character is not in context.json, mention it in the report instead.");
    }
    const point = JSON.stringify([finding.type, finding.chapterId, squeeze(finding.quote), finding.characterId,
      kind === "continuity" ? squeeze(finding.otherQuote ?? "") : ""]);
    if (points.has(point)) report("quote", "The same point about the same words is made twice. Keep one.");
    points.add(point);
    if (wasDismissed(context.dismissed, kind, finding)) report("", "The author dismissed this finding. Leave it out.");
  });

  for (const key of flags.keys()) {
    if (!judged.has(key)) problems.push({ file: "out/findings.json", path: "findings", message: `The flag "${key}" has no verdict.` });
  }
}

export async function checkRun(runDirectory: string, files: PathStorage = localFiles): Promise<RunCheck> {
  const problems: Problem[] = [];
  const request = await readJson(files, runDirectory, "request.json", requestSchema, problems);
  if (!request) return { problems };
  if (isProseKind(request.kind)) return checkProseRun(files, runDirectory, request, request.kind, problems);
  if (request.kind === "places") return checkPlacesRun(files, runDirectory, request, problems);
  const context = await readJson(files, runDirectory, "context.json", contextSchema, problems);
  await checkProtected(files, runDirectory, request, problems);
  const texts = await snapshotTexts(files, runDirectory, request, problems);
  const book = await readJson(files, runDirectory, "out/book.json", bookOutputSchema, problems);
  const { chapters, complete } = await readChapters(files, runDirectory, request, problems);
  await checkReport(files, runDirectory, problems);
  if (!context || !book || !complete) return { problems, request, context };

  checkRecords(request, context, book, chapters, texts, problems);
  return { problems, request, context, output: { book, chapters } };
}

/**
 * A scene has a day or a period, and both follow storyOrder: periods come before every day, and a later
 * day never has an earlier number. Scenes carried from before are only compared against what is written now.
 */
function checkStoryTime(chapters: Map<string, ChapterOutput>, scenes: { id: string }[], previous: RunContext["previous"],
  report: (file: string, at: (string | number)[], message: string) => void) {
  const written = new Map([...chapters].flatMap(([chapterId, chapter]) => chapter.scenes.map((scene, index) =>
    [scene.id, { scene, file: `out/chapters/${chapterId}.json`, index }] as const)));
  const carried = new Map((previous.scenes ?? []).map((scene) => [scene.id, scene]));
  for (const { scene, file, index } of written.values()) {
    const at = (field: string) => ["scenes", index, field];
    if (scene.storyPeriod && scene.storyDay !== undefined) report(file, at("storyDay"), "Give a storyDay or a storyPeriod, not both.");
    if (scene.storyOrder === undefined && (scene.storyPeriod || scene.storyDay !== undefined)) {
      report(file, at("storyOrder"), "A scene with a day or a period needs a storyOrder too.");
    }
  }
  const timed = scenes.flatMap(({ id }) => {
    const scene = written.get(id)?.scene ?? carried.get(id);
    const day = scene?.storyPeriod ? -Infinity : scene?.storyDay;
    return scene?.storyOrder === undefined || day === undefined ? [] : [{ id, order: scene.storyOrder, day }];
  }).sort((a, b) => a.order - b.order || a.day - b.day);
  const said = ({ id, order, day }: (typeof timed)[number]) =>
    `"${id}" (storyOrder ${order}, ${day === -Infinity ? "a period before the story" : `storyDay ${day}`})`;
  let latest: (typeof timed)[number] | undefined;
  let before: (typeof timed)[number] | undefined;
  for (const entry of timed) {
    const clash = latest && entry.day < latest.day ? latest
      : before && before.order === entry.order && before.day !== entry.day ? before : undefined;
    const mine = written.get(entry.id) ?? (clash && written.get(clash.id));
    if (clash && mine) {
      report(mine.file, ["scenes", mine.index, "storyOrder"], `Days must follow storyOrder, with periods before every day: ${said(clash)} and ${said(entry)} disagree.`);
    }
    if (!latest || entry.day > latest.day) latest = entry;
    before = entry;
  }
}

function checkRecords(request: RunRequest, context: RunContext, book: BookOutput, chapters: Map<string, ChapterOutput>,
  texts: Map<string, string>, problems: Problem[]) {
  const previous = context.previous;
  const retired = new Map(book.retired.map((entry) => [entry.id, entry]));
  const chapterIds = request.chapters.map(({ id }) => id);
  const listed = new Set(chapterIds);
  const report = (file: string, at: (string | number)[], message: string) =>
    problems.push({ file, path: at.join("."), message });
  const inBook = (at: (string | number)[], message: string) => report("out/book.json", at, message);

  // Scenes after this run: rewritten chapters, then the ones carried forward.
  const written = new Set<string>();
  const scenes: { id: string; chapterId: string }[] = [];
  for (const [chapterId, chapter] of chapters) {
    chapter.scenes.forEach(({ id }, index) => {
      if (written.has(id)) report(`out/chapters/${chapterId}.json`, ["scenes", index, "id"], `The scene ID "${id}" is used twice.`);
      written.add(id);
      scenes.push({ id, chapterId });
    });
  }
  for (const { id, chapterId } of previous.scenes ?? []) {
    if (chapters.has(chapterId) || written.has(id)) {
      if (!chapters.has(chapterId) && written.has(id)) {
        problems.push({ file: `out/chapters/${chapterId}.json`,
          message: `Scene "${id}" moved out of this chapter. Write this chapter too, without it.` });
      }
      continue;
    }
    if (retired.has(id)) {
      inBook(["retired"], `Scene "${id}" belongs to chapter "${chapterId}", which has no output. Write that chapter to retire its scenes.`);
    } else scenes.push({ id, chapterId });
  }
  const order = new Map(chapterIds.flatMap((id) => scenesInChapter(scenes as never, id))
    .map(({ id }, index) => [id, index]));

  // The agent may refer to what the author added, and to what the author merged or removed: the app
  // follows those. It may not define the author's records itself.
  const { added, merged, removed } = context.authorEdits;
  const characters = new Set([...book.characters, ...added.characters].map(({ id }) => id));
  // A place known only from scene labels is no location yet, so scenes cannot point at it; the places proposals can.
  const locations = new Set([...context.locations.filter(({ label }) => !label).map(({ id }) => id), ...[...Object.keys(merged), ...removed]
    .flatMap((key) => key.startsWith("location:") ? [key.slice("location:".length)] : [])]);
  const categories = new Set(context.categories.map(({ id }) => id));
  const ownIds = new Set(book.plotlines.map(({ id }) => id));
  const authorPlots = added.plotlines.flatMap((plot) => {
    const parsed = plotlineSchema.safeParse(plot);
    return parsed.success && !ownIds.has(parsed.data.id) ? [parsed.data] : [];
  });
  const plots = new Set([...ownIds, ...authorPlots.map(({ id }) => id)]);

  for (const [chapterId, chapter] of chapters) {
    const file = `out/chapters/${chapterId}.json`;
    const text = texts.get(chapterId) ?? "";
    const own = new Set(chapter.scenes.map(({ id }) => id));
    const location = (at: (string | number)[], id?: string) => {
      if (id && !locations.has(id)) report(file, at, `"${id}" is not a location in context.json. Leave it out.`);
    };
    location(["primaryLocationId"], chapter.primaryLocationId);
    for (const metric of ["tension", "pace"] as const) {
      chapter.readingExperience?.[metric]?.sceneIds?.forEach((id, index) => {
        if (!own.has(id)) report(file, ["readingExperience", metric, "sceneIds", index], `"${id}" is not a scene of this chapter.`);
      });
    }
    chapter.scenes.forEach((scene, index) => {
      const at = ["scenes", index];
      if (scene.povId && !characters.has(scene.povId)) report(file, [...at, "povId"], `Unknown character "${scene.povId}".`);
      scene.characterIds.forEach((id, position) => {
        if (!characters.has(id)) report(file, [...at, "characterIds", position], `Unknown character "${id}".`);
      });
      location([...at, "locationId"], scene.locationId);
      for (const field of ["startQuote", "excerpt"] as const) {
        const quote = scene[field];
        if (quote && !containsQuote(text, quote)) {
          report(file, [...at, field], "These words are not in the chapter's copy. Copy them exactly from the file named under \"read\".");
        }
      }
    });
  }

  const lists = {
    characters: book.characters, plotlines: book.plotlines, acts: book.acts, glossary: book.glossary,
    threads: book.threads ?? [], facts: book.facts ?? [], objects: book.objects ?? [],
  };
  for (const [name, records] of Object.entries(lists)) {
    const seen = new Set<string>();
    const earlier = new Set((previous[name as keyof typeof lists] ?? []).map(({ id }) => id));
    records.forEach(({ id }, index) => {
      if (seen.has(id)) inBook([name, index, "id"], `The ID "${id}" is used twice.`);
      seen.add(id);
      if (id.startsWith("a-") && !earlier.has(id)) inBook([name, index, "id"], `IDs starting "a-" are the author's. Choose another.`);
    });
    for (const id of earlier) {
      if (!seen.has(id) && !retired.has(id)) inBook([name], `The existing ID "${id}" is missing. Keep it, or list it under retired.`);
    }
  }
  // A new record with the name of one the author added would show up twice.
  const same = (value: unknown) => String(value ?? "").trim().toLowerCase();
  // The same character with or without the title written.
  const terms = titleTerms(book.glossary, added.glossary);
  const person = (record: unknown) => {
    const { name, title } = splitCharacter(record as { name?: string; title?: string }, terms);
    return { name: same(name), title: same(title) };
  };
  const alike = (list: string, mine: Record<string, unknown>, theirs: Record<string, unknown>, name: string) => {
    if (list !== "characters") return same(mine[name]) === same(theirs[name]);
    const [a, b] = [person(mine), person(theirs)];
    return a.name === b.name && (!a.title || !b.title || a.title === b.title);
  };
  const named = [
    { list: "characters" as const, records: book.characters, mine: added.characters, name: "name" },
    { list: "glossary" as const, records: book.glossary, mine: added.glossary, name: "term" },
    { list: "plotlines" as const, records: book.plotlines, mine: added.plotlines, name: "title" },
    { list: "threads" as const, records: book.threads ?? [], mine: added.threads, name: "title" },
    { list: "facts" as const, records: book.facts ?? [], mine: added.facts, name: "fact" },
    { list: "objects" as const, records: book.objects ?? [], mine: added.objects, name: "name" },
  ];
  for (const { list, records, mine, name } of named) {
    const earlier = new Set((previous[list] ?? []).map(({ id }) => id));
    records.forEach((record, index) => {
      const twin = mine.find((entry) => entry.id.startsWith("a-") && alike(list, entry, record as Record<string, unknown>, name));
      if (twin && !earlier.has(record.id)) {
        inBook([list, index], `The author already added "${(record as Record<string, unknown>)[name]}" as "${twin.id}". Leave this record out and refer to "${twin.id}".`);
      }
    });
  }
  const previousSceneIds = new Set((previous.scenes ?? []).map(({ id }) => id));
  for (const { id, chapterId } of previous.scenes ?? []) {
    if (chapters.has(chapterId) && !written.has(id) && !retired.has(id)) {
      report(`out/chapters/${chapterId}.json`, ["scenes"], `The existing scene "${id}" is missing. Keep it, or list it under retired in book.json.`);
    }
  }
  for (const id of written) {
    if (id.startsWith("a-") && !previousSceneIds.has(id)) report("out/chapters", [], `Scene ID "${id}": IDs starting "a-" are the author's.`);
  }

  const kept = new Set([...written, ...scenes.map(({ id }) => id), ...Object.values(lists).flat().map(({ id }) => id)]);
  const existed = new Set([...previousSceneIds, ...Object.keys(lists).flatMap((name) =>
    (previous[name as keyof typeof lists] ?? []).map(({ id }) => id))]);
  book.retired.forEach(({ id, replacedBy }, index) => {
    if (!existed.has(id)) inBook(["retired", index, "id"], `"${id}" was not an existing record.`);
    else if (written.has(id) || Object.values(lists).flat().some((record) => record.id === id)) {
      // The same ID may exist for two kinds of record; retiring one of them is allowed.
      const kinds = [previousSceneIds.has(id), ...Object.keys(lists).map((name) =>
        (previous[name as keyof typeof lists] ?? []).some((record) => record.id === id))].filter(Boolean).length;
      if (kinds < 2) inBook(["retired", index, "id"], `"${id}" is retired but still in the output.`);
    }
    if (replacedBy && !kept.has(replacedBy)) inBook(["retired", index, "replacedBy"], `Unknown ID "${replacedBy}".`);
  });

  book.characters.forEach((character, index) => {
    if (character.title && (character.name === character.title || character.name.startsWith(`${character.title} `))) {
      inBook(["characters", index, "name"], `Leave the title "${character.title}" out of the name: the app puts them together.`);
    }
    character.turningPoints.forEach(({ sceneId }, position) => {
      if (!order.has(sceneId)) inBook(["characters", index, "turningPoints", position, "sceneId"], `Unknown scene "${sceneId}".`);
    });
  });
  book.plotlines.forEach((plot, index) => {
    if (plot.category && !categories.has(plot.category)) {
      inBook(["plotlines", index, "category"], `"${plot.category}" is not a category ID. Use one of: ${[...categories].join(", ") || "none (leave it out)"}.`);
    }
    plot.characterIds?.forEach((id, position) => {
      if (!characters.has(id)) inBook(["plotlines", index, "characterIds", position], `Unknown character "${id}".`);
    });
    plot.beats.forEach(({ sceneId }, position) => {
      if (!order.has(sceneId)) inBook(["plotlines", index, "beats", position, "sceneId"], `Unknown scene "${sceneId}".`);
    });
  });
  book.plotConnections.forEach((connection, index) => {
    if (!order.has(connection.sceneId)) inBook(["plotConnections", index, "sceneId"], `Unknown scene "${connection.sceneId}".`);
    const ids = connection.kind === "merge" ? [connection.sourcePlotId, connection.targetPlotId] : connection.plotIds;
    for (const id of ids) if (!plots.has(id)) inBook(["plotConnections", index], `Unknown plotline "${id}".`);
  });
  // Rules about order within plots. Unknown references are already reported above, with their paths.
  for (const message of new Set(checkPlotlines([...book.plotlines, ...authorPlots], book.plotConnections, order))) {
    if (/references an unknown|IDs must be unique/.test(message)) continue;
    // Problems inside the author's own plotlines are not the agent's.
    if (authorPlots.some(({ title }) => message.startsWith(`"${title}"`)) && !/merger/.test(message)) continue;
    const index = book.plotlines.findIndex(({ title }) => message.startsWith(`"${title}"`));
    inBook(index < 0 ? ["plotConnections"] : ["plotlines", index], message);
  }

  checkStory(book, order, characters, inBook);
  checkStoryTime(chapters, scenes, previous, report);
  // A chapter read again for its story details has to come back with them.
  for (const { id, backfill } of request.chapters) {
    if (!backfill) continue;
    chapters.get(id)?.scenes.forEach((scene, index) => {
      for (const field of ["purpose", "storyOrder"] as const) {
        if (scene[field] === undefined || scene[field] === "") {
          report(`out/chapters/${id}.json`, ["scenes", index, field], `This run adds story details: give every scene a ${field}.`);
        }
      }
      if (scene.storyDay === undefined && !scene.storyPeriod) {
        report(`out/chapters/${id}.json`, ["scenes", index, "storyDay"],
          "This run adds story details: give every scene a storyDay, or a storyPeriod if it is backstory.");
      }
    });
  }

  checkPlaces(book.locations ?? [], context, inBook);

  book.acts.forEach((act, index) => {
    for (const field of ["startChapterId", "endChapterId"] as const) {
      if (!listed.has(act[field])) inBook(["acts", index, field], `Unknown chapter "${act[field]}".`);
    }
  });
  const chapterOrder = new Map(chapterIds.map((id, index) => [id, index]));
  for (const message of checkActs(book.acts, chapterOrder)) {
    if (!/unknown chapter|IDs must be unique/.test(message)) inBook(["acts"], message);
  }
  book.glossary.forEach((entry, index) => {
    if (entry.visibleFromChapterId && !listed.has(entry.visibleFromChapterId)) {
      inBook(["glossary", index, "visibleFromChapterId"], `Unknown chapter "${entry.visibleFromChapterId}".`);
    }
  });
}

type Report = (at: (string | number)[], message: string) => void;

/** Proposed types, parents and conditions: known places only, a parent that exists, no place inside itself, conditions that name a quote and another place. */
function checkPlaces(proposals: PlaceProposal[], context: RunContext, report: Report) {
  const known = new Map(context.locations.map((location) => [location.id, location]));
  const parents = new Map(context.locations.map(({ id, parentId }) => [id, parentId]));
  const seen = new Set<string>();
  proposals.forEach(({ id, type, parentId, conditions, population }, index) => {
    const at = ["locations", index];
    if (!known.has(id)) return report([...at, "id"], `"${id}" is not a location or place in context.json. You cannot add places; leave it out.`);
    if (seen.has(id)) report([...at, "id"], `The location "${id}" is listed twice.`);
    seen.add(id);
    if (type === undefined && parentId === undefined && population === undefined && !conditions?.length) report(at, `Give a type, a parentId, conditions or an estimated population for "${id}", or leave it out.`);
    // What the author chose stays; the app shows the proposal as not applied, so it is not an error.
    const set = new Set(known.get(id)!.authorSet);
    const effectiveType = set.has("type") ? known.get(id)!.type : type ?? known.get(id)!.type;
    if (population !== undefined && !set.has("population") && !isSizedSettlement(effectiveType)) {
      report([...at, "population"], "Estimate population only for a city, town, port or village; give its type too if missing.");
    }
    if (parentId !== undefined && !set.has("parentId")) {
      if (!known.has(parentId)) return report([...at, "parentId"], `"${parentId}" is not a location or place in context.json. Use the ID of one that is, or leave the parent out.`);
      parents.set(id, parentId);
    }
    conditions?.forEach((condition, position) => {
      const where = [...at, "conditions", position];
      if (condition.to === id) report([...where, "to"], `"${id}" cannot be measured from itself.`);
      else if (!known.has(condition.to)) report([...where, "to"], `"${condition.to}" is not a location or place in context.json. Measure from one that is, or leave the condition out.`);
      if (!condition.quote) report([...where, "quote"], "Give the words of the text the condition rests on.");
    });
  });
  // Walk the tree as it would be, so a loop through several places is found too.
  proposals.forEach(({ id, parentId }, index) => {
    if (parentId === undefined || !known.has(parentId) || new Set(known.get(id)?.authorSet).has("parentId")) return;
    if (parentId === id) report(["locations", index, "parentId"], `"${id}" cannot be inside itself.`);
    else if (leadsTo(parents, parentId, id)) {
      report(["locations", index, "parentId"], `"${id}" inside "${parentId}" makes a loop: "${parentId}" already lies inside "${id}", directly or through other places.`);
    }
  });
}

async function checkPlacesRun(files: PathStorage, runDirectory: string, request: RunRequest, problems: Problem[]): Promise<RunCheck> {
  const context = await readJson(files, runDirectory, "context.json", contextSchema, problems);
  await checkProtected(files, runDirectory, request, problems);
  const texts = await snapshotTexts(files, runDirectory, request, problems);
  const output = await readJson(files, runDirectory, "out/places.json", placesOutputSchema, problems);
  await checkReport(files, runDirectory, problems);
  if (!context || !output) return { problems, request, context };
  checkPlaceDecisions(output, context, [...texts.values()].join(" "), (at, message) => problems.push({ file: "out/places.json", path: at.join("."), message }));
  return { problems, request, context, places: output };
}

/** A places run's output: the proposals as in an analysis, and merges and removals only of the AI's own places, in plain, loop-free steps. */
function checkPlaceDecisions({ locations, merges, removals }: PlacesOutput, context: RunContext, text: string, report: Report) {
  const known = new Map(context.locations.map((location) => [location.id, location]));
  const notThere = "These words are not in the chapters' copies. Copy them exactly from the files named under \"read\".";
  checkPlaces(locations, context, report);
  locations.forEach(({ conditions }, index) => conditions?.forEach(({ quote }, position) => {
    if (quote && !containsQuote(text, quote)) report(["locations", index, "conditions", position, "quote"], notThere);
  }));

  const sources = new Map<string, number>();
  const gone = new Map<string, string>();
  // The place has to be the AI's own, and one that is a location rather than a scene label.
  const mayChange = (at: (string | number)[], id: string) => {
    const place = known.get(id);
    if (!place) report(at, `"${id}" is not a location in context.json. Leave it out.`);
    else if (place.label) report(at, `"${id}" is only a scene's place name, not a location. Leave it out.`);
    else if (place.touched || id.startsWith("a-")) report(at, `"${id}" is the author's own (${place.touched ?? "added by the author"}). Leave it alone.`);
    else return true;
  };
  merges.forEach(({ id, into, quote }, index) => {
    const at = ["merges", index];
    if (sources.has(id)) report([...at, "id"], `"${id}" is merged twice. Give it one target.`);
    sources.set(id, index);
    gone.set(id, into);
    mayChange([...at, "id"], id);
    if (id === into) report([...at, "into"], `"${id}" cannot be merged into itself.`);
    else if (!known.get(into) || known.get(into)!.label) report([...at, "into"], `"${into}" is not a location in context.json. Merge into one that is.`);
    if (quote && !containsQuote(text, quote)) report([...at, "quote"], notThere);
  });
  removals.forEach(({ id }, index) => {
    const at = ["removals", index, "id"];
    if (gone.has(id) && sources.has(id)) report(at, `"${id}" is also merged. Merge it or remove it, not both.`);
    else if (removals.findIndex((other) => other.id === id) !== index) report(at, `"${id}" is removed twice.`);
    gone.set(id, "");
    mayChange(at, id);
  });
  const removed = new Set(removals.map(({ id }) => id));
  merges.forEach(({ id, into }, index) => {
    if (removed.has(into)) report(["merges", index, "into"], `"${into}" is removed, so nothing can be merged into it.`);
    else if (sources.has(into)) report(["merges", index, "into"], `"${into}" is itself merged away. Merge "${id}" into the place that remains, and keep each merge one step.`);
  });
  locations.forEach(({ id, parentId, conditions }, index) => {
    if (gone.has(id)) report(["locations", index, "id"], `"${id}" is ${gone.get(id) ? "merged" : "removed"}, so it cannot also be given a type, parent or conditions. Give them to ${gone.get(id) ? `"${gone.get(id)}"` : "the place it lies in"} if they apply.`);
    if (parentId && gone.has(parentId)) report(["locations", index, "parentId"], `"${parentId}" is ${gone.get(parentId) ? `merged into "${gone.get(parentId)}"` : "removed"}. Use ${gone.get(parentId) ? "that place" : "another"}.`);
    conditions?.forEach(({ to }, position) => {
      if (gone.has(to)) report(["locations", index, "conditions", position, "to"], `"${to}" is ${gone.get(to) ? `merged into "${gone.get(to)}"` : "removed"}. Measure from ${gone.get(to) ? "that place" : "another"}.`);
    });
  });

  // The nesting as it will be: inside what a removed place lay in, and a merged place as the one that remains.
  const proposed = new Map(locations.map(({ id, parentId }) => [id, parentId]));
  const parents = new Map(context.locations.map(({ id, parentId, authorSet }) =>
    [id, authorSet?.includes("parentId") ? parentId : proposed.get(id) ?? parentId]));
  const target = new Map(merges.map(({ id, into }) => [id, into]));
  const after = new Map<string, string>();
  const up = (id: string) => {
    let parent = parents.get(id);
    const seen = new Set<string>();
    while (parent !== undefined && removed.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      parent = parents.get(parent);
    }
    return parent === undefined ? undefined : target.get(parent) ?? parent;
  };
  const ids = context.locations.map(({ id }) => id).filter((id) => !removed.has(id));
  for (const adopt of [false, true]) {
    for (const id of ids) {
      const node = target.get(id) ?? id, parent = up(id);
      if (target.has(id) === adopt && parent !== undefined && parent !== node && !after.has(node)) after.set(node, parent);
    }
  }
  merges.forEach(({ id, into }, index) => {
    const first = after.get(into);
    if (first === undefined || !leadsTo(after, first, into)) return;
    report(["merges", index, "into"], `Merging "${id}" into "${into}" makes a loop: "${into}" would lie inside itself, directly or through other places.`);
  });
}

function checkStory(book: BookOutput, order: Map<string, number>, characters: Set<string>,
  report: (at: (string | number)[], message: string) => void) {
  const scene = (at: (string | number)[], id?: string) => {
    if (id !== undefined && !order.has(id)) report(at, `Unknown scene "${id}".`);
  };
  const character = (at: (string | number)[], id?: string) => {
    if (id !== undefined && !characters.has(id)) report(at, `Unknown character "${id}".`);
  };
  book.threads?.forEach((thread, index) => {
    const at = ["threads", index];
    scene([...at, "openedSceneId"], thread.openedSceneId);
    scene([...at, "closedSceneId"], thread.closedSceneId);
    if (thread.status === "paid-off" && !thread.closedSceneId) report([...at, "closedSceneId"], "A paid-off thread needs the scene that pays it off.");
    if (thread.status !== "paid-off" && thread.closedSceneId) {
      report([...at, "closedSceneId"], `Only a paid-off thread has a closing scene. Leave it out or set the status to "paid-off".`);
    }
    if (thread.closedSceneId && (order.get(thread.closedSceneId) ?? Infinity) < (order.get(thread.openedSceneId) ?? -Infinity)) {
      report([...at, "closedSceneId"], "The closing scene comes before the opening scene in reading order.");
    }
  });
  book.facts?.forEach((fact, index) => {
    scene(["facts", index, "readerSceneId"], fact.readerSceneId);
    const seen = new Set<string>();
    fact.knows.forEach((entry, position) => {
      const at = ["facts", index, "knows", position];
      character([...at, "characterId"], entry.characterId);
      scene([...at, "sceneId"], entry.sceneId);
      if (seen.has(entry.characterId)) report(at, `"${entry.characterId}" is listed twice. Give when they first learn it.`);
      seen.add(entry.characterId);
    });
  });
  book.objects?.forEach((object, index) => {
    const seen = new Set<string>();
    object.events.forEach((event, position) => {
      const at = ["objects", index, "events", position];
      scene([...at, "sceneId"], event.sceneId);
      character([...at, "holderId"], event.holderId);
      if (!event.holderId && !event.state) report(at, "Say who holds the object (holderId) or what state it is in.");
      if (seen.has(event.sceneId)) report(at, `Scene "${event.sceneId}" has two events. Keep one, for how it ends.`);
      seen.add(event.sceneId);
    });
  });
}

export function formatProblem({ file, path: at, message }: Problem) {
  return `${file}${at ? ` ${at}` : ""}: ${message}`;
}
