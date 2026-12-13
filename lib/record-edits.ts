import "server-only";
import { buildPlaces } from "./places";
import { conditionProblems } from "./schema/conditions";
import type { EditAction } from "./schema/edit-actions";
import { categoryId, type Author, type Setup } from "./schema/layers";
import type { Manuscript } from "./schema/manuscript";
import {
  bookKey, findRecord, recordDefaults, parseKey, readField, recordSchema, records, sameValue, schemas, writeField, type Kind,
} from "./schema/merge";
import { mappedPlaceId, placeKey, uniqueNames } from "./schema/place-names";
import { leadsTo, placeTypes } from "./schema/place-types";
import { isSizedSettlement } from "./schema/settlement";
import { authorTimelineSchema, sceneStoryShape, type AuthorTimeline } from "./schema/story";
import { dayShifts, inDayOrder, orderPeriods } from "./schema/story-time";
import { splitName, titleTerms } from "./schema/titles";

export class ManuscriptEditError extends Error {}

export type Layers = {
  /** The merged view the user was editing. */
  view: Manuscript;
  analysis: Manuscript;
  /** The files' own JSON, changed in place so unknown fields survive. */
  setup: Setup;
  author: Author;
};

type Values = Record<string, unknown>;
type Raw = { id: string } & Values;

const editable: Record<Kind | "book", string[]> = {
  book: ["genre", "tense", "pov"],
  chapter: ["summary", "mentionedPlaces", "primaryLocationId", "readingExperience.tension", "readingExperience.pace"],
  scene: ["title", "povId", "characterIds", "time", "place", "locationId", "goal", "change", "readerNote", "excerpt",
    ...Object.keys(sceneStoryShape)],
  character: ["title", "name", "aliases", "role", "startingSituation", "goal", "pressure", "latestState"],
  location: ["name", "aliases", "type", "parentId", "conditions", "population"],
  glossary: ["term", "definition", "aliases", "details", "visibleFromChapterId"],
  plot: ["title", "category", "characterIds"],
  act: ["title"],
  connection: ["summary"],
  thread: ["title", "setup", "openedSceneId", "status", "closedSceneId", "payoff"],
  fact: ["fact", "readerSceneId"],
  object: ["name", "description"],
};
const itemFields: Partial<Record<Kind | "book", string>> = { character: "turningPoints.", plot: "beats.", fact: "knows.", object: "events." };
const listFields = new Set(["aliases", "mentionedPlaces", "characterIds"]);
/** Fields where nothing is better left out than kept empty. */
const clearable = new Set(["aliases", "mentionedPlaces", "primaryLocationId", "povId", "time", "place", "locationId", "excerpt",
  "details", "visibleFromChapterId", "category", "genre", "tense", "pov", ...Object.keys(sceneStoryShape),
  "setup", "closedSceneId", "payoff", "readerSceneId", "type", "parentId", "conditions", "population"]);
const addedLists = { character: "characters", location: "locations", glossary: "glossary", plot: "plotlines",
  thread: "threads", fact: "facts", object: "objects" } as const;
type Addable = keyof typeof addedLists;
const gone = "That record is no longer in the project.";

/** Gives the author file's own JSON every list the edits write to. */
function prepare(author: Author) {
  author.overrides ??= {};
  author.added ??= {} as Author["added"];
  for (const list of Object.values(addedLists)) author.added[list] ??= [];
  author.removed ??= [];
  author.merged ??= {};
  author.restored ??= [];
  author.placeDetails ??= {};
  author.timeline = authorTimelineSchema.parse(author.timeline ?? {});
}

function text(input: unknown) {
  return typeof input === "string" ? input.replace(/\r\n?/g, "\n").trim() : input;
}

