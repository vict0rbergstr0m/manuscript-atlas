/**
 * The story bible: everything the project knows, up to a chapter. Pure. `bibleModel` alone decides what
 * is shown; the page and the Markdown export are two ways of writing it out, so neither can show more
 * than the other.
 */
import { glossaryThrough } from "./glossary";
import { buildPlaces } from "./places";
import type { Manuscript } from "./schema/manuscript";
import { whenRange } from "./schema/story-time";
import { fullName } from "./schema/titles";
import { cutoffIndex, knowledge, objectTracking, readingOrder, type Placed } from "./story";

/** A scene as the bible refers to it: where it is, and nothing about what is in it. */
type Where = { sceneId: string; label: string };
const where = ({ scene, label }: Placed): Where => ({ sceneId: scene.id, label });

/**
 * `through` is the last chapter to include. Below the end of the book, whatever describes the whole story
 * (a character's goal, pressure and latest state, how threads end) is left out.
 */
export function bibleModel(data: Manuscript, through?: string) {
  const cutoff = cutoffIndex(data, through);
  const whole = cutoff >= data.chapters.length - 1;
  const chapters = data.chapters.slice(0, cutoff + 1);
  const shown = new Set(chapters.map(({ id }) => id));
  const scenes = readingOrder(data).filter((entry) => entry.chapterIndex <= cutoff);
  const placed = new Map(scenes.map((entry) => [entry.scene.id, entry]));
  const names = new Map(data.characters.map((character) => [character.id, fullName(character)]));
  const name = (id: string) => names.get(id) ?? id;
  const inOrder = <T extends { sceneId: string }>(list: T[]) => list.filter(({ sceneId }) => placed.has(sceneId))
    .sort((a, b) => placed.get(a.sceneId)!.index - placed.get(b.sceneId)!.index);

  const learned = new Set((data.facts ?? []).flatMap(({ knows }) =>
    knows.filter(({ sceneId }) => sceneId && placed.has(sceneId)).map(({ characterId }) => characterId)));

  const characters = data.characters.flatMap((character) => {
    const present = scenes.filter(({ scene }) => scene.povId === character.id || scene.characterIds.includes(character.id));
    const turns = inOrder(character.turningPoints)
      .map(({ sceneId, description }) => ({ at: where(placed.get(sceneId)!), description }));
    if (!whole && !present.length && !turns.length && !learned.has(character.id)) return [];
    return [{
      id: character.id,
      name: fullName(character),
      aliases: character.aliases ?? [],
      role: character.role,
      startingSituation: character.startingSituation,
      ...(whole ? { goal: character.goal, pressure: character.pressure, latestState: character.latestState } : {}),
      firstAppears: present[0] && where(present[0]),
      turns,
    }];
  });

  const places = [...buildPlaces(data).places.values()].flatMap((place) => {
    const seen = [...place.chapterIds].filter((id) => shown.has(id));
    if (!whole && !seen.length) return [];
    const note = data.placeDetails?.[place.id];
    const revealed = note && (!note.visibleFromChapterId || shown.has(note.visibleFromChapterId));
    return [{
      id: place.id,
      name: place.name,
      description: revealed ? note.description : undefined,
      chapters: seen.map((id) => data.chapters.findIndex((chapter) => chapter.id === id) + 1).sort((a, b) => a - b),
    }];
  });

  const glossary = glossaryThrough(data, whole ? undefined : data.chapters[cutoff].id)
    .sort((a, b) => a.term.localeCompare(b.term))
    .map(({ id, term, definition, details }) => ({ id, term, definition, details }));

  const plots = data.plotlines.flatMap((plot) => {
    const beats = inOrder(plot.beats).map(({ sceneId, summary }) => ({ at: where(placed.get(sceneId)!), summary }));
    return beats.length ? [{ id: plot.id, title: plot.title, beats }] : [];
  });

  const objects = objectTracking(data, through).flatMap((object) => !whole && !object.events.length ? [] : [{
    id: object.id,
    name: object.name,
    description: whole ? object.description : undefined,
    events: object.events.map(({ at, holderId, state }) => ({ at: where(at), holder: holderId ? name(holderId) : undefined, state })),
  }]);

  // Short of the end, a fact the reader has not learned stays unsaid.
  const facts = knowledge(data, { through }).facts.filter(({ reader }) => whole || reader).map(({ id, fact, knows, reader }) => ({
    id,
    fact,
    reader: reader && where(reader),
    knows: knows.map((entry) => ({ characterId: entry.characterId, name: name(entry.characterId), at: entry.at && where(entry.at) })),
  }));

  const threads = (data.threads ?? []).flatMap((thread) => {
    const opened = placed.get(thread.openedSceneId);
    if (!opened) return [];
    const closed = thread.closedSceneId ? placed.get(thread.closedSceneId) : undefined;
    return [{
      id: thread.id,
      title: thread.title,
      setup: thread.setup,
      opened: where(opened),
      closed: closed && where(closed),
      payoff: closed ? thread.payoff : undefined,
      status: closed || (whole && thread.status === "paid-off") ? "paid off" : whole ? thread.status : "open",
    }];
  });

  return {
    title: data.title,
    through: whole ? undefined : data.chapters[cutoff].id,
    /** The last chapter included, when it is not the whole book. */
    last: whole ? undefined : { number: cutoff + 1, of: data.chapters.length, title: data.chapters[cutoff].title },
    book: { genre: data.book?.genre, tense: data.book?.tense, pov: data.book?.pov },
    chapters: chapters.map(({ id, title, summary }, index) => ({
      id, number: index + 1, title, summary,
      /** Its story days or periods, when the scenes have them. */
      when: whenRange(scenes.filter(({ chapterIndex }) => chapterIndex === index).map(({ scene }) => scene)),
    })),
    characters,
    places,
    glossary,
    plots,
    objects,
    facts,
    threads,
  };
}
export type Bible = ReturnType<typeof bibleModel>;

