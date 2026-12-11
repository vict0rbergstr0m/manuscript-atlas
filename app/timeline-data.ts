import { scenesInChapter, type Manuscript } from "../lib/manuscript";
import { connectionPlots } from "../lib/schema/plotlines";
import type { unresolvedNoteCounts } from "../lib/notes";

const minChapterWidth = 158;
const slotWidth = 44;
const laneHeight = 64;

export function buildTimeline(data: Manuscript, notes: ReturnType<typeof unresolvedNoteCounts>, catalog: ReturnType<typeof buildPlaces>) {
  const { chapters, characters, scenes, plotlines, plotConnections } = data;
  const chapterNumbers = new Map(chapters.map(({ id }, index) => [id, index + 1]));
  const acts = data.acts.map((act) => ({
    id: act.id,
    title: act.title,
    firstChapter: chapterNumbers.get(act.startChapterId)!,
    lastChapter: chapterNumbers.get(act.endChapterId)!,
  })).sort((a, b) => a.firstChapter - b.firstChapter);

  const actTitles = new Map<number, string>();
  for (const act of acts) {
    for (let number = act.firstChapter; number <= act.lastChapter; number++) {
      actTitles.set(number, act.title);
    }
  }
  const scenePositions = new Map<string, { id: string; title: string; chapter: number; number: number; x: number }>();
  const connectionsByScene = new Map<string, number[]>();
  const junctionPositions = new Map<number, number>();
  for (const [index, connection] of plotConnections.entries()) {
    const indices = connectionsByScene.get(connection.sceneId) ?? [];
    indices.push(index);
    connectionsByScene.set(connection.sceneId, indices);
  }

  let width = 0;
  const chapterNodes = chapters.map((chapter, chapterIndex) => {
    const chapterScenes = scenesInChapter(scenes, chapter.id);
    const slots = chapterScenes.reduce((count, scene) => count + 1 + (connectionsByScene.get(scene.id)?.length ?? 0), 0);
    const chapterWidth = Math.max(minChapterWidth, (slots + 1) * slotWidth);
    const step = chapterWidth / (slots + 1);
    let slot = 1;
    const sceneNodes = chapterScenes.map((scene, sceneIndex) => {
      const node = { id: scene.id, title: scene.title, chapter: chapterIndex + 1, number: sceneIndex + 1, x: width + step * slot++ };
      scenePositions.set(scene.id, node);
      for (const index of connectionsByScene.get(scene.id) ?? []) {
        junctionPositions.set(index, width + step * slot++);
      }
      return { ...node, notes: notes.scene.get(scene.id) ?? 0 };
    });
    width += chapterWidth;

    const pov = [...new Set(chapterScenes.map((scene) => scene.povId))]
      .flatMap((id) => characters.filter((character) => character.id === id).map(fullName));
    const chapterNotes = notes.chapter.get(chapter.id) ?? 0;
    return {
      id: chapter.id, title: chapter.title, summary: chapter.summary, wordCount: chapter.wordCount,
      readingExperience: chapter.readingExperience,
      appearances: chapterAppearances(data, chapter, catalog),
      number: chapterIndex + 1, actTitle: actTitles.get(chapterIndex + 1), width: chapterWidth, scenes: sceneNodes, pov,
      chapterNotes, totalNotes: chapterNotes + sceneNodes.reduce((count, scene) => count + scene.notes, 0),
    };
  });

  const lanes = plotlines.map((plot, index) => {
    const beats = plot.beats.map((beat) => ({ ...beat, scene: scenePositions.get(beat.sceneId)! }))
      .sort((a, b) => a.scene.x - b.scene.x);
    return {
      id: plot.id, title: plot.title, index, beats,
      category: plot.category, characterIds: plot.characterIds ?? [],
    };
  });
  const lanesById = new Map(lanes.map((lane) => [lane.id, lane]));
  const connections = plotConnections.map((connection, index) => {
    const participants = connectionPlots(connection).map((id) => lanesById.get(id)!);
    return {
      ...connection, index, x: junctionPositions.get(index)!,
      scene: scenePositions.get(connection.sceneId)!,
      participants: participants.map(({ id, title, index }) => ({ id, title, index })),
    };
  });

  const trackLanes = lanes.map((lane) => {
    const lastBeat = lane.beats.at(-1)!;
    const related = connections.filter((connection) => connection.participants.some(({ id }) => id === lane.id));
    const merged = related.some((connection) => connection.kind === "merge" && connection.sourcePlotId === lane.id);
    const openEnd = lastBeat.kind === "resolution" || merged ? undefined : Math.max(
      lastBeat.scene.x,
      ...related.filter((connection) => connection.scene.id === lastBeat.scene.id).map((connection) => connection.x),
    );
    return { ...lane, openEnd };
  });

  return {
    chapters: chapterNodes, acts, lanes: trackLanes, connections, width, laneHeight,
    characters: characters.map((character) => ({ id: character.id, name: fullName(character) })),
  };
}

export type TimelineModel = ReturnType<typeof buildTimeline>;
import { chapterAppearances } from "../lib/chapter-appearances";
import type { buildPlaces } from "../lib/places";
import { fullName } from "../lib/schema/titles";
