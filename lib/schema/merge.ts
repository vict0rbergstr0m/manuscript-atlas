import type { z } from "zod";
import { findCategory, type Author, type Setup } from "./layers";
import { bookFactsSchema, manuscriptSchema, type Manuscript } from "./manuscript";
import { mapSchema, type MapFeature } from "./map";
import { locationAliases, mappedPlaceId, uniqueNames } from "./place-names";
import { connectionPlots, plotConnectionSchema, plotlineSchema, type PlotConnection } from "./plotlines";
import { pruneReferences } from "./prune";
import { factSchema, objectSchema, threadSchema } from "./story";
import { dayShifts } from "./story-time";
import { fullName, splitCharacter, splitName, titleTerms, withoutTitle } from "./titles";

export type RecordProvenance = {
  /** "author" when the record was added by the author or protected as theirs. */
  source: "ai" | "author";
  /** The author's record stands in for one the analysis also has. */
  replaces?: boolean;
  /** Fields the author overrode. A conflict means the AI changed its value since the edit. */
  /** `raw` is the AI's value as it wrote it, where your timeline changes show it differently. */
  fields: Record<string, { aiValue: unknown; conflict: boolean; raw?: unknown }>;
};
export type Provenance = {
  records: Record<string, RecordProvenance>;
  /** Edits whose record is gone. They stay in the author file. */
  orphans: { key: string; fields: string[] }[];
};
/** What a places run merged or removed that still stands, by place ID, with the names the places had. */
export type AiPlaces = { merged: { id: string; name: string; into: string; intoName: string }[]; removed: { id: string; name: string }[] };
export type MergeResult = { data: Manuscript; provenance: Provenance; warnings: string[]; aiPlaces: AiPlaces };

type Entry = { id: string };
export type Kind = "chapter" | "scene" | "character" | "location" | "glossary" | "plot" | "act" | "connection"
  | "thread" | "fact" | "object";
type Chapter = Manuscript["chapters"][number];
type Fields = Record<string, unknown>;

const shape = manuscriptSchema.shape;
export const schemas: Record<Kind, z.ZodType> = {
  chapter: shape.chapters.element,
  scene: shape.scenes.element,
  character: shape.characters.element,
  location: mapSchema.shape.locations.element,
  glossary: shape.glossary.unwrap().element,
  plot: plotlineSchema,
  act: shape.acts.unwrap().element,
  connection: plotConnectionSchema,
  thread: threadSchema,
  fact: factSchema,
  object: objectSchema,
};
export const bookKey = "book:book";
export const characterDefaults = { role: "", startingSituation: "", goal: "", pressure: "", latestState: "", turningPoints: [] };
/** What a record the author adds has before they fill it in. */
export const recordDefaults: Partial<Record<Kind, object>> = {
  character: characterDefaults, thread: { status: "open" }, fact: { knows: [] }, object: { events: [] },
};

/** Connections have no ID of their own; their scene and plots identify them. */
export function connectionId(connection: PlotConnection) {
  return [connection.sceneId, ...connectionPlots(connection)].join("+");
}

export function records(data: Partial<Manuscript>, kind: Kind): Entry[] {
  if (kind === "chapter") return data.chapters ?? [];
  if (kind === "scene") return data.scenes ?? [];
  if (kind === "character") return data.characters ?? [];
  if (kind === "location") return data.map?.locations ?? [];
  if (kind === "glossary") return data.glossary ?? [];
  if (kind === "plot") return data.plotlines ?? [];
  if (kind === "thread") return data.threads ?? [];
  if (kind === "fact") return data.facts ?? [];
  if (kind === "object") return data.objects ?? [];
  if (kind === "connection") return (data.plotConnections ?? []).map((entry) => ({ id: connectionId(entry) }));
  return data.acts ?? [];
}

export function parseKey(key: string) {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  return at > 0 && Object.hasOwn(schemas, kind) ? { kind: kind as Kind, id: key.slice(at + 1) } : undefined;
}

/** The record an override key names, as the object inside `data`. */
export function findRecord(data: Partial<Manuscript>, key: string): Fields | undefined {
  // The book as a whole has one record of facts, under its own key.
  if (key === bookKey) return data.book as Fields | undefined;
  const target = parseKey(key);
  if (!target) return;
  if (target.kind === "connection") {
    return data.plotConnections?.find((entry) => connectionId(entry) === target.id) as Fields | undefined;
  }
  return records(data, target.kind).find(({ id }) => id === target.id) as Fields | undefined;
}

