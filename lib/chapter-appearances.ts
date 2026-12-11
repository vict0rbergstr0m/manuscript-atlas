import "server-only";
import type { readManuscriptChapter } from "./chapter-source";
import { glossaryHref, glossaryThrough } from "./glossary";
import { scenesInChapter, type Manuscript } from "./manuscript";
import { nameMatcher } from "./name-matches";
import { placeHref, type buildPlaces } from "./places";
import { readerText } from "./reader-text";
import { fullName } from "./schema/titles";

export function chapterAppearances(data: Manuscript, chapter: Manuscript["chapters"][number], catalog: ReturnType<typeof buildPlaces>) {
  const scenes = scenesInChapter(data.scenes, chapter.id);
  const cast = new Set(scenes.flatMap(({ characterIds, povId }) => povId ? [...characterIds, povId] : characterIds));
  const locations = new Map<string, { name: string; href: string }>();
  const primary = chapter.primaryLocationId &&
    [...catalog.places.values()].find(({ mapLocationId }) => mapLocationId === chapter.primaryLocationId);
  const mentions = catalog.mentions.get(chapter.id) ?? [];
  for (const place of [primary, ...scenes.map(({ id }) => catalog.scenes.get(id)), ...mentions]) {
    if (place) locations.set(place.id, { name: place.name, href: placeHref(place.id, chapter.id) });
  }
  return {
    characters: data.characters.filter(({ id }) => cast.has(id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((character) => ({ name: fullName(character), href: `/characters/${character.id}` })),
    locations: [...locations.values()],
    plots: data.plotlines.flatMap(({ id, title, beats }) => {
      const beatScenes = new Set(beats.map(({ sceneId }) => sceneId));
      const links = scenes.filter((scene) => beatScenes.has(scene.id))
        .map((scene) => ({ name: scene.title, href: `/scenes/${scene.id}` }));
      return links.length ? [{ id, title, links }] : [];
    }),
  };
}

export function chapterGlossary(data: Manuscript, chapterId: string, sources: Awaited<ReturnType<typeof readManuscriptChapter>>) {
  const entries = glossaryThrough(data, chapterId);
  const matcher = nameMatcher(entries.map(({ id, term, aliases }) => ({ target: id, names: [term, ...aliases ?? []] })));
  const available = sources.flatMap(({ markdown }) => markdown === undefined ? [] : [markdown]);
  const found = new Set<string>();
  if (entries.length) {
    for (const markdown of available) {
      for (const { target } of matcher.tokens(readerText(markdown, true))) {
        if (target) found.add(target);
      }
    }
  }
  return {
    terms: entries.filter(({ id }) => found.has(id)).map(({ id, term }) => ({ name: term, href: glossaryHref(id, chapterId) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    coverage: available.length === 0 ? "unavailable" as const : available.length < sources.length ? "partial" as const : "complete" as const,
  };
}

export type ChapterAppearances = ReturnType<typeof chapterAppearances>;
export type ChapterGlossary = ReturnType<typeof chapterGlossary>;