/** A place's conditions as the form sent them: numbers read, empty parts left out. An empty list clears them. */
function normalizeConditions(input: unknown) {
  if (!Array.isArray(input)) throw new ManuscriptEditError("Enter a list of conditions.");
  const number = (value: unknown, what: string) => {
    if (value === undefined || value === null || value === "") return undefined;
    const read = Number(value);
    if (!Number.isFinite(read) || read < 0 || read > 100000) throw new ManuscriptEditError(`${what} must be a number from 0 up.`);
    return read;
  };
  const list = input.map((entry: Values) => {
    const { to, distance, direction, relation, quote } = entry ?? {};
    const min = number(distance && (distance as Values).min, "The minimum distance"), max = number(distance && (distance as Values).max, "The maximum distance");
    const unit = distance && (distance as Values).unit, mode = distance && (distance as Values).mode;
    return {
      to: text(to),
      ...(min !== undefined || max !== undefined ? { distance: { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), unit, ...(mode ? { mode } : {}) } } : {}),
      ...(direction ? { direction } : {}), ...(relation ? { relation } : {}), ...(text(quote) ? { quote: text(quote) } : {}),
    };
  });
  return list.length ? list : null;
}

/** What a form sent, as the record stores it. */
function normalize(kind: Kind | "book", field: string, input: unknown): unknown {
  if (input === null || input === undefined) return null;
  if (field === "conditions") return normalizeConditions(input);
  if (field === "population") return input === "" ? null : Number(input);
  if (listFields.has(field)) {
    if (!Array.isArray(input)) throw new ManuscriptEditError(`Enter a list for ${field}.`);
    const list = [...new Set(input.map(text).filter((entry) => typeof entry === "string" && entry))];
    return list.length || (kind === "scene" && field === "characterIds") ? list : null;
  }
  if (typeof input === "object") {
    const entries = Object.entries(input).map(([name, value]) => [name, text(value)]);
    // Parts of a "who knows" or object entry that are left empty are not stored.
    return Object.fromEntries(field.startsWith("knows.") || field.startsWith("events.") ? entries.filter(([, value]) => value !== "") : entries);
  }
  const value = text(input);
  if (field === "storyDay" && value !== "") {
    const day = Number(value);
    if (!Number.isInteger(day)) throw new ManuscriptEditError("Story day is a whole number.");
    return day;
  }
  if (field === "approximate" && value !== "") return value === true || value === "yes";
  if (field === "storyOrder" && value !== "") {
    const order = Number(value);
    if (!Number.isFinite(order)) throw new ManuscriptEditError("Story order is a number.");
    return order;
  }
  // A plot's or thread's title is its name; a character's is optional.
  return value === "" && (clearable.has(field) || (kind === "character" && field === "title")) ? null : value;
}

function checkReferences({ view, setup }: Layers, field: string, value: unknown) {
  if (value === null) return;
  const known = (ids: unknown, list: { id: string }[], message: string) => {
    const all = new Set(list.map(({ id }) => id));
    if ((Array.isArray(ids) ? ids : [ids]).some((id) => !all.has(id as string))) throw new ManuscriptEditError(message);
  };
  const [list, item] = field.split(/\.(.*)/);
  if (list === "knows") {
    known(item, view.characters, "That character is no longer in the project.");
    const { sceneId } = value as Values;
    if (sceneId) known(sceneId, view.scenes, "That scene is no longer in the project.");
  }
  if (list === "events") {
    const { holderId, state } = value as Values;
    if (holderId) known(holderId, view.characters, "That character is no longer in the project.");
    if (!holderId && !state) throw new ManuscriptEditError("Say who holds it or what state it is in.");
  }
  if (["openedSceneId", "closedSceneId", "readerSceneId"].includes(field)) known(value, view.scenes, "That scene is no longer in the project.");
  if (field === "povId" || field === "characterIds") known(value, view.characters, "One of the characters is no longer in the project.");
  if (field === "locationId" || field === "primaryLocationId") known(value, view.map?.locations ?? [], "That location is no longer in the project.");
  if (field === "visibleFromChapterId") known(value, view.chapters, "That chapter is no longer in the project.");
  if (field === "category") known(value, setup.categories ?? [], "That category is not one of yours. Add it in Project settings.");
  const scene = /^(turningPoints|beats|events)\.(.+)$/.exec(field)?.[2];
  if (scene) known(scene, view.scenes, "That scene is no longer in the project.");
}

