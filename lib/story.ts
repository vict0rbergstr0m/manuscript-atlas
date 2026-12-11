/** What the Story page derives from the merged data. Pure. */
import { scenesInChapter, type Manuscript } from "./schema/manuscript";
import { dayLabel, gapLabel, orderPeriods, timeRanks, whenLabel, whenRange } from "./schema/story-time";
import { fullName } from "./schema/titles";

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
 * Scenes in story order: periods before the story, then days and times of day. A scene with neither a day
 * nor a period goes by its story order among the others. A scene is "back" when something already read
 * happens after it: a flashback, or a thread of the story picked up at an earlier time.
 */
export function chronology(data: Manuscript) {
  const reading = readingOrder(data);
  const periods = orderPeriods(data.scenes, data.periodOrder);
  const ranks = timeRanks(reading.map(({ scene }) => scene).filter((scene) => !scene.storyPeriod));
  type Entry = (typeof reading)[number];
  const key = ({ scene }: Entry) => scene.storyPeriod ? [0, periods.indexOf(scene.storyPeriod), 0, scene.storyOrder ?? 0]
    : [1, scene.storyDay!, ranks.get(scene.id)!, scene.storyOrder ?? 0];
  const compare = (a: number[], b: number[]) => a.reduce((result, value, index) => result || value - b[index], 0);
  const timed = ({ scene }: Entry) => scene.storyPeriod !== undefined || scene.storyDay !== undefined;
  const groups = reading.filter(timed).sort((a, b) => compare(key(a), key(b)) || a.index - b.index)
    .reduce<Entry[][]>((list, entry) => {
      const last = list.at(-1);
      if (last && !compare(key(last[0]), key(entry))) last.push(entry);
      else list.push([entry]);
      return list;
    }, []);
  // The rest are fitted in by story order, which is all they have.
  for (const entry of reading.filter((entry) => !timed(entry) && entry.scene.storyOrder !== undefined)
    .sort((a, b) => a.scene.storyOrder! - b.scene.storyOrder!)) {
    const order = entry.scene.storyOrder!;
    const same = groups.find((group) => !timed(group[0]) && group[0].scene.storyOrder === order);
    if (same) {
      same.push(entry);
      continue;
    }
    const at = groups.findLastIndex((group) => group.some(({ scene }) => scene.storyOrder !== undefined && scene.storyOrder <= order));
    groups.splice(at + 1, 0, [entry]);
  }
  const position = new Map(groups.flatMap((group, order) => group.map(({ scene }) => [scene.id, order] as const)));
  let latest = -Infinity;
  const read = reading.flatMap((entry) => {
    const order = position.get(entry.scene.id);
    if (order === undefined) return [];
    const back = order < latest;
    latest = Math.max(latest, order);
    return [{ ...entry, order, back }];
  });
  return {
    /** In reading order, for the chart. */
    read,
    told: [...read].sort((a, b) => a.order - b.order || a.index - b.index),
    unplaced: reading.filter((entry) => !position.has(entry.scene.id)),
    periods,
    ranks,
  };
}

const slot = 18;
const narrowest = 28;
const level = 12;

export type TimelineRow = {
  kind: "day" | "gap" | "period" | "heading" | "undated";
  /** What the label column shows; the full text goes in its tooltip. */
  label?: string;
  /** In pixels from the top of the chart. */
  top: number;
  height: number;
};

/**
 * The chronology laid out for the chart and the chapter list. From the top: one band per day, latest
 * first, with breaks where days are skipped; the periods before the story; and the scenes that have
 * neither yet, by story order. Columns are chapters in reading order, as wide as their scenes need.
 */
