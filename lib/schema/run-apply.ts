import type { Author } from "./layers";
import type { Manuscript } from "./manuscript";
import type { BookOutput, ChapterOutput, PlaceProposal, PlacesOutput, RunRequest } from "./run";

type Master = Partial<Manuscript> & { schemaVersion?: number; analysis?: { chapters?: Record<string, object>; [key: string]: unknown } };
type Scene = Manuscript["scenes"][number];
export type RunOutput = { book: BookOutput; chapters: Map<string, ChapterOutput> };

export const placeFields = ["type", "parentId", "conditions", "population"] as const;
export type PlaceField = typeof placeFields[number];

/** Which of a location's type, parent, conditions and population the author chose (or cleared), by location ID. Added locations are the author's entirely. */
export function authorPlaceFields(author: Pick<Author, "overrides" | "map" | "added">) {
  const own = new Map<string, Set<PlaceField>>();
  const mark = (id: string, field: PlaceField) => own.set(id, (own.get(id) ?? new Set()).add(field));
  for (const [key, fields] of Object.entries(author.overrides)) {
    if (key.startsWith("location:")) for (const field of placeFields) if (field in fields) mark(key.slice("location:".length), field);
  }
  for (const entry of author.map?.locations ?? []) for (const field of placeFields) if (entry[field] !== undefined) mark(entry.id, field);
  for (const { id } of author.added.locations) for (const field of placeFields) mark(id, field);
  return own;
}

/**
 * The master's map with proposed types, parents and conditions put on locations it already has, and never over what the author chose.
 * A place known only from scene labels (`labels`, by its place ID) becomes a location named as the label, as the app's own promotion
 * does: same ID, so the scenes that name it stay linked. Places the author made (`own`) stay the author's.
 */
function withProposals(previous: Master, proposals: PlaceProposal[] | undefined, own: Map<string, Set<PlaceField>>, labels: Map<string, string>) {
  if (!proposals?.length || !(previous.map || labels.size)) return undefined;
  type Location = NonNullable<Manuscript["map"]>["locations"][number];
  const byId = new Map(proposals.map((proposal) => [proposal.id, proposal]));
  const apply = (location: Location) => {
    const proposal = byId.get(location.id);
    if (!proposal) return location;
    const changed = { ...location };
    for (const field of placeFields) if (proposal[field] !== undefined && !own.get(location.id)?.has(field)) (changed as Record<string, unknown>)[field] = proposal[field];
    return changed;
  };
  const old = previous.map?.locations ?? [], known = new Set(old.map(({ id }) => id));
  const created = new Map<string, Location>();
  const label = (id: string) => {
    if (!known.has(id) && !created.has(id) && !own.has(id) && labels.has(id)) created.set(id, { id, name: labels.get(id)! });
  };
  for (const { id } of proposals) label(id);
  for (const [id, location] of [...created]) created.set(id, apply(location));
  // What an applied parent or condition points at must exist too.
  for (const location of [...old.map(apply), ...created.values()].filter(({ id }) => byId.has(id))) {
    if (location.parentId) label(location.parentId);
    for (const { to } of location.conditions ?? []) label(to);
  }
  return { ...previous.map, locations: [...old.map(apply), ...created.values()] };
}

/**
 * The master after a places run: proposals as an analysis run's, and the merges and removals as records (`skip` holds the IDs the
 * author turned down). The view applies them, so nothing else in the master changes and each can be undone.
 */
export function buildPlacesAnalysis(previous: Master, { locations, merges, removals }: PlacesOutput, own: Map<string, Set<PlaceField>>,
  labels: Map<string, string>, skip: Set<string> = new Set()) {
  const next: Master & { placeMerges?: Record<string, string>; placeRemovals?: string[] } = { ...previous };
  const map = withProposals(previous, locations, own, labels);
  if (map) next.map = map;
  const merged = Object.fromEntries(merges.filter(({ id }) => !skip.has(id)).map(({ id, into }) => [id, into]));
  const removed = removals.filter(({ id }) => !skip.has(id)).map(({ id }) => id);
  // A place merged earlier into one that is now merged away follows it.
  const earlier = Object.fromEntries(Object.entries(previous.placeMerges ?? {}).map(([id, into]) => [id, merged[into] ?? into]));
  if (Object.keys({ ...earlier, ...merged }).length) next.placeMerges = { ...earlier, ...merged };
  const all = [...new Set([...previous.placeRemovals ?? [], ...removed])];
  if (all.length) next.placeRemovals = all;
  return next;
}

/**
 * Why a location counts as the author's own, by ID: they added, edited, described, merged, removed or brought it back. A places run
 * leaves these alone. What they only placed or pointed at it (see `authorPlaced`) does not block: a merge moves it along.
 */
export function authorTouched(author: Pick<Author, "overrides" | "added" | "placeDetails" | "merged" | "removed" | "restored">) {
  const why = new Map<string, string>();
  const mark = (id: string, reason: string) => why.has(id) || why.set(id, reason);
  const keyed = (key: string) => key.startsWith("location:") ? key.slice("location:".length) : undefined;
  for (const { id } of author.added.locations) mark(id, "the author added it");
  for (const [key, fields] of Object.entries(author.overrides)) {
    const id = keyed(key);
    if (id && Object.keys(fields).length) mark(id, "the author edited it");
  }
  for (const [id, { description }] of Object.entries(author.placeDetails)) if (description) mark(id.replace(/^map-/, ""), "the author described it");
  for (const key of [...Object.keys(author.merged), ...Object.values(author.merged), ...author.removed, ...author.restored]) {
    const id = keyed(key);
    if (id) mark(id, "the author merged, removed or brought it back");
  }
  return why;
}