/** The location behind a place page, made one if the place so far only comes from scene labels. */
function locationFor(layers: Layers, placeId: string) {
  const { view, author } = layers;
  const place = buildPlaces(view).places.get(placeId);
  if (!place) throw new ManuscriptEditError("This place is no longer in the project.");
  if (place.mapLocationId) return place.mapLocationId;
  const location = { id: place.id, name: place.name };
  author.added.locations.push(location);
  (view.map ??= { locations: [] }).locations.push({ ...location });
  return place.id;
}

/** The location a form's "Inside" choice (a place page ID) stands for; a place of scene labels becomes one. */
function parentLocation(layers: Layers, placeId: unknown) {
  if (!buildPlaces(layers.view).places.has(String(placeId))) throw new ManuscriptEditError("That place is no longer in the project.");
  return locationFor(layers, String(placeId));
}

/** A place's type must be one of the list, and it must lie inside another place, never within itself. */
function checkPlaceField({ view }: Layers, field: string, value: unknown, self?: string) {
  if (value === null) return;
  if (field === "population" && !isSizedSettlement(view.map?.locations.find(({ id }) => id === self)?.type)) {
    throw new ManuscriptEditError("Set the place's type to city, town, port or village before estimating population.");
  }
  if (field === "type" && !placeTypes.includes(value as typeof placeTypes[number])) throw new ManuscriptEditError("Choose a type from the list.");
  if (field === "conditions") {
    const problem = conditionProblems(self ?? "", value, new Set((view.map?.locations ?? []).map(({ id }) => id)))[0];
    if (problem) throw new ManuscriptEditError(problem);
    return;
  }
  if (field !== "parentId") return;
  const locations = view.map?.locations ?? [];
  if (!locations.some(({ id }) => id === value)) throw new ManuscriptEditError("That place is no longer in the project.");
  const parents = new Map(locations.map(({ id, parentId }) => [id, parentId]));
  if (self !== undefined && leadsTo(parents, value as string, self)) {
    throw new ManuscriptEditError("A place cannot lie inside itself or inside a place within it.");
  }
}

/** "place:..." keys name the location they stand for. */
function resolve(layers: Layers, key: string) {
  return key.startsWith("place:") ? `location:${locationFor(layers, key.slice(6))}` : key;
}

function checkPlaceName({ view }: Layers, name: string, except?: string) {
  const wanted = placeKey(name);
  const taken = [...buildPlaces(view).places.values()]
    .some((place) => place.id !== except && placeKey(place.name) === wanted);
  if (taken) throw new ManuscriptEditError("Another location has that name. Merge them instead.");
}

export function setPlaceDescription(layers: Layers, id: string, description: string, visibleFromChapterId?: string) {
  const { view, analysis, author } = layers;
  author.placeDetails ??= {};
  if (!buildPlaces(view).places.has(id)) throw new ManuscriptEditError("This place is no longer in the project.");
  if (visibleFromChapterId && !view.chapters.some((chapter) => chapter.id === visibleFromChapterId)) {
    throw new ManuscriptEditError("The selected chapter is no longer in the project.");
  }
  if (description) {
    // A described place stays, even if the AI later words its scene labels differently.
    prepare(author);
    locationFor(layers, id);
    author.placeDetails[id] = { description, visibleFromChapterId };
  }
  // An empty entry keeps an AI description from coming back.
  else if (analysis.placeDetails?.[id]) author.placeDetails[id] = { description: "" };
  else delete author.placeDetails[id];
}

/** The author's own copy of a record, edited directly: there is no AI value behind it. */
function ownRecord({ author }: Layers, key: string): Raw | undefined {
  const target = parseKey(key);
  if (!target || !Object.hasOwn(addedLists, target.kind)) return;
  // A location made from a scene label keeps its first name underneath, so a rename can be undone.
  if (target.kind === "location" && !target.id.startsWith("a-")) return;
  return author.added[addedLists[target.kind as Addable]].find(({ id }) => id === target.id) as Raw | undefined;
}

