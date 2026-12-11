import type { Manuscript } from "./manuscript";
import type { BookOutput, ChapterOutput, RunRequest } from "./run";

type Master = Partial<Manuscript> & { schemaVersion?: number; analysis?: { chapters?: Record<string, object>; [key: string]: unknown } };
type Scene = Manuscript["scenes"][number];
export type RunOutput = { book: BookOutput; chapters: Map<string, ChapterOutput> };

/**
 * The master after a run: rewritten chapters and the whole-book records come from the agent, other
 * chapters are carried forward. `previous` is the master's own JSON, so unknown fields survive.
 */
export function buildAnalysis(previous: Master, request: RunRequest, { book, chapters }: RunOutput, at: string) {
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

  const { genre, tense, pov, retired: _retired, placeAliases, glossary, threads, facts, objects, ...lists } = book;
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
  // A run without these lists had none to keep: the check refuses to drop an existing record.
  for (const [name, list] of Object.entries({ threads, facts, objects })) {
    if (list?.length) (next as Record<string, unknown>)[name] = list;
    else delete (next as Record<string, unknown>)[name];
  }
  if (Object.keys(placeAliases).length) next.placeAliases = placeAliases;
  else delete next.placeAliases;
  return next;
}