export function recordSchema(key: string): z.ZodType | undefined {
  if (key === bookKey) return bookFactsSchema;
  const target = parseKey(key);
  return target && schemas[target.kind];
}

type Item = { sceneId?: string; characterId?: string; description?: string; kind?: string; summary?: string };

/** The key that tells the items of a list apart. */
const itemKey = (list: string) => list === "knows" ? "characterId" as const : "sceneId" as const;

/**
 * A field of a record. "turningPoints.<scene>", "beats.<scene>", "events.<scene>", "knows.<character>" and
 * "readingExperience.<metric>" name one item, so an edit of it leaves the AI free to update the others.
 */
export function readField(record: object | undefined, field: string): unknown {
  if (!record) return undefined;
  const fields = record as Fields;
  const at = field.indexOf(".");
  if (at < 0) return fields[field];
  const [name, item] = [field.slice(0, at), field.slice(at + 1)];
  if (name === "readingExperience") return (fields[name] as Fields | undefined)?.[item];
  const found = (fields[name] as Item[] | undefined)?.find((entry) => entry[itemKey(name)] === item);
  if (!found) return undefined;
  if (name === "turningPoints") return found.description;
  if (name === "beats") return { kind: found.kind, summary: found.summary };
  const rest = { ...found };
  delete rest[itemKey(name)];
  return rest;
}

/** A copy of the record with the field set. A null or missing value clears it. */
export function writeField(record: object, field: string, value: unknown): Fields {
  const next = { ...record } as Fields;
  const empty = value === null || value === undefined;
  const at = field.indexOf(".");
  if (at < 0) {
    if (empty) delete next[field];
    else next[field] = structuredClone(value);
    return next;
  }
  const [name, item] = [field.slice(0, at), field.slice(at + 1)];
  if (name === "readingExperience") {
    const scores = writeField((next[name] as Fields | undefined) ?? {}, item, value);
    if (Object.keys(scores).length) next[name] = scores;
    else delete next[name];
    return next;
  }
  const key = itemKey(name);
  const list = [...(next[name] as Item[] | undefined) ?? []];
  const position = list.findIndex((entry) => entry[key] === item);
  const rest = list.filter((entry) => entry[key] !== item);
  if (!empty) {
    const entry = name === "turningPoints" ? { sceneId: item, description: value as string } : { [key]: item, ...value as object };
    rest.splice(position < 0 ? rest.length : position, 0, entry);
  }
  next[name] = rest;
  return next;
}

export function sameValue(left: unknown, right: unknown) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

export function chapterFiles({ sourcePath, sourcePaths }: Pick<Chapter, "sourcePath" | "sourcePaths">) {
  return sourcePaths ?? (sourcePath ? [sourcePath] : []);
}

/** Setup decides which chapters there are, their order, titles and files. */
function applyChapters(data: Manuscript, setup: Setup, warnings: string[]) {
  const analysed = new Map(data.chapters.map((chapter) => [chapter.id, chapter]));
  const listed = new Set(setup.chapters.map(({ id }) => id));
  const removed = new Set(setup.removedChapters.map(({ id }) => id).filter((id) => !listed.has(id)));
  const claimed = new Set(setup.chapters.flatMap(({ files }) => files));
  const chapters = setup.chapters.map(({ id, title, files }): Chapter => {
    const chapter: Chapter = { ...(analysed.get(id) ?? { id, summary: "" }), id, title };
    if (files.length && !sameValue(files, chapterFiles(chapter))) {
      delete chapter.sourcePath;
      delete chapter.sourcePaths;
      if (files.length === 1) chapter.sourcePath = files[0];
      else chapter.sourcePaths = [...files];
    }
    return chapter;
  });

  // Chapters the AI found that are not in the list yet keep their place after the chapter before them.
  const excluded = new Set(setup.excluded);
  let previous: string | undefined;
  for (const chapter of data.chapters) {
    // A removed chapter stays away, whatever file the analysis last saw it in.
    if (removed.has(chapter.id)) continue;
    if (!listed.has(chapter.id)) {
      const files = chapterFiles(chapter);
      if (files.length && files.every((file) => excluded.has(file))) {
        warnings.push(`Chapter "${chapter.title}" is hidden because you excluded its files.`);
        continue;
      }
      if (files.length && files.every((file) => claimed.has(file) || excluded.has(file))) {
        warnings.push(`Chapter "${chapter.title}" is hidden because its files now belong to another chapter.`);
        continue;
      }
      const at = previous === undefined ? 0 : chapters.findIndex(({ id }) => id === previous) + 1;
      chapters.splice(at, 0, chapter);
      warnings.push(`Chapter "${chapter.title}" is in the analysis but not in your chapter list.`);
    }
    previous = chapter.id;
  }
  data.chapters = chapters;
}

