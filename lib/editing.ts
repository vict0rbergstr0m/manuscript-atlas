import "server-only";
import type { requireManuscript } from "./manuscript";
import { buildPlaces } from "./places";
import type { ValueNames } from "./edit-labels";
import { fullName } from "./schema/titles";

type Opened = Awaited<ReturnType<typeof requireManuscript>>;

/** What a page needs to offer editing. Only layered projects can be edited here. */
export function editing({ data, filename, revision, sourcePath, layers }: Opened) {
  const editor = layers && revision ? { manuscript: filename, revision } : undefined;
  const entries = <T>(list: T[], pair: (entry: T) => [string, string]) => Object.fromEntries(list.map(pair));
  const names: ValueNames = {
    characters: entries(data.characters, (character) => [character.id, fullName(character)]),
    locations: entries(data.map?.locations ?? [], ({ id, name }) => [id, name]),
    chapters: entries(data.chapters, ({ id, title }) => [id, title]),
    scenes: entries(data.scenes, ({ id, title }) => [id, title]),
    categories: entries(layers?.categories ?? [], ({ id, name }) => [id, name]),
  };
  const options = (list: Record<string, string>, none?: string) => [
    ...(none === undefined ? [] : [{ value: "", label: none }]),
    ...Object.entries(list).map(([value, label]) => ({ value, label })),
  ];
  return {
    editor,
    readOnly: editor ? undefined : sourcePath ? "upgrade" as const : "demo" as const,
    records: layers?.provenance.records ?? {},
    names,
    options,
    placeNames: () => [...buildPlaces(data).places.values()].map(({ name }) => name).sort((a, b) => a.localeCompare(b)),
  };
}

export type Editing = ReturnType<typeof editing>;
