/** The story bible: everything the project knows, as Markdown, up to a chapter. Pure. */
import { glossaryThrough } from "./glossary";
import { buildPlaces } from "./places";
import type { Manuscript } from "./schema/manuscript";
import { cutoffIndex, knowledge, objectTracking, readingOrder } from "./story";

/** Text from the project, kept from being read as Markdown. */
const plain = (text: string) => text.replace(/\s+/g, " ").trim().replace(/([\\`*_[\]<>#|~])/g, "\\$1");

const line = (label: string, value?: string) => value?.trim() ? `- ${label}: ${plain(value)}` : undefined;

/**
 * `through` is the last chapter to include. Below the end of the book, whatever describes the whole story
 * (a character's goal, pressure and latest state, how threads end) is left out.
 */
export function storyBible(data: Manuscript, through?: string) {
  const cutoff = cutoffIndex(data, through);
  const whole = cutoff >= data.chapters.length - 1;
  const chapters = data.chapters.slice(0, cutoff + 1);
  const scenes = readingOrder(data).filter((entry) => entry.chapterIndex <= cutoff);
  const placed = new Map(scenes.map((entry) => [entry.scene.id, entry]));
  const names = new Map(data.characters.map(({ id, name }) => [id, name]));
  const name = (id: string) => plain(names.get(id) ?? id);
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

  out.push(`# ${plain(data.title)}`);
  out.push(whole ? "Story bible for the whole book. It contains spoilers."
    : `Story bible through chapter ${cutoff + 1} of ${data.chapters.length}, “${plain(data.chapters[cutoff].title)}”.`);
  block(line("Genre", data.book?.genre), line("Tense", data.book?.tense), line("Point of view", data.book?.pov));

  section("Chapters", () => block(...chapters.map((chapter, index) =>
    `${index + 1}. **${plain(chapter.title)}**${chapter.summary ? ` — ${plain(chapter.summary)}` : ""}`)));

  const learned = new Set((data.facts ?? []).flatMap(({ knows }) =>
    knows.filter(({ sceneId }) => sceneId && placed.has(sceneId)).map(({ characterId }) => characterId)));
  section("Characters", () => {
    for (const character of data.characters) {
      const present = scenes.filter(({ scene }) => scene.povId === character.id || scene.characterIds.includes(character.id));
      const turns = character.turningPoints.filter(({ sceneId }) => placed.has(sceneId))
        .sort((a, b) => placed.get(a.sceneId)!.index - placed.get(b.sceneId)!.index);
      if (!whole && !present.length && !turns.length && !learned.has(character.id)) continue;
      out.push(`### ${plain(character.name)}`);
      block(
        line("Also called", character.aliases?.join(", ")),
        line("Role", character.role),
        line("Starting situation", character.startingSituation),
        whole ? line("Goal", character.goal) : undefined,
        whole ? line("Pressure", character.pressure) : undefined,
        whole ? line("Latest state", character.latestState) : undefined,
        present.length ? `- First appears: ${present[0].label}` : undefined,
        ...turns.map(({ sceneId, description }) => `- ${placed.get(sceneId)!.label}: ${plain(description)}`),
      );
    }
  });

  const shown = new Set(chapters.map(({ id }) => id));
  section("Places", () => {
    for (const place of buildPlaces(data).places.values()) {
      const seen = [...place.chapterIds].filter((id) => shown.has(id));
      if (!whole && !seen.length) continue;
      const note = data.placeDetails?.[place.id];
      const revealed = note && (!note.visibleFromChapterId || shown.has(note.visibleFromChapterId));
      out.push(`### ${plain(place.name)}`);
      block(
        revealed ? plain(note.description) : undefined,
        line("Chapters", seen.map((id) => data.chapters.findIndex((chapter) => chapter.id === id) + 1)
          .sort((a, b) => a - b).join(", ")),
      );
    }
  });

  section("Glossary", () => block(...glossaryThrough(data, whole ? undefined : data.chapters[cutoff].id)
    .sort((a, b) => a.term.localeCompare(b.term))
    .map(({ term, definition, details }) => `- **${plain(term)}**: ${plain(definition)}${details ? ` ${plain(details)}` : ""}`)));

  section("Plotlines", () => {
    for (const plot of data.plotlines) {
      const beats = plot.beats.filter(({ sceneId }) => placed.has(sceneId))
        .sort((a, b) => placed.get(a.sceneId)!.index - placed.get(b.sceneId)!.index);
      if (!beats.length) continue;
      out.push(`### ${plain(plot.title)}`);
      block(...beats.map(({ sceneId, summary }) => `- ${placed.get(sceneId)!.label}: ${plain(summary)}`));
    }
  });

  section("Objects", () => {
    for (const object of objectTracking(data, through)) {
      if (!whole && !object.events.length) continue;
      out.push(`### ${plain(object.name)}`);
      block(
        whole && object.description ? plain(object.description) : undefined,
        ...object.events.map(({ at, holderId, state }) =>
          `- ${at.label}: ${[holderId ? `held by ${name(holderId)}` : "", state ? plain(state) : ""].filter(Boolean).join(", ")}`),
      );
    }
  });

  section("Who knows what", () => block(...knowledge(data, { through }).facts.map(({ fact, knows, reader }) => {
    const who = knows.map((entry) => `${name(entry.characterId)} (${entry.at?.label ?? "from the start"})`).join(", ");
    const told = reader ? `reader: ${reader.label}` : whole ? "the reader is never told" : "the reader does not know yet";
    // Short of the end, a fact the reader has not learned stays unsaid.
    return !whole && !reader ? undefined : `- ${plain(fact)} — ${told}${who ? `; known by ${who}` : ""}`;
  })));

  section("Setups and payoffs", () => block(...(data.threads ?? []).flatMap((thread) => {
    const opened = placed.get(thread.openedSceneId);
    if (!opened) return [];
    const closed = thread.closedSceneId ? placed.get(thread.closedSceneId) : undefined;
    const status = closed ? `paid off in ${closed.label}${thread.payoff ? `: ${plain(thread.payoff)}` : ""}`
      : whole ? thread.status === "paid-off" ? "paid off" : thread.status : "open";
    return [`- **${plain(thread.title)}** (set up in ${opened.label}; ${status})${thread.setup ? ` — ${plain(thread.setup)}` : ""}`];
  })));

  return `${out.join("\n\n")}\n`;
}