/** The location as stored before overrides. */
function storedLocation({ view, author }: Layers, id: string): Raw {
  const stored = author.added.locations.find((entry) => entry.id === id) ?? author.map?.locations.find((entry) => entry.id === id);
  if (stored) return stored as Raw;
  const current = view.map!.locations.find((entry) => entry.id === id)!;
  const copy = { ...current };
  (author.map ??= { locations: [] }).locations.push(copy);
  return copy;
}

function replace(target: object, next: object) {
  for (const name of Object.keys(target)) if (!(name in next)) delete (target as Values)[name];
  Object.assign(target, next);
}

function dropOverride({ author }: Layers, key: string, field: string) {
  const fields = author.overrides[key];
  if (!fields) return;
  delete fields[field];
  if (!Object.keys(fields).length) delete author.overrides[key];
}

/**
 * Before a character's title changes: a title still sitting in the stored name is taken out of it, so that
 * a cleared or corrected title stays as the author left it.
 */
function separateTitle(layers: Layers, key: string, field: string, changed: Values) {
  const terms = titleTerms(layers.view.glossary);
  const own = ownRecord(layers, key);
  if (own) {
    if ((field === "title" || field === "name") && !Object.hasOwn(own, "title")) Object.assign(own, splitName(String(own.name), terms));
    return;
  }
  const edit = layers.author.overrides[key]?.name;
  if (field !== "title" || Object.hasOwn(changed, "name") || typeof edit?.value !== "string") return;
  const written = splitName(edit.value, terms);
  if (!written.title) return;
  if (written.name === findRecord(layers.analysis, key)?.name) dropOverride(layers, key, "name");
  else edit.value = written.name;
}

function setValues(layers: Layers, requested: string, values: Values) {
  const { view, analysis, author } = layers;
  let key = requested;
  let fields = values;
  if (requested.startsWith("place:")) {
    const placeId = requested.slice(6);
    const { description, visibleFromChapterId, ...rest } = values;
    if (description !== undefined || visibleFromChapterId !== undefined) {
      const current = view.placeDetails?.[placeId];
      const words = description === undefined ? current?.description : text(description);
      const from = visibleFromChapterId === undefined ? current?.visibleFromChapterId : text(visibleFromChapterId);
      setPlaceDescription(layers, placeId, typeof words === "string" ? words : "", (from as string) || undefined);
    }
    fields = rest;
    if (!Object.keys(fields).length) return;
    key = resolve(layers, requested);
    // The form names the parent by its place page.
    if (typeof fields.parentId === "string" && fields.parentId.trim()) fields = { ...fields, parentId: parentLocation(layers, fields.parentId.trim()) };
    // So do the places a condition is measured from.
    if (Array.isArray(fields.conditions)) {
      fields = { ...fields, conditions: fields.conditions.map((entry: Values) => typeof entry?.to === "string" && entry.to.trim() ? { ...entry, to: parentLocation(layers, entry.to.trim()) } : entry) };
    }
  }

  if (key === bookKey) view.book ??= {};
  const record = findRecord(view, key);
  const schema = recordSchema(key);
  if (!record || !schema) throw new ManuscriptEditError(gone);
  const kind = key === bookKey ? "book" : parseKey(key)!.kind;

  if (kind === "scene" && fields.storyDay && fields.storyPeriod) {
    throw new ManuscriptEditError("Give a story day or a period before the story, not both.");
  }

  for (const [field, input] of Object.entries(fields)) {
    const items = itemFields[kind];
    if (!editable[kind].includes(field) && !(items && field.startsWith(items))) {
      throw new ManuscriptEditError(`${field} cannot be edited.`);
    }
    let value = normalize(kind, field, input);
    checkReferences(layers, field, value);
    if (kind === "location") checkPlaceField(layers, field, value, parseKey(key)!.id);
    if (field.startsWith("readingExperience.") && value) {
      const scenes = (readField(record, field) as { sceneIds?: string[] } | undefined)?.sceneIds;
      const { score, reason } = value as Values;
      value = { score: Number(score), reason, ...(scenes ? { sceneIds: scenes } : {}) };
    }
    const next = writeField(record, field, value);
    const checked = schema.safeParse(next);
    if (!checked.success) {
      throw new ManuscriptEditError(field.startsWith("beats.") && value === null
        ? "A plotline needs at least one beat. Remove the plotline instead."
        : `Check ${field.split(".")[0]}: it cannot be empty or is not valid.`);
    }

    if (kind === "location" && field === "name") {
      const id = parseKey(key)!.id;
      checkPlaceName(layers, value as string, mappedPlaceId(id));
      const stored = storedLocation(layers, id);
      stored.formerNames = uniqueNames([...(stored.formerNames as string[] | undefined) ?? [], String(record.name)]);
    }

    if (kind === "character") separateTitle(layers, key, field, fields);
    const own = ownRecord(layers, key);
    if (own) {
      replace(own, writeField(own, field, value));
      dropOverride(layers, key, field);
    } else {
      const base = kind === "location" && field !== "population" ? storedLocation(layers, parseKey(key)!.id) : findRecord(analysis, key);
      const aiWas = readField(base, field);
      const shown = kind === "scene" ? underTimeline(layers, parseKey(key)!.id, field, aiWas) : aiWas;
      // Setting the AI's own value back is a revert, unless a merge would then add to it again.
      if (sameValue(value, shown) && !Object.values(author.merged).includes(key)) dropOverride(layers, key, field);
      else author.overrides[key] = { ...author.overrides[key], [field]: { value, aiWas: aiWas ?? null } };
    }
    replace(record, next);
    // A day takes the place of a period and the other way round.
    const other = field === "storyDay" ? "storyPeriod" : field === "storyPeriod" ? "storyDay" : undefined;
    if (kind === "scene" && other && value !== null) {
      dropOverride(layers, key, other);
      delete record[other];
    }
  }
}