export function timeline(data: Manuscript) {
  const { read, told, unplaced, periods, ranks } = chronology(data);
  const points = read.map(({ scene, chapter, chapterIndex, label, order, back }) => ({
    id: scene.id, title: scene.title, label, number: chapterIndex + 1, chapterTitle: chapter.title,
    day: scene.storyPeriod ? undefined : scene.storyDay, period: scene.storyPeriod, timeOfDay: scene.timeOfDay,
    approximate: scene.approximate, when: whenLabel(scene), order, back, x: 0, y: 0,
    time: scene.storyTime?.trim() || undefined, certainty: scene.storyCertainty,
  }));
  type Point = (typeof points)[number];

  const rows: TimelineRow[] = [];
  let height = 0;
  const row = (kind: TimelineRow["kind"], own: number, label?: string) => {
    rows.push({ kind, label, top: height, height: own });
    height += own;
    return height - own;
  };

  const days = [...new Set(points.flatMap(({ day }) => day ?? []))].sort((a, b) => b - a);
  days.forEach((day, index) => {
    const later = days[index - 1];
    if (later !== undefined && later - day > 1) row("gap", 22, gapLabel(later - day));
    const here = points.filter((point) => point.day === day);
    // One level for each time of day that has a scene, the earliest lowest.
    const levels = [...new Set(here.map((point) => ranks.get(point.id)!))].sort((a, b) => b - a);
    const own = Math.max(22, levels.length * level + 8);
    const top = row("day", own, dayLabel(day));
    const first = top + (own - (levels.length - 1) * level) / 2;
    for (const point of here) point.y = first + levels.indexOf(ranks.get(point.id)!) * level;
  });

  if (periods.length) {
    row("heading", 24, "Before the story");
    for (const name of [...periods].reverse()) {
      const top = row("period", 34, name);
      for (const point of points) if (point.period === name) point.y = top + 17;
    }
  }

  const rest = points.filter((point) => point.day === undefined && point.period === undefined);
  if (rest.length) {
    const positions = [...new Set(rest.map(({ order }) => order))].sort((a, b) => b - a);
    if (rows.length) row("heading", 24, "No day yet");
    const own = Math.max(11, Math.min(32, Math.round(560 / positions.length)));
    for (const order of positions) {
      const top = row("undated", own);
      for (const point of rest) if (point.order === order) point.y = top + own / 2;
    }
  }

  /** Neighbouring scenes of one chapter, in the order given. */
  const group = (list: Point[]) => list.reduce<Point[][]>((groups, point) => {
    const last = groups.at(-1);
    if (last?.[0].number === point.number) last.push(point);
    else groups.push([point]);
    return groups;
  }, []).map((scenes) => {
    const dated = scenes.map(({ day, period }) => ({ storyDay: day, storyPeriod: period }));
    // Without a day or period, the notes of the earliest and latest say what there is to say.
    const notes = [...scenes].sort((a, b) => a.order - b.order).flatMap(({ time }) => time ?? []);
    const noted = notes.length && notes.at(-1) !== notes[0] ? `${notes[0]} – ${notes.at(-1)}` : notes[0];
    return { id: scenes[0].id, number: scenes[0].number, title: scenes[0].chapterTitle, scenes, when: whenRange(dated) ?? noted };
  });

  const reading = group(points);
  const widths = reading.map(({ scenes }) => Math.max(narrowest, scenes.length * slot));
  const width = widths.reduce((sum, own) => sum + own, 0);
  const percent = (units: number) => (units / width) * 100;
  let start = 0;
  const columns = reading.map(({ number, title, scenes }, index) => {
    const own = widths[index];
    scenes.forEach((point, at) => { point.x = percent(start + ((at + 0.5) * own) / scenes.length); });
    const column = { number, title, x: percent(start), width: percent(own) };
    start += own;
    return column;
  });

  const acts = data.acts.flatMap((act) => {
    const at = (id: string) => data.chapters.findIndex((chapter) => chapter.id === id) + 1;
    const inside = columns.filter(({ number }) => number >= at(act.startChapterId) && number <= at(act.endChapterId));
    const last = inside.at(-1);
    return last ? [{ id: act.id, title: act.title, x: inside[0].x, width: last.x + last.width - inside[0].x }] : [];
  });

  const byId = new Map(points.map((point) => [point.id, point]));
  return {
    points, columns, acts, rows, height,
    /** The narrowest the chart can be, in pixels. */
    width,
    reading,
    story: group(told.map(({ scene }) => byId.get(scene.id)!)),
    /** Scenes on the chart that have no day or period yet. */
    undated: rest.length,
    unplaced: unplaced.map(({ scene, label }) => ({ id: scene.id, title: scene.title, label })),
  };
}
export type Timeline = ReturnType<typeof timeline>;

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
      name: fullName(character),
      /** Without the title, for sorting. */
      given: character.name,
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
  }).sort((a, b) => b.longest - a.longest || b.goneFor - a.goneFor || a.given.localeCompare(b.given));
}