/** Author records replace an AI record with the same ID and are otherwise appended. */
function addRecords<T extends Entry>(base: T[], added: Entry[], kind: Kind, provenance: Provenance, warnings: string[],
  defaults?: object): T[] {
  const result = [...base];
  for (const record of added) {
    const parsed = schemas[kind].safeParse({ ...defaults, ...record });
    if (!parsed.success) {
      warnings.push(`Your added ${kind} "${record.id}" is incomplete and is not shown.`);
      continue;
    }
    const at = result.findIndex(({ id }) => id === record.id);
    if (at === -1) result.push(parsed.data as T);
    else result[at] = parsed.data as T;
    provenance.records[`${kind}:${record.id}`] = { source: "author", fields: {}, ...(at === -1 ? {} : { replaces: true }) };
  }
  return result;
}

/** The author's features take the place of the master's with the same ID, like locations. */
function mergeFeatures(base: MapFeature[] = [], own: MapFeature[] = [], removed: Set<string>) {
  const features = new Map(base.map((feature) => [feature.id, feature]));
  for (const feature of own) features.set(feature.id, feature);
  return [...features.values()].filter(({ id }) => !removed.has(`feature:${id}`));
}

/** A road whose end is gone (a feature taken off, a location deleted) is left out. */
function dropLostRoads(features: MapFeature[], locations: { id: string }[], warnings: string[]) {
  const known = new Set([...features.filter(({ type }) => type !== "road").map(({ id }) => id), ...locations.map(({ id }) => id)]);
  const kept = features.filter((feature) => feature.type !== "road" || (known.has(feature.fromId) && known.has(feature.toId)));
  if (kept.length < features.length) warnings.push("A road on the map lost one of its ends and is not shown.");
  return kept;
}

function applyAuthorData(data: Manuscript, author: Author, provenance: Provenance, warnings: string[], terms: Set<string>) {
  const { added } = author;
  if (Object.keys(author.looks).length) data.looks = structuredClone(author.looks);
  data.characters = addRecords(data.characters, added.characters.map((record) => splitCharacter(record, terms)), "character",
    provenance, warnings, characterDefaults);
  for (const [list, kind] of [["threads", "thread"], ["facts", "fact"], ["objects", "object"]] as const) {
    if (!added[list].length) continue;
    (data as Record<string, unknown>)[list] = addRecords<Entry>(data[list] ?? [], added[list], kind, provenance, warnings, recordDefaults[kind]);
  }
  if (added.plotlines.length) {
    data.plotlines = addRecords(data.plotlines, added.plotlines, "plot", provenance, warnings);
  }
  if (added.glossary.length) {
    data.glossary = addRecords(data.glossary ?? [], added.glossary, "glossary", provenance, warnings);
  }
  if (author.map || added.locations.length) {
    const locations = new Map((data.map?.locations ?? []).map((location) => [location.id, { ...location }]));
    // The author's entry layers over the analysis one field by field; its position (or lack of one) is the author's alone.
    for (const entry of author.map?.locations ?? []) {
      const { x: _x, y: _y, ...rest } = locations.get(entry.id) ?? {};
      locations.set(entry.id, { ...rest, ...entry });
    }
    const image = author.map?.image ?? data.map?.image;
    const seed = author.map?.seed ?? data.map?.seed;
    const widthKm = author.map?.widthKm ?? data.map?.widthKm;
    const heightKm = author.map?.heightKm ?? data.map?.heightKm;
    const features = mergeFeatures(data.map?.features, author.map?.features, new Set(author.removed));
    data.map = {
      ...(image ? { image } : {}),
      ...(seed !== undefined ? { seed } : {}),
      ...(widthKm !== undefined ? { widthKm } : {}),
      ...(heightKm !== undefined ? { heightKm } : {}),
      locations: addRecords([...locations.values()], added.locations, "location", provenance, warnings),
    };
    if (features.length) data.map.features = dropLostRoads(features, data.map.locations, warnings);
  }

  const details = { ...data.placeDetails };
  for (const [id, { description, visibleFromChapterId }] of Object.entries(author.placeDetails)) {
    if (description) details[id] = { description, ...(visibleFromChapterId ? { visibleFromChapterId } : {}) };
    else delete details[id];
  }
  if (Object.keys(details).length) data.placeDetails = details;
  else delete data.placeDetails;

  if (Object.keys(author.placeAliases).length) data.placeAliases = { ...data.placeAliases, ...author.placeAliases };

  for (const [chapterId, locations] of Object.entries(author.characterLocations)) {
    const chapter = data.chapters.find(({ id }) => id === chapterId);
    if (chapter) chapter.characterLocations = { ...chapter.characterLocations, ...structuredClone(locations) };
    else provenance.orphans.push({ key: `chapter:${chapterId}`, fields: ["characterLocations"] });
  }
}

