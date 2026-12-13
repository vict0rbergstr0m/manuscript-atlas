import { z } from "zod";
import { characterLocationsSchema, mapSchema, placeDescriptionSchema } from "./map";
import { checkPlotlines, plotConnectionSchema, plotlineSchema, recordId } from "./plotlines";
import { factSchema, objectSchema, sceneStoryShape, threadSchema } from "./story";
import { conditionProblems } from "./conditions";
import { brokenParents } from "./place-types";

const readingScore = z.object({
  score: z.number().int().min(1).max(5),
  reason: z.string().trim().min(1),
  sceneIds: z.array(recordId).optional(),
});

/** What the AI read the book to be. The author can override each of these. */
export const bookFactsSchema = z.object({
  genre: z.string().trim().min(1).optional(),
  tense: z.string().trim().min(1).optional(),
  pov: z.string().trim().min(1).optional(),
});

export const manuscriptSchema = z.object({
  title: z.string().trim().min(1),
  lastUpdate: z.object({
    at: z.iso.datetime({ offset: true }),
    git: z.object({
      hash: z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
      message: z.string(),
      workingTreeDirty: z.boolean(),
      fullCoverage: z.boolean(),
    }).optional(),
  }).optional(),
  sample: z.boolean().optional(),
  book: bookFactsSchema.optional(),
  map: mapSchema.optional(),
  /** Names of places the author removed, so scene labels do not bring them back. Set by the merge. */
  hiddenPlaces: z.array(z.string()).optional(),
  /** Places a places run found to be one place: duplicate to the one that remains. Applied by the merge, so the author can undo each. */
  placeMerges: z.record(recordId, recordId).optional(),
  /** Places a places run found not to be places. Applied by the merge, so the author can bring each back. */
  placeRemovals: z.array(recordId).optional(),
  placeAliases: z.record(z.string().trim().min(1), z.array(z.string().trim().min(1))).optional(),
  placeDetails: z.record(recordId, placeDescriptionSchema.extend({ description: z.string().trim().min(1) })).optional(),
  glossary: z.array(z.object({
    id: recordId,
    term: z.string().trim().min(1),
    definition: z.string().trim().min(1),
    aliases: z.array(z.string().trim().min(1)).optional(),
    details: z.string().trim().min(1).optional(),
    visibleFromChapterId: recordId.optional(),
  })).optional(),
  plotlines: z.array(plotlineSchema).default([]),
  plotConnections: z.array(plotConnectionSchema).default([]),
  acts: z.array(z.object({
    id: recordId,
    title: z.string().trim().min(1),
    startChapterId: recordId,
    endChapterId: recordId,
  })).default([]),
  chapters: z.array(z.object({
    id: recordId,
    title: z.string().trim().min(1),
    summary: z.string(),
    wordCount: z.number().int().nonnegative().optional(),
    sourcePath: z.string().min(1).optional(),
    sourcePaths: z.array(z.string().min(1)).min(1).optional(),
    primaryLocationId: recordId.optional(),
    mentionedPlaces: z.array(z.string().trim().min(1)).optional(),
    characterLocations: characterLocationsSchema.optional(),
    readingExperience: z.object({ tension: readingScore.optional(), pace: readingScore.optional() }).optional(),
  })),
  scenes: z.array(z.object({
    id: recordId,
    chapterId: recordId,
    title: z.string().trim().min(1),
    povId: z.string().optional(),
    characterIds: z.array(recordId),
    time: z.string().optional(),
    place: z.string().optional(),
    locationId: recordId.optional(),
    goal: z.string(),
    change: z.string(),
    readerNote: z.string(),
    excerpt: z.string().optional(),
    /** The exact opening words of the scene in the chapter text. */
    startQuote: z.string().optional(),
    ...sceneStoryShape,
  })),
  characters: z.array(z.object({
    id: recordId,
    /** Without the title. */
    name: z.string().trim().min(1),
    title: z.string().trim().min(1).optional(),
    aliases: z.array(z.string().trim().min(1)).optional(),
    role: z.string(),
    startingSituation: z.string(),
    goal: z.string(),
    pressure: z.string(),
    latestState: z.string(),
    turningPoints: z.array(z.object({ sceneId: recordId, description: z.string() })),
  })),
  threads: z.array(threadSchema).optional(),
  facts: z.array(factSchema).optional(),
  objects: z.array(objectSchema).optional(),
});