function newId(kind: Addable, name: string, layers: Layers) {
  const taken = [...records(layers.view, kind), ...records(layers.analysis, kind), ...layers.author.added[addedLists[kind]]]
    .map(({ id }) => id);
  const used = taken.filter((id) => id.startsWith("a-")).map((id) => id.slice(2));
  return `a-${categoryId(name, used, kind)}`;
}

function addRecord(layers: Layers, kind: Addable, values: Values) {
  const { view, author } = layers;
  const given = Object.fromEntries(Object.entries(values).map(([field, value]) => [field, normalize(kind, field, value)])
    .filter(([, value]) => value !== null && value !== "")) as Values;
  const nameField = kind === "glossary" ? "term" : kind === "plot" || kind === "thread" ? "title" : kind === "fact" ? "fact" : "name";
  const name = given[nameField];
  if (typeof name !== "string") throw new ManuscriptEditError(`Enter a ${nameField}.`);
  const id = newId(kind, name, layers);
  let record: Raw;
  if (kind === "location") {
    checkPlaceName(layers, name);
    const { type } = given;
    checkPlaceField(layers, "type", type ?? null);
    const parentId = given.parentId ? parentLocation(layers, given.parentId) : undefined;
    record = { id, name, ...(given.aliases ? { aliases: given.aliases } : {}), ...(type ? { type } : {}), ...(parentId ? { parentId } : {}) };
  } else if (kind === "plot") {
    const { sceneId, summary, category, characterIds } = given;
    checkReferences(layers, "category", category ?? null);
    checkReferences(layers, "characterIds", characterIds ?? null);
    if (!view.scenes.some((scene) => scene.id === sceneId)) throw new ManuscriptEditError("Choose the scene where the plotline starts.");
    record = { id, title: name, ...(category ? { category } : {}), ...(characterIds ? { characterIds } : {}),
      beats: [{ sceneId, kind: "start", summary: summary ?? name }] };
  } else {
    const fields = editable[kind].filter((field) => given[field] !== undefined);
    for (const field of fields) checkReferences(layers, field, given[field]);
    record = { ...recordDefaults[kind], ...Object.fromEntries(fields.map((field) => [field, given[field]])), id };
  }
  if (!schemas[kind].safeParse(record).success) {
    throw new ManuscriptEditError(kind === "glossary" ? "Enter a term and its definition."
      : kind === "thread" ? "Enter a title and choose the scene that sets it up." : "Check the values and try again.");
  }
  author.added[addedLists[kind]].push(record);
  if (kind !== "location") return id;
  (view.map ??= { locations: [] }).locations.push(record as unknown as NonNullable<Manuscript["map"]>["locations"][number]);
  const placeId = mappedPlaceId(id);
  if (given.description) setPlaceDescription(layers, placeId, given.description as string, given.visibleFromChapterId as string);
  return placeId;
}