function applyOverrides(data: Manuscript, analysis: Manuscript, author: Author, provenance: Provenance, warnings: string[],
  include: (key: string) => boolean, terms: Set<string>, shown: Shown) {
  for (const [key, fields] of Object.entries(author.overrides)) {
    if (!include(key)) continue;
    if (key === bookKey) data.book ??= {};
    const record = findRecord(data, key);
    const schema = recordSchema(key);
    if (!record || !schema) {
      provenance.orphans.push({ key, fields: Object.keys(fields) });
      continue;
    }
    const original = findRecord(analysis, key);
    // Locations are not part of the analysis, so what they were before your edit is your own record.
    const before = key.startsWith("location:") ? { ...record } : undefined;
    const entry = provenance.records[key] ??= { source: "ai", fields: {} };
    for (const [field, { value, aiWas }] of Object.entries(fields)) {
      if (field === "id") continue;
      const next = writeField(record, field, value);
      if (!schema.safeParse(next).success) {
        warnings.push(`Your edit of ${field} on "${key}" no longer fits the data and is not shown.`);
        continue;
      }
      for (const name of Object.keys(record)) if (!(name in next)) delete record[name];
      Object.assign(record, next);
      const raw = readField(original ?? before, field);
      const aiValue = shown(key, field, raw);
      // A name noted with its title in it, from before titles were kept apart, is the same name.
      const same = (other: unknown) => sameValue(aiValue, other) ||
        (key.startsWith("character:") && field === "name" && typeof other === "string" && splitName(other, terms).name === aiValue);
      entry.fields[field] = { aiValue, conflict: Boolean(original) && !sameValue(raw, aiWas) && !same(aiWas) && !same(value),
        ...(aiValue === raw ? {} : { raw }) };
    }
    if (key.startsWith("character:")) settleTitle(record as unknown as Manuscript["characters"][number], fields, terms);
  }
}

type Shown = (key: string, field: string, raw: unknown) => unknown;

/**
 * The author's Day 1, gaps and period names, put on the AI's days and periods before their own edits of
 * single scenes. Returns how an AI value of a scene reads under them.
 */
function applyTimeline(data: Manuscript, analysis: Manuscript, author: Author): Shown {
  const { timeline } = author;
  const hidden = new Set(author.removed);
  const { shifts } = dayShifts(analysis.scenes.filter(({ id }) => !hidden.has(`scene:${id}`)), timeline,
    (id) => typeof author.overrides[`scene:${id}`]?.storyDay?.value === "number");
  const shown: Shown = (key, field, raw) => {
    if (field === "storyDay" && typeof raw === "number") return raw + (shifts.get(key.slice("scene:".length)) ?? 0);
    if (field === "storyPeriod" && typeof raw === "string" && Object.hasOwn(timeline.periodNames, raw)) return timeline.periodNames[raw];
    return raw;
  };
  for (const scene of data.scenes) {
    if (scene.storyDay !== undefined) scene.storyDay = shown(`scene:${scene.id}`, "storyDay", scene.storyDay) as number;
    if (scene.storyPeriod !== undefined) scene.storyPeriod = shown(`scene:${scene.id}`, "storyPeriod", scene.storyPeriod) as string;
  }
  if (timeline.periodOrder.length) data.periodOrder = [...timeline.periodOrder];
  return shown;
}

