/** The statistics of a project's chapters. The Prose pages and AI runs count the same way. */
import { characterNames } from "../character-names";
import type { Manuscript } from "../manuscript";
import { buildPlaces } from "../places";
import { analyzeBook } from "./book";

export function projectBook(data: Manuscript, chapters: { id: string; markdowns: string[] }[], watch: string[], ignored: string[]) {
  const characters = [...characterNames(data).values()].flat();
  const names = [
    ...characters,
    ...(data.glossary ?? []).flatMap(({ term, aliases }) => [term, ...aliases ?? []]),
    ...[...buildPlaces(data).places.values()].flatMap(({ name, aliases }) => [name, ...aliases]),
  ];
  return analyzeBook({
    chapters,
    names, watch, ignored, characters,
  });
}