const mergeable: Kind[] = ["character", "location", "glossary"];

function mergeRecords(layers: Layers, requestedFrom: string, requestedInto: string) {
  const from = resolve(layers, requestedFrom);
  const into = resolve(layers, requestedInto);
  const [source, target] = [parseKey(from), parseKey(into)];
  if (!source || !target || source.kind !== target.kind || !mergeable.includes(source.kind) || from === into) {
    throw new ManuscriptEditError("Choose another record of the same kind to merge into.");
  }
  if (!findRecord(layers.view, from) || !findRecord(layers.view, into)) throw new ManuscriptEditError(gone);
  layers.author.merged[from] = into;
  return source.kind === "location" ? mappedPlaceId(target.id) : target.id;
}

/** Moves an edit whose record is gone onto another record of the same kind. */
function reassign(layers: Layers, key: string, to: string) {
  const { view, analysis, author } = layers;
  if (key.startsWith("description:")) {
    const moved = author.placeDetails[key.slice("description:".length)];
    if (!moved || !to.startsWith("place:")) throw new ManuscriptEditError(gone);
    const placeId = to.slice(6);
    const kept = view.placeDetails?.[placeId];
    const description = kept && kept.description !== moved.description ? `${kept.description}\n\n${moved.description}` : moved.description;
    setPlaceDescription(layers, placeId, description, moved.visibleFromChapterId && view.chapters.some(({ id }) => id === moved.visibleFromChapterId)
      ? moved.visibleFromChapterId : undefined);
    delete author.placeDetails[key.slice("description:".length)];
    return;
  }
  const [source, target] = [parseKey(key), parseKey(to)];
  const edits = author.overrides[key];
  const record = findRecord(view, to);
  if (!edits || !source || !target || source.kind !== target.kind || !record) {
    throw new ManuscriptEditError("Choose a record of the same kind.");
  }
  for (const [field, { value }] of Object.entries(edits)) {
    if (!recordSchema(to)!.safeParse(writeField(record, field, value)).success) {
      throw new ManuscriptEditError(`The edit of ${field} does not fit that record.`);
    }
    author.overrides[to] = { ...author.overrides[to], [field]: { value, aiWas: readField(findRecord(analysis, to), field) ?? null } };
  }
  delete author.overrides[key];
}

function discard({ author }: Layers, key: string) {
  if (key.startsWith("description:")) delete author.placeDetails[key.slice("description:".length)];
  else {
    delete author.overrides[key];
    const target = parseKey(key);
    if (target?.kind === "chapter") delete author.characterLocations?.[target.id];
  }
}

function shiftsFor({ analysis, author }: Layers) {
  const hidden = new Set(author.removed);
  return dayShifts(analysis.scenes.filter(({ id }) => !hidden.has(`scene:${id}`)), author.timeline ?? {},
    (id) => typeof author.overrides[`scene:${id}`]?.storyDay?.value === "number");
}

/** An AI value of a scene as the author's Day 1, gaps and period names show it. */
function underTimeline(layers: Layers, sceneId: string, field: string, raw: unknown) {
  if (field === "storyDay" && typeof raw === "number") return raw + (shiftsFor(layers).shifts.get(sceneId) ?? 0);
  const names = layers.author.timeline?.periodNames ?? {};
  return field === "storyPeriod" && typeof raw === "string" && Object.hasOwn(names, raw) ? names[raw] : raw;
}