/** A scene has a day or a period. Where the AI and the author disagree on which, the author's stays. */
function oneOfDayOrPeriod(data: Manuscript, author: Author) {
  for (const scene of data.scenes) {
    if (scene.storyDay === undefined || scene.storyPeriod === undefined) continue;
    const mine = author.overrides[`scene:${scene.id}`];
    if (mine?.storyDay && !mine.storyPeriod) delete scene.storyPeriod;
    else delete scene.storyDay;
  }
}

/** A name the author wrote with a title in it is split like any other, unless they set the title themselves. */
function settleTitle(character: Manuscript["characters"][number], edits: object, terms: Set<string>) {
  if (Object.hasOwn(edits, "name") && !Object.hasOwn(edits, "title")) {
    const written = splitName(character.name, terms);
    if (written.title) Object.assign(character, written);
  }
  if (character.title) character.name = withoutTitle(character.name, character.title);
}

function replaceId(ids: string[], from: string, into: string) {
  return [...new Set(ids.map((id) => id === from ? into : id))];
}

function union(...lists: (string[] | undefined)[]) {
  return [...new Set(lists.flatMap((list) => list ?? []))];
}

function repoint(data: Manuscript, kind: Kind, from: string, into: string) {
  if (kind === "character") {
    const source = data.characters.find(({ id }) => id === from)!;
    const target = data.characters.find(({ id }) => id === into)!;
    const aliases = union(target.aliases, [fullName(source)], source.aliases)
      .filter((alias) => alias !== target.name && alias !== fullName(target));
    if (aliases.length) target.aliases = aliases;
    // The one that remains keeps its own colour and portrait, and takes what it lacks.
    if (data.looks?.[from]) data.looks[into] = { ...data.looks[from], ...data.looks[into] };
    // One turning point per scene.
    const points = new Map(target.turningPoints.map((point) => [point.sceneId, point]));
    for (const point of source.turningPoints) {
      const same = points.get(point.sceneId);
      points.set(point.sceneId, same ? { ...same, description: union([same.description], [point.description]).join(" ") } : point);
    }
    target.turningPoints = [...points.values()];
    for (const scene of data.scenes) {
      if (scene.povId === from) scene.povId = into;
      scene.characterIds = replaceId(scene.characterIds, from, into);
    }
    for (const plot of data.plotlines) {
      if (plot.characterIds) plot.characterIds = replaceId(plot.characterIds, from, into);
    }
    for (const fact of data.facts ?? []) {
      // What either of them learned, the one that remains knows.
      const has = fact.knows.some(({ characterId }) => characterId === into);
      fact.knows = fact.knows.flatMap((entry) => entry.characterId !== from ? [entry] : has ? [] : [{ ...entry, characterId: into }]);
    }
    for (const { events } of data.objects ?? []) {
      for (const event of events) if (event.holderId === from) event.holderId = into;
    }
    for (const { characterLocations } of data.chapters) {
      if (!characterLocations?.[from]) continue;
      characterLocations[into] ??= characterLocations[from];
      delete characterLocations[from];
    }
  } else if (kind === "location") {
    const source = data.map!.locations.find(({ id }) => id === from)!;
    const target = data.map!.locations.find(({ id }) => id === into)!;
    // Every name of the merged place keeps leading to the one that remains.
    const aliases = uniqueNames([...locationAliases(target, data.placeAliases), source.name,
      ...locationAliases(source, data.placeAliases)], target.name);
    if (aliases.length) target.aliases = aliases;
    const former = uniqueNames([...target.formerNames ?? [], source.name, ...source.formerNames ?? []], target.name);
    if (former.length) target.formerNames = former;
    if (target.x === undefined && source.x !== undefined) Object.assign(target, { x: source.x, y: source.y });
    target.type ??= source.type;
    // What lay inside either now lies inside the one that remains; it does not end up inside itself.
    if (target.parentId === from) {
      if (source.parentId && source.parentId !== into) target.parentId = source.parentId;
      else delete target.parentId;
    } else if (!target.parentId && source.parentId && source.parentId !== into) target.parentId = source.parentId;
    for (const location of data.map!.locations) if (location.parentId === from && location !== target) location.parentId = into;
    // Conditions measured from the place that went now measure from the one that remains; its own come along.
    if (!target.conditions && source.conditions) target.conditions = source.conditions;
    for (const location of data.map!.locations) {
      if (!location.conditions?.some(({ to }) => to === from)) continue;
      const kept = location.conditions.map((condition) => condition.to === from ? { ...condition, to: into } : condition).filter(({ to }) => to !== location.id);
      if (kept.length) location.conditions = kept;
      else delete location.conditions;
    }
    moveDescription(data, mappedPlaceId(from), mappedPlaceId(into));
    // A road to the place that went leads to the one that remains, unless that makes it a road to itself or a second one.
    if (data.map!.features) {
      const ends = (road: { fromId: string; toId: string }) => [road.fromId, road.toId].sort().join(">");
      const seen = new Set<string>();
      data.map!.features = data.map!.features.flatMap((feature): MapFeature[] => {
        if (feature.type !== "road") return [feature];
        const road = { ...feature, fromId: feature.fromId === from ? into : feature.fromId, toId: feature.toId === from ? into : feature.toId };
        if (road.fromId === road.toId || seen.has(ends(road))) return [];
        seen.add(ends(road));
        return [road];
      });
    }
    for (const scene of data.scenes) if (scene.locationId === from) scene.locationId = into;
    for (const chapter of data.chapters) {
      if (chapter.primaryLocationId === from) chapter.primaryLocationId = into;
      for (const override of Object.values(chapter.characterLocations ?? {})) {
        if (override.status === "at" && override.locationId === from) override.locationId = into;
      }
    }
  } else if (kind === "glossary") {
    const source = data.glossary!.find(({ id }) => id === from)!;
    const target = data.glossary!.find(({ id }) => id === into)!;
    const aliases = union(target.aliases, [source.term], source.aliases).filter((alias) => alias !== target.term);
    if (aliases.length) target.aliases = aliases;
    if (!target.details && source.details) target.details = source.details;
  } else if (kind === "plot") {
    const source = data.plotlines.find(({ id }) => id === from)!;
    const target = data.plotlines.find(({ id }) => id === into)!;
    const taken = new Set(target.beats.map(({ sceneId }) => sceneId));
    target.beats = [...target.beats, ...source.beats.filter(({ sceneId }) => !taken.has(sceneId))];
    for (const connection of data.plotConnections) {
      if (connection.kind === "crossover") connection.plotIds = replaceId(connection.plotIds, from, into);
      else {
        if (connection.sourcePlotId === from) connection.sourcePlotId = into;
        if (connection.targetPlotId === from) connection.targetPlotId = into;
      }
    }
  }
}