/**
 * `looks` and `periodOrder` come only from the author's file, so they are not part of what the AI or a
 * master can write.
 */
export type Manuscript = z.infer<typeof manuscriptSchema> & { looks?: Record<string, { color?: string; portrait?: string }>; periodOrder?: string[] };
export type ManuscriptIssue = { path?: string; message: string };
export type ManuscriptValidation =
  | { data: Manuscript; issues?: undefined }
  | { data?: undefined; issues: ManuscriptIssue[] };

/** Reports every shape issue, or, once the shape is valid, every broken reference. */
export function validateManuscript(input: unknown): ManuscriptValidation {
  const result = manuscriptSchema.safeParse(input);
  if (!result.success) {
    return { issues: result.error.issues.map(({ path, message }) => ({ path: path.join("."), message })) };
  }
  const errors = checkLinks(result.data);
  return errors.length ? { issues: errors.map((message) => ({ message })) } : { data: result.data };
}

export function scenesInChapter(scenes: Manuscript["scenes"], chapterId: string) {
  return scenes.filter((scene) => scene.chapterId === chapterId);
}

/** Story records point only at scenes and characters that exist. */
function checkStory({ scenes, characters, threads = [], facts = [], objects = [] }: Manuscript) {
  const errors: string[] = [];
  const sceneIds = new Set(scenes.map(({ id }) => id));
  const characterIds = new Set(characters.map(({ id }) => id));
  const scene = (id: string | undefined) => id === undefined || sceneIds.has(id);
  const character = (id: string | undefined) => id === undefined || characterIds.has(id);
  for (const list of [threads, facts, objects]) {
    if (new Set(list.map(({ id }) => id)).size !== list.length) errors.push("Thread, fact, and object IDs must be unique within their lists.");
  }
  for (const thread of threads) {
    if (!scene(thread.openedSceneId) || !scene(thread.closedSceneId)) errors.push(`Thread "${thread.title}" references an unknown scene.`);
  }
  for (const { fact, readerSceneId, knows } of facts) {
    if (!scene(readerSceneId) || knows.some((entry) => !scene(entry.sceneId) || !character(entry.characterId))) {
      errors.push(`The fact "${fact}" references an unknown scene or character.`);
    }
  }
  for (const { name, events } of objects) {
    if (events.some((event) => !scene(event.sceneId) || !character(event.holderId))) {
      errors.push(`Object "${name}" references an unknown scene or character.`);
    }
  }
  return errors;
}