/** Moves the days the author gave to single scenes along with the rest. */
function movePins({ author }: Layers, by: number, includes: (sceneId: string) => boolean = () => true) {
  if (!by) return;
  for (const [key, fields] of Object.entries(author.overrides)) {
    const day = fields.storyDay;
    if (!key.startsWith("scene:") || typeof day?.value !== "number" || !includes(key.slice("scene:".length))) continue;
    day.value += by;
  }
}

function setDayOne(layers: Layers, sceneId: string | null) {
  const timeline = layers.author.timeline;
  const { base } = shiftsFor(layers);
  if (sceneId === null) {
    movePins(layers, base);
    delete timeline.dayOne;
    return;
  }
  const day = layers.view.scenes.find(({ id }) => id === sceneId)?.storyDay;
  if (day === undefined) throw new ManuscriptEditError("Give the scene a story day first.");
  movePins(layers, 1 - day);
  timeline.dayOne = { sceneId, base: base + day - 1 };
}

/** The scenes with a day as the author sees them, earliest first. */
function viewDays({ view }: Layers) {
  return inDayOrder(view.chapters.flatMap(({ id }) => view.scenes.filter((scene) => scene.chapterId === id)));
}

function setGap(layers: Layers, sceneId: string, days: number | null) {
  const timeline: AuthorTimeline = layers.author.timeline;
  const seen = viewDays(layers);
  const at = seen.findIndex(({ id }) => id === sceneId);
  const stored = Object.hasOwn(timeline.gaps, sceneId) ? timeline.gaps[sceneId] : undefined;
  if (at < 1 && (days !== null || !stored)) throw new ManuscriptEditError("There is no earlier day to count from.");
  const { shifts, days: ai } = shiftsFor(layers);
  const position = ai.findIndex(({ id }) => id === sceneId);
  const earlier = ai.slice(0, Math.max(0, position));
  const from = earlier.find(({ id }) => id === stored?.after) ?? earlier.at(-1);
  const own = ai[position];
  // What the AI has between the two, and what shows now.
  const natural = own && from ? own.storyDay! - from.storyDay! : undefined;
  const now = own && from ? natural! + shifts.get(own.id)! - shifts.get(from.id)! : undefined;
  const by = days !== null ? days - (seen[at].storyDay! - seen[at - 1].storyDay!)
    : natural !== undefined && now !== undefined ? natural - now : 0;
  if (days === null || (from && natural !== undefined && now! + by === natural)) delete timeline.gaps[sceneId];
  else if (from) timeline.gaps[sceneId] = { after: from.id, days: now! + by };
  const later = new Set(seen.slice(Math.max(0, at)).map(({ id }) => id));
  // A scene only you dated has nothing of the AI's to move: its own day does.
  if (!own && at >= 0 && days !== null && !layers.author.overrides[`scene:${sceneId}`]?.storyDay) {
    throw new ManuscriptEditError("Give the scene a story day first.");
  }
  if (at < 0) return;
  // When Day 1 is on or after this scene it stays Day 1, so the earlier scenes are the ones that move.
  const anchor = timeline.dayOne?.sceneId;
  const holds = anchor && later.has(anchor) && ai.some(({ id }) => id === anchor)
    && typeof layers.author.overrides[`scene:${anchor}`]?.storyDay?.value !== "number";
  if (holds) movePins(layers, -by, (id) => !later.has(id));
  else movePins(layers, by, (id) => later.has(id));
}

function renamePeriod(layers: Layers, from: string, to: string) {
  const { analysis, author } = layers;
  const timeline: AuthorTimeline = author.timeline;
  if (!layers.view.scenes.some((scene) => scene.storyPeriod === from)) throw new ManuscriptEditError("That period is no longer in the project.");
  const names = timeline.periodNames;
  const sources = Object.keys(names).filter((name) => names[name] === from);
  if (!Object.hasOwn(names, from) && analysis.scenes.some((scene) => scene.storyPeriod === from)) sources.push(from);
  for (const source of sources) {
    if (source === to) delete names[source];
    else names[source] = to;
  }
  for (const fields of Object.values(author.overrides)) if (fields.storyPeriod?.value === from) fields.storyPeriod.value = to;
  timeline.periodOrder = [...new Set(timeline.periodOrder.map((name) => name === from ? to : name))];
}