function moveDescription(data: Manuscript, from: string, into: string) {
  const moved = data.placeDetails?.[from];
  if (!moved) return;
  const kept = data.placeDetails![into];
  data.placeDetails![into] = kept
    ? { ...kept, description: union([kept.description], [moved.description]).join("\n\n") }
    : moved;
  delete data.placeDetails![from];
}

/** Takes a record out of the view, along with what pointed at it. The author asked, so nothing warns. */
function remove(data: Manuscript, kind: Kind, id: string) {
  const keep = <T extends Entry>(list: T[]) => list.filter((entry) => entry.id !== id);
  const without = (ids: string[]) => ids.includes(id) ? ids.filter((entry) => entry !== id) : ids;
  if (kind === "chapter") data.chapters = keep(data.chapters);
  else if (kind === "scene") data.scenes = keep(data.scenes);
  else if (kind === "character") {
    data.characters = keep(data.characters);
    for (const scene of data.scenes) {
      if (scene.povId === id) delete scene.povId;
      scene.characterIds = without(scene.characterIds);
    }
    for (const plot of data.plotlines) if (plot.characterIds) plot.characterIds = without(plot.characterIds);
    for (const chapter of data.chapters) delete chapter.characterLocations?.[id];
    for (const fact of data.facts ?? []) fact.knows = fact.knows.filter(({ characterId }) => characterId !== id);
    for (const object of data.objects ?? []) {
      object.events = object.events.flatMap((event) => {
        if (event.holderId !== id) return [event];
        const rest = { ...event };
        delete rest.holderId;
        return rest.state ? [rest] : [];
      });
    }
  } else if (kind === "location" && data.map) {
    const location = data.map.locations.find((entry) => entry.id === id);
    if (!location) return;
    data.hiddenPlaces = union(data.hiddenPlaces,
      [location.name, ...location.formerNames ?? [], ...locationAliases(location, data.placeAliases)]);
    data.map.locations = keep(data.map.locations);
    if (data.map.features) data.map.features = data.map.features.filter((feature) => feature.type !== "road" || (feature.fromId !== id && feature.toId !== id));
    // Places inside it move up to where it lay.
    for (const inner of data.map.locations) {
      if (inner.parentId !== id) continue;
      if (location.parentId) inner.parentId = location.parentId;
      else delete inner.parentId;
    }
    delete data.placeDetails?.[mappedPlaceId(id)];
    for (const scene of data.scenes) if (scene.locationId === id) delete scene.locationId;
    for (const chapter of data.chapters) {
      if (chapter.primaryLocationId === id) delete chapter.primaryLocationId;
      for (const [characterId, override] of Object.entries(chapter.characterLocations ?? {})) {
        if (override.status === "at" && override.locationId === id) delete chapter.characterLocations![characterId];
      }
    }
  } else if (kind === "glossary" && data.glossary) data.glossary = keep(data.glossary);
  else if (kind === "plot") {
    data.plotlines = keep(data.plotlines);
    data.plotConnections = data.plotConnections.flatMap((connection): PlotConnection[] => {
      if (!connectionPlots(connection).includes(id)) return [connection];
      if (connection.kind === "merge" || connection.plotIds.length < 3) return [];
      return [{ ...connection, plotIds: without(connection.plotIds) }];
    });
  } else if (kind === "act") data.acts = keep(data.acts);
  else if (kind === "thread" && data.threads) data.threads = keep(data.threads);
  else if (kind === "fact" && data.facts) data.facts = keep(data.facts);
  else if (kind === "object" && data.objects) data.objects = keep(data.objects);
}