/** Text from the project, kept from being read as Markdown. */
const plain = (text: string) => text.replace(/\s+/g, " ").trim().replace(/([\\`*_[\]<>#|~])/g, "\\$1");

const line = (label: string, value?: string) => value?.trim() ? `- ${label}: ${plain(value)}` : undefined;

export function storyBible(data: Manuscript, through?: string) {
  const bible = bibleModel(data, through);
  const out: string[] = [];
  const block = (...lines: (string | undefined)[]) => {
    const kept = lines.filter((entry) => entry !== undefined);
    if (kept.length) out.push(kept.join("\n"));
  };
  const section = (title: string, write: () => void) => {
    const start = out.length;
    write();
    if (out.length > start) out.splice(start, 0, `## ${title}`);
  };

  out.push(`# ${plain(bible.title)}`);
  out.push(bible.last ? `Story bible through chapter ${bible.last.number} of ${bible.last.of}, “${plain(bible.last.title)}”.`
    : "Story bible for the whole book. It contains spoilers.");
  block(line("Genre", bible.book.genre), line("Tense", bible.book.tense), line("Point of view", bible.book.pov));

  section("Chapters", () => block(...bible.chapters.map((chapter) =>
    `${chapter.number}. **${plain(chapter.title)}**${chapter.when ? ` (${plain(chapter.when)})` : ""}${chapter.summary ? ` — ${plain(chapter.summary)}` : ""}`)));

  section("Characters", () => {
    for (const character of bible.characters) {
      out.push(`### ${plain(character.name)}`);
      block(
        line("Also called", character.aliases.join(", ")),
        line("Role", character.role),
        line("Starting situation", character.startingSituation),
        line("Goal", character.goal),
        line("Pressure", character.pressure),
        line("Latest state", character.latestState),
        character.firstAppears && `- First appears: ${character.firstAppears.label}`,
        ...character.turns.map(({ at, description }) => `- ${at.label}: ${plain(description)}`),
      );
    }
  });

  section("Places", () => {
    for (const place of bible.places) {
      out.push(`### ${plain(place.name)}`);
      block(place.description ? plain(place.description) : undefined, line("Chapters", place.chapters.join(", ")));
    }
  });

  section("Glossary", () => block(...bible.glossary.map(({ term, definition, details }) =>
    `- **${plain(term)}**: ${plain(definition)}${details ? ` ${plain(details)}` : ""}`)));

  section("Plotlines", () => {
    for (const plot of bible.plots) {
      out.push(`### ${plain(plot.title)}`);
      block(...plot.beats.map(({ at, summary }) => `- ${at.label}: ${plain(summary)}`));
    }
  });

  section("Objects", () => {
    for (const object of bible.objects) {
      out.push(`### ${plain(object.name)}`);
      block(
        object.description ? plain(object.description) : undefined,
        ...object.events.map(({ at, holder, state }) =>
          `- ${at.label}: ${[holder ? `held by ${plain(holder)}` : "", state ? plain(state) : ""].filter(Boolean).join(", ")}`),
      );
    }
  });

  section("Who knows what", () => block(...bible.facts.map(({ fact, knows, reader }) => {
    const who = knows.map((entry) => `${plain(entry.name)} (${entry.at?.label ?? "from the start"})`).join(", ");
    return `- ${plain(fact)} — ${reader ? `reader: ${reader.label}` : "the reader is never told"}${who ? `; known by ${who}` : ""}`;
  })));

  section("Setups and payoffs", () => block(...bible.threads.map((thread) => {
    const status = thread.closed ? `paid off in ${thread.closed.label}${thread.payoff ? `: ${plain(thread.payoff)}` : ""}` : thread.status;
    return `- **${plain(thread.title)}** (set up in ${thread.opened.label}; ${status})${thread.setup ? ` — ${plain(thread.setup)}` : ""}`;
  })));

  return `${out.join("\n\n")}\n`;
}
