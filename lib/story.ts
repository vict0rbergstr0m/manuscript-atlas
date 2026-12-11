/** What the Story page derives from the merged data. Pure. */
import { scenesInChapter, type Manuscript } from "./schema/manuscript";

type Scene = Manuscript["scenes"][number];

/** Scenes in reading order, with where each one is. */
export function readingOrder({ chapters, scenes }: Manuscript) {
  return chapters.flatMap((chapter, chapterIndex) => scenesInChapter(scenes, chapter.id).map((scene, sceneIndex) =>
    ({ scene, chapter, chapterIndex, label: `Ch. ${chapterIndex + 1}, Sc. ${sceneIndex + 1}` })))
    .map((entry, index) => ({ ...entry, index }));
}
export type Placed = ReturnType<typeof readingOrder>[number];

/** The index of the cutoff chapter; an unknown or missing ID means the whole book. */
export function cutoffIndex({ chapters }: Manuscript, through?: string) {
  const at = chapters.findIndex(({ id }) => id === through);
  return at < 0 ? chapters.length - 1 : at;
}

/**
 * Scenes in story order. A scene is "back" when something already read happens after it: a flashback,
 * or a thread of the story picked up at an earlier time. Equal numbers happen at the same time.
 */
export function chronology(data: Manuscript) {
  const reading = readingOrder(data);
  let latest = -Infinity;
  const read = reading.flatMap((entry) => {
    const order = entry.scene.storyOrder;
    if (order === undefined) return [];
    const back = order < latest;
    latest = Math.max(latest, order);
    return [{ ...entry, order, back }];
  });
  return {
    /** In reading order, for the chart. */
    read,
    told: [...read].sort((a, b) => a.order - b.order || a.index - b.index),
    unplaced: reading.filter((entry) => entry.scene.storyOrder === undefined),
  };
}

export function threads(data: Manuscript) {
  const scenes = new Map(readingOrder(data).map((entry) => [entry.scene.id, entry]));
  const all = (data.threads ?? []).map((thread) => {
    const opened = scenes.get(thread.openedSceneId);
    const closed = thread.closedSceneId ? scenes.get(thread.closedSceneId) : undefined;
    return { ...thread, opened, closed, chaptersBetween: opened && closed ? closed.chapterIndex - opened.chapterIndex : undefined };
  }).sort((a, b) => (a.opened?.index ?? 0) - (b.opened?.index ?? 0));
  return {
    open: all.filter(({ status }) => status === "open"),
    abandoned: all.filter(({ status }) => status === "abandoned"),
    paid: all.filter(({ status }) => status === "paid-off"),
  };
}

/**
 * Who knows what by the end of the cutoff chapter. With a character, each fact says what they know of it.
 * `later` counts facts that nobody, reader included, has learned yet.
 */
export function knowledge(data: Manuscript, { through, character }: { through?: string; character?: string } = {}) {
  const scenes = new Map(readingOrder(data).map((entry) => [entry.scene.id, entry]));
  const cutoff = cutoffIndex(data, through);
  const by = (sceneId?: string) => {
    const at = sceneId === undefined ? undefined : scenes.get(sceneId);
    return at && at.chapterIndex <= cutoff ? at : undefined;
  };
  let later = 0;
  const facts = (data.facts ?? []).flatMap((fact) => {
    const knows = fact.knows.map((entry) => ({ ...entry, at: by(entry.sceneId) }))
      // Without a scene they knew from the start; with one, only once it has been read.
      .filter((entry) => entry.sceneId === undefined || entry.at !== undefined).sort((a, b) => (a.at?.index ?? -1) - (b.at?.index ?? -1));
    const reader = by(fact.readerSceneId);
    if (!knows.length && !reader && (fact.knows.length || fact.readerSceneId)) {
      later++;
      return [];
    }
    return [{ id: fact.id, fact: fact.fact, knows, reader, own: knows.find((entry) => entry.characterId === character) }];
  }).sort((a, b) => (a.reader?.index ?? Infinity) - (b.reader?.index ?? Infinity));
  return { facts, later };
}

/** Each object's whereabouts through the cutoff chapter, in reading order. */
export function objectTracking(data: Manuscript, through?: string) {
  const scenes = new Map(readingOrder(data).map((entry) => [entry.scene.id, entry]));
  const cutoff = cutoffIndex(data, through);
  return (data.objects ?? []).map((object) => {
    const events = object.events.flatMap((event) => {
      const at = scenes.get(event.sceneId);
      return at && at.chapterIndex <= cutoff ? [{ ...event, at }] : [];
    }).sort((a, b) => a.at.index - b.at.index);
    return { ...object, events, last: events.at(-1) };
  });
}

const appears = (scene: Scene, id: string) => scene.povId === id || scene.characterIds.includes(id);

/**
 * Where each character is on the page, by chapter, and the stretches they are away between appearances.
 * Chapters without scenes (not analyzed) say nothing either way and are not counted.
 */
export function absences(data: Manuscript) {
  const chapters = data.chapters.map((chapter, index) => ({ ...chapter, number: index + 1, scenes: scenesInChapter(data.scenes, chapter.id) }));
  const analysed = chapters.filter(({ scenes }) => scenes.length);
  return data.characters.flatMap((character) => {
    const here = analysed.map(({ scenes }) => scenes.some((scene) => appears(scene, character.id)));
    const first = here.indexOf(true);
    if (first < 0) return [];
    const last = here.lastIndexOf(true);
    const gaps: { from: number; to: number; length: number }[] = [];
    for (let index = first + 1; index <= last; index++) {
      if (here[index]) continue;
      const start = index;
      while (!here[index + 1]) index++;
      gaps.push({ from: analysed[start].number, to: analysed[index].number, length: index - start + 1 });
    }
    return [{
      id: character.id,
      name: character.name,
      chapters: chapters.map(({ id, number, scenes }) => ({
        id, number, here: scenes.length ? scenes.some((scene) => appears(scene, character.id)) : undefined,
      })),
      appearances: here.filter(Boolean).length,
      longest: Math.max(0, ...gaps.map(({ length }) => length)),
      gaps,
      /** Analyzed chapters after the last appearance. */
      goneFor: analysed.length - 1 - last,
      lastSeen: analysed[last].number,
    }];
  }).sort((a, b) => b.longest - a.longest || b.goneFor - a.goneFor || a.name.localeCompare(b.name));
}