function applyMerges(data: Manuscript, author: Author, warnings: string[]) {
  const exists = (kind: Kind, id: string) => records(data, kind).some((entry) => entry.id === id);
  for (const [fromKey, intoKey] of Object.entries(author.merged)) {
    const from = parseKey(fromKey);
    // Follow a chain of merges to its end.
    const seen = new Set([fromKey]);
    let finalKey = intoKey;
    while (author.merged[finalKey] && !seen.has(finalKey)) {
      seen.add(finalKey);
      finalKey = author.merged[finalKey];
    }
    const into = parseKey(finalKey);
    if (!from || !exists(from.kind, from.id)) continue;
    if (!into || into.kind !== from.kind || into.id === from.id || !exists(into.kind, into.id)) {
      warnings.push(`"${fromKey}" could not be merged into "${intoKey}", so both are shown as they are.`);
      continue;
    }
    repoint(data, from.kind, from.id, into.id);
    remove(data, from.kind, from.id);
  }
}

/** The places run's merges and removals the author has not undone, with the places' names as they are before any of them applies. */
function aiPlaceChanges(analysis: Manuscript, author: Author) {
  const undone = new Set(author.restored);
  const names = new Map((analysis.map?.locations ?? []).map(({ id, name }) => [id, name]));
  const merges = new Map(Object.entries(analysis.placeMerges ?? {}).filter(([id]) => names.has(id) && !undone.has(`location:${id}`)));
  const removals = new Set((analysis.placeRemovals ?? []).filter((id) => names.has(id) && !undone.has(`location:${id}`)));
  return { merges, removals, names };
}

/**
 * Applies the places run's records like the author's own merges and removals, but first, so the author's pins, edits and merges follow
 * them. A place that cannot be merged (its target is gone, or itself merged away in a loop) stays as it is.
 */