function movePeriod({ view, author }: Layers, name: string, earlier: boolean) {
  const order = orderPeriods(view.scenes, author.timeline.periodOrder);
  const at = order.indexOf(name);
  const to = at + (earlier ? -1 : 1);
  if (at < 0 || to < 0 || to >= order.length) throw new ManuscriptEditError("That period cannot move further.");
  [order[at], order[to]] = [order[to], order[at]];
  author.timeline.periodOrder = order;
}

/** Whether a places run merged or removed this place, which the author can undo. */
function aiDecided(analysis: Manuscript, key: string, kind: "merges" | "removals") {
  const id = key.startsWith("location:") ? key.slice("location:".length) : undefined;
  return id !== undefined && (kind === "merges" ? Object.hasOwn(analysis.placeMerges ?? {}, id) : (analysis.placeRemovals ?? []).includes(id));
}

/** Undoes the AI's merge or removal of a place. The AI's record stays; the view skips it. */
function bringBack(author: Author, key: string) {
  if (!author.restored.includes(key)) author.restored.push(key);
}

/** Records one editing action in the author file. Returns the ID of the page to show, if it changed. */
export function applyRecordEdit(layers: Layers, action: EditAction): string | undefined {
  prepare(layers.author);
  const { author, analysis } = layers;
  if (action.type === "set") setValues(layers, action.key, action.values);
  else if (action.type === "add") return addRecord(layers, action.kind, action.values);
  else if (action.type === "revert") {
    if (action.key.startsWith("place:") && action.field === "description") delete author.placeDetails[action.key.slice(6)];
    else dropOverride(layers, resolve(layers, action.key), action.field);
  } else if (action.type === "keep") {
    const edit = author.overrides[action.key]?.[action.field];
    if (!edit) throw new ManuscriptEditError(gone);
    edit.aiWas = readField(findRecord(analysis, action.key), action.field) ?? null;
  } else if (action.type === "remove") {
    const key = resolve(layers, action.key);
    if (!findRecord(layers.view, key)) throw new ManuscriptEditError(gone);
    if (!author.removed.includes(key)) author.removed.push(key);
  } else if (action.type === "restore") {
    author.removed = author.removed.filter((key) => key !== action.key);
    if (aiDecided(analysis, action.key, "removals")) bringBack(author, action.key);
  } else if (action.type === "merge") return mergeRecords(layers, action.key, action.into);
  else if (action.type === "unmerge") {
    delete author.merged[action.key];
    if (aiDecided(analysis, action.key, "merges")) bringBack(author, action.key);
  }
  else if (action.type === "useAi") {
    const target = parseKey(action.key);
    if (!target || !Object.hasOwn(addedLists, target.kind) || !findRecord(analysis, action.key)) {
      throw new ManuscriptEditError("The AI has no version of this record.");
    }
    const list = addedLists[target.kind as Addable];
    author.added[list] = author.added[list].filter(({ id }) => id !== target.id);
    delete author.overrides[action.key];
  } else if (action.type === "reassign") reassign(layers, action.key, action.to);
  else if (action.type === "dayOne") setDayOne(layers, action.sceneId);
  else if (action.type === "gap") setGap(layers, action.sceneId, action.days);
  else if (action.type === "renamePeriod") renamePeriod(layers, action.from, action.to);
  else if (action.type === "movePeriod") movePeriod(layers, action.name, action.earlier);
  else discard(layers, action.key);
}

/** Place descriptions whose place no longer exists. */
export function orphanedDescriptions(data: Manuscript, author: Author) {
  const places = buildPlaces(data).places;
  const dropped = new Set([...author.removed, ...Object.keys(author.merged)]
    .flatMap((key) => key.startsWith("location:") ? [mappedPlaceId(key.slice(9))] : []));
  return Object.entries(author.placeDetails)
    .filter(([id, { description }]) => description && !places.has(id) && !dropped.has(id))
    .map(([id, { description }]) => ({ id, description }));
}