/** Where a setup's bar runs on the chapter axis, in chapter numbers. An open one runs to the end of the book. */
export function threadSpan({ status, opened, closed }: ReturnType<typeof threads>["open"][number], chapters: number) {
  if (!opened) return;
  const from = opened.chapterIndex + 1;
  if (status === "open") return { from, to: chapters };
  const end = closed ? closed.chapterIndex + 1 : from;
  return { from: Math.min(from, end), to: Math.max(from, end) };
}

/** Characters who figure in any fact, in the manuscript's order, with the chosen one first. */
export function knowledgeColumns(data: Manuscript, character?: string) {
  const involved = new Set((data.facts ?? []).flatMap((fact) => fact.knows.map(({ characterId }) => characterId)));
  return data.characters.filter(({ id }) => involved.has(id) || id === character)
    .sort((a, b) => Number(b.id === character) - Number(a.id === character));
}

/**
 * An object's track: one stretch from each chapter it turns up in until the next, the last one running to
 * the cutoff chapter. A stretch shows how the object stood when that chapter ended.
 */
export function objectStretches(events: ReturnType<typeof objectTracking>[number]["events"], through: number) {
  const chapters = [...new Set(events.map(({ at }) => at.chapterIndex + 1))];
  return chapters.map((from, index) => {
    const here = events.filter(({ at }) => at.chapterIndex + 1 === from);
    const last = here.at(-1)!;
    return { from, to: index + 1 < chapters.length ? chapters[index + 1] - 1 : Math.max(from, through), events: here,
      holderId: last.holderId, state: last.state };
  });
}

export const chapterRange = ({ from, to }: { from: number; to: number }) => from === to ? `${from}` : `${from}–${to}`;

/** Both orders of the absence grid, as character IDs. */
export function absenceOrders(list: ReturnType<typeof absences>) {
  return {
    gap: list.map(({ id }) => id),
    appearances: [...list].sort((a, b) => b.appearances - a.appearances || a.given.localeCompare(b.given)).map(({ id }) => id),
  };
}

/** Findings still asking for a decision: neither dismissed nor judged intentional. */
export function openFindings<T extends { dismissed: boolean; verdict?: string }>(findings: T[]) {
  return findings.filter((finding) => !finding.dismissed && finding.verdict !== "intentional");
}

/** What a character's page can say from what is already recorded: where they are, and what they are part of. */
export function characterOverview(data: Manuscript, id: string) {
  const here = readingOrder(data).filter(({ scene }) => appears(scene, id))
    .map(({ scene, chapterIndex, label }) => ({ id: scene.id, title: scene.title, number: chapterIndex + 1, label, pov: scene.povId === id }));
  const chapters = data.chapters.map(({ id: chapterId, title }, index) => ({
    id: chapterId, title, number: index + 1,
    /** False when the chapter has no scenes yet, so nothing is known either way. */
    analysed: data.scenes.some((scene) => scene.chapterId === chapterId),
    scenes: here.filter(({ number }) => number === index + 1),
  }));
  // In the order the character learns them.
  const knows = knowledge(data, { character: id }).facts.flatMap(({ id: factId, fact, own }) =>
    own ? [{ id: factId, fact, at: own.at }] : []).sort((a, b) => (a.at?.index ?? -1) - (b.at?.index ?? -1));
  const holds = objectTracking(data).flatMap(({ id: objectId, name, events, last }) => {
    const held = events.filter(({ holderId }) => holderId === id);
    const numbers = [...new Set(held.map(({ at }) => at.chapterIndex + 1))];
    return held.length ? [{ id: objectId, name, chapters: numbers, now: last?.holderId === id }] : [];
  });
  return {
    scenes: here,
    chapters,
    pov: here.filter(({ pov }) => pov).length,
    plots: data.plotlines.filter(({ characterIds }) => characterIds?.includes(id)).map(({ id: plotId, title }) => ({ id: plotId, title })),
    knows,
    holds,
  };
}