function applyAiPlaces(data: Manuscript, { merges, removals, names }: ReturnType<typeof aiPlaceChanges>, warnings: string[]): AiPlaces {
  const exists = (id: string) => data.map?.locations.some((location) => location.id === id);
  const result: AiPlaces = { merged: [], removed: [] };
  for (const [from, first] of merges) {
    const seen = new Set([from]);
    let into = first;
    while (merges.has(into) && !seen.has(into)) {
      seen.add(into);
      into = merges.get(into)!;
    }
    if (!exists(from)) continue;
    if (into === from || seen.has(into) || removals.has(into) || !exists(into)) {
      warnings.push(`"${names.get(from)}" could not be merged into "${names.get(first) ?? first}" as the AI found, so both are shown as they are.`);
      continue;
    }
    repoint(data, "location", from, into);
    remove(data, "location", from);
    result.merged.push({ id: from, name: names.get(from)!, into, intoName: names.get(into)! });
  }
  for (const id of removals) {
    if (!exists(id)) continue;
    remove(data, "location", id);
    result.removed.push({ id, name: names.get(id)! });
  }
  return result;
}

/** Stored data with every character's title apart. `terms` are the book's own titles. */
export function splitTitles<T extends Partial<Manuscript>>(data: T, terms = titleTerms(data.glossary)): T {
  return data.characters ? { ...data, characters: data.characters.map((record) => splitCharacter(record, terms)) } : data;
}

/** Combines the three project layers into the view the app shows. The author's values always win. */
export function merge(setup: Setup, stored: Manuscript, author: Author): MergeResult {
  const terms = titleTerms(stored.glossary, author.added.glossary);
  const analysis = splitTitles(stored, terms);
  const data = structuredClone(analysis);
  // The master's own bookkeeping is not part of the view.
  delete (data as { schemaVersion?: unknown }).schemaVersion;
  delete (data as { analysis?: unknown }).analysis;
  // What the places run decided is applied below, not shown.
  delete data.placeMerges;
  delete data.placeRemovals;
  const provenance: Provenance = { records: {}, orphans: [] };
  const warnings: string[] = [];

  data.title = setup.title;
  applyChapters(data, setup, warnings);
  // Scenes of removed chapters are dropped quietly. Edits of them are kept in the author file, not counted as orphans.
  const listedIds = new Set(setup.chapters.map(({ id }) => id));
  const removedChapters = new Set(setup.removedChapters.map(({ id }) => id).filter((id) => !listedIds.has(id)));
  const removedKeys = new Set<string>(removedChapters.size ? [...removedChapters].map((id) => `chapter:${id}`) : []);
  if (removedChapters.size) {
    for (const scene of data.scenes) if (removedChapters.has(scene.chapterId)) removedKeys.add(`scene:${scene.id}`);
    data.scenes = data.scenes.filter(({ chapterId }) => !removedChapters.has(chapterId));
  }
  applyAuthorData(data, author, provenance, warnings, terms);
  // Edits of a merged record come before the merge; edits of what remains come after it, on top.
  // The AI's merges and removals of places come first, so what the author did to those places follows them.
  const ai = aiPlaceChanges(analysis, author);
  const merged = (key: string) => Object.hasOwn(author.merged, key)
    || (key.startsWith("location:") && (ai.merges.has(key.slice(9)) || ai.removals.has(key.slice(9))));
  const shown = applyTimeline(data, analysis, author);
  applyOverrides(data, analysis, author, provenance, warnings, merged, terms, shown);
  const aiPlaces = applyAiPlaces(data, ai, warnings);
  applyMerges(data, author, warnings);
  applyOverrides(data, analysis, author, provenance, warnings, (key) => !merged(key), terms, shown);
  oneOfDayOrPeriod(data, author);
  for (const key of author.removed) {
    const target = parseKey(key);
    if (target) remove(data, target.kind, target.id);
  }

  const unlisted = new Set<string>();
  for (const plot of data.plotlines) {
    if (!plot.category) continue;
    const category = findCategory(setup.categories, plot.category);
    if (category) plot.category = category.name;
    else {
      unlisted.add(plot.category);
      delete plot.category;
    }
  }
  for (const name of unlisted) warnings.push(`The category "${name}" is not one of your categories, so its plots are Uncategorized.`);

  pruneReferences(data, warnings);
  provenance.orphans = provenance.orphans.filter(({ key }) => !removedKeys.has(key));
  for (const { key } of provenance.orphans) warnings.push(`Your edit of "${key}" has no matching record. It is kept in your author file.`);
  return { data, provenance, warnings: [...new Set(warnings)], aiPlaces };
}