function checkLinks(data: Manuscript) {
  const { chapters, scenes, characters, plotlines, plotConnections, map, acts, glossary } = data;
  const errors: string[] = [];
  const chapterOrder = new Map(chapters.map(({ id }, index) => [id, index]));
  if (glossary && new Set(glossary.map(({ id }) => id)).size !== glossary.length) errors.push("Glossary IDs must be unique.");
  if (glossary?.some(({ visibleFromChapterId }) => visibleFromChapterId && !chapterOrder.has(visibleFromChapterId))) {
    errors.push("A glossary entry references an unknown reveal chapter.");
  }
  const sceneIds = new Set(scenes.map(({ id }) => id));
  const sceneChapters = new Map(scenes.map(({ id, chapterId }) => [id, chapterId]));
  const characterIds = new Set(characters.map(({ id }) => id));

  if (chapterOrder.size !== chapters.length || sceneIds.size !== scenes.length ||
      characterIds.size !== characters.length) errors.push("Chapter, scene, and character IDs must be unique within their lists.");

  errors.push(...checkActs(acts, chapterOrder), ...checkStory(data));

  const locations = map?.locations ?? [];
  const locationIds = new Set(locations.map(({ id }) => id));
  if (locationIds.size !== locations.length) errors.push("Map location IDs must be unique.");
  for (const id of brokenParents(locations)) {
    errors.push(`Map location "${locations.find((location) => location.id === id)!.name}" lies inside a missing place or inside itself.`);
  }
  for (const location of locations) {
    if (location.conditions) for (const problem of conditionProblems(location.id, location.conditions, locationIds)) errors.push(`Map location "${location.name}": ${problem}`);
  }
  for (const chapter of chapters) {
    for (const score of [chapter.readingExperience?.tension, chapter.readingExperience?.pace]) {
      if (score?.sceneIds?.some((id) => sceneChapters.get(id) !== chapter.id)) {
        errors.push(`A reading estimate for "${chapter.title}" references a scene outside the chapter.`);
      }
    }
    if (chapter.primaryLocationId && !locationIds.has(chapter.primaryLocationId)) {
      errors.push(`Chapter "${chapter.title}" references an unknown primary location.`);
    }
    for (const [characterId, override] of Object.entries(chapter.characterLocations ?? {})) {
      if (!characterIds.has(characterId)) errors.push(`Chapter "${chapter.title}" has a map override for an unknown character.`);
      if (override.status === "at" && !locationIds.has(override.locationId)) {
        errors.push(`Chapter "${chapter.title}" has a map override for an unknown location.`);
      }
    }
  }

  for (const scene of scenes) {
    if (scene.locationId && !locationIds.has(scene.locationId)) errors.push(`Scene "${scene.title}" references an unknown map location.`);
    if (!chapterOrder.has(scene.chapterId)) errors.push(`Scene "${scene.title}" references an unknown chapter.`);
    if ((scene.povId && !characterIds.has(scene.povId)) || scene.characterIds.some((id) => !characterIds.has(id))) {
      errors.push(`Scene "${scene.title}" references an unknown character.`);
    }
  }
  for (const character of characters) {
    if (character.turningPoints.some(({ sceneId }) => !sceneIds.has(sceneId))) {
      errors.push(`A turning point for "${character.name}" references an unknown scene.`);
    }
  }
  const sceneOrder = new Map([...chapterOrder.keys()].flatMap((id) => scenesInChapter(scenes, id))
    .map((scene, index) => [scene.id, index]));
  for (const plot of plotlines) {
    if (plot.characterIds?.some((id) => !characterIds.has(id))) {
      errors.push(`"${plot.title}" tags an unknown character.`);
    }
  }
  errors.push(...checkPlotlines(plotlines, plotConnections, sceneOrder));
  return errors;
}

export function checkActs(acts: Manuscript["acts"], chapterOrder: Map<string, number>) {
  const errors: string[] = [];
  if (new Set(acts.map(({ id }) => id)).size !== acts.length) errors.push("Act IDs must be unique.");

  const assignedChapters = new Map<number, string>();
  for (const act of acts) {
    const start = chapterOrder.get(act.startChapterId);
    const end = chapterOrder.get(act.endChapterId);
    if (start === undefined || end === undefined) {
      errors.push(`Act "${act.title}" references an unknown chapter.`);
      continue;
    }
    if (end < start) errors.push(`Act "${act.title}" ends before it starts.`);

    const overlapping = new Set<string>();
    for (let index = start; index <= end; index++) {
      const other = assignedChapters.get(index);
      if (other !== undefined) overlapping.add(other);
      assignedChapters.set(index, act.title);
    }
    for (const other of overlapping) errors.push(`Acts "${other}" and "${act.title}" overlap.`);
  }
  return errors;
}