/** What the author did around a location that a merge or removal carries along: a pin, roads drawn to it, scenes, chapters and characters pointed at it. */
export function authorPlaced(author: Pick<Author, "overrides" | "map" | "characterLocations">) {
  const placed = new Map<string, { pinned: boolean; notes: string[] }>();
  const entry = (id: string) => placed.get(id) ?? placed.set(id, { pinned: false, notes: [] }).get(id)!;
  const note = (id: string, text: string) => { const { notes } = entry(id); if (!notes.includes(text)) notes.push(text); };
  for (const { id } of author.map?.locations ?? []) entry(id).pinned = true;
  for (const feature of author.map?.features ?? []) if (feature.type === "road") for (const id of [feature.fromId, feature.toId]) note(id, "the author drew a road to it");
  for (const fields of Object.values(author.overrides)) {
    for (const field of ["locationId", "primaryLocationId"]) {
      const value = fields[field]?.value;
      if (typeof value === "string") note(value, "the author pointed a scene or chapter at it");
    }
  }
  for (const chapter of Object.values(author.characterLocations)) {
    for (const item of Object.values(chapter)) if (item.status === "at") note(item.locationId, "the author set where a character is");
  }
  return placed;
}

/**
 * The master after a run: rewritten chapters and the whole-book records come from the agent, other
 * chapters are carried forward. `previous` is the master's own JSON, so unknown fields survive.
 */
export function buildAnalysis(previous: Master, request: RunRequest, { book, chapters }: RunOutput, at: string,
  own: Map<string, Set<PlaceField>> = new Map(), labels: Map<string, string> = new Map()) {
  const retired = new Map(book.retired.map((entry) => [entry.id, entry.replacedBy]));
  const written = new Set([...chapters.values()].flatMap((chapter) => chapter.scenes.map(({ id }) => id)));
  const characterIds = new Set(book.characters.map(({ id }) => id));
  const oldChapters = new Map((previous.chapters ?? []).map((chapter) => [chapter.id, chapter]));

  // Carried scenes follow retired characters to their replacements.
  const follow = (id: string) => characterIds.has(id) || !retired.has(id) ? id : retired.get(id);
  function carried(chapterId: string) {
    return (previous.scenes ?? []).filter((scene) => scene.chapterId === chapterId && !written.has(scene.id) && !retired.has(scene.id))
      .map((scene): Scene => {
        const povId = scene.povId ? follow(scene.povId) : undefined;
        const cast = [...new Set((scene.characterIds ?? []).flatMap((id) => follow(id) ?? []))];
        const next = { ...scene, characterIds: cast, povId };
        if (povId === undefined) delete next.povId;
        return next;
      });
  }

  const nextChapters: Manuscript["chapters"] = [];
  const nextScenes: Scene[] = [];
  const records = { ...previous.analysis?.chapters };
  for (const { id, title, textHash, snapshots } of request.chapters) {
    const output = chapters.get(id);
    const old = oldChapters.get(id);
    if (!output) {
      if (old) nextChapters.push(old);
      nextScenes.push(...carried(id));
      continue;
    }
    const { scenes, ...analysed } = output;
    const chapter = { ...old, title, ...analysed } as Manuscript["chapters"][number];
    // What the agent left out is no longer claimed.
    for (const field of ["readingExperience", "mentionedPlaces", "primaryLocationId"] as const) {
      if (analysed[field] === undefined) delete chapter[field];
    }
    delete chapter.sourcePath;
    delete chapter.sourcePaths;
    const sources = snapshots.map(({ source }) => source);
    if (sources.length === 1) chapter.sourcePath = sources[0];
    else if (sources.length) chapter.sourcePaths = sources;
    nextChapters.push(chapter);
    nextScenes.push(...scenes.map(({ id: sceneId, ...scene }) => ({ id: sceneId, chapterId: id, ...scene })));
    records[id] = { textHash, analyzedAt: at, runId: request.id };
  }
  const listed = new Set(request.chapters.map(({ id }) => id));
  for (const chapter of previous.chapters ?? []) {
    if (listed.has(chapter.id)) continue;
    nextChapters.push(chapter);
    nextScenes.push(...carried(chapter.id));
  }

  const { genre, tense, pov, retired: _retired, locations: proposals, placeAliases, glossary, threads, facts, objects, ...lists } = book;
  const next = {
    ...previous,
    schemaVersion: 2 as const,
    lastUpdate: { at },
    book: { genre, tense, pov },
    chapters: nextChapters,
    scenes: nextScenes,
    ...lists,
    glossary,
    analysis: { ...previous.analysis, chapters: records, categoriesHash: request.categoriesHash, runId: request.id },
  };
  const map = withProposals(previous, proposals, own, labels);
  if (map) next.map = map;
  // A run without these lists had none to keep: the check refuses to drop an existing record.
  for (const [name, list] of Object.entries({ threads, facts, objects })) {
    if (list?.length) (next as Record<string, unknown>)[name] = list;
    else delete (next as Record<string, unknown>)[name];
  }
  if (Object.keys(placeAliases).length) next.placeAliases = placeAliases;
  else delete next.placeAliases;
  return next;
}
