import "server-only";
import { readManuscriptChapter } from "./chapter-source";
import { characterNames } from "./character-names";
import { characterLooks } from "./character-colors";
import type { Manuscript } from "./manuscript";
import { nameMatcher } from "./name-matches";
import { readerText } from "./reader-text";
import { fullName } from "./schema/titles";

export async function buildCharacterNetwork(data: Manuscript, filename: string, sourcePath?: string) {
  const looks = characterLooks(data, filename);
  const characters = data.characters.map((character) => (
    { id: character.id, name: fullName(character), given: character.name, look: looks[character.id] }));
  const matcher = nameMatcher([...characterNames(data)].map(([target, names]) => ({ target, names })));
  const chapters = await Promise.all(data.chapters.map(async (chapter, index) => {
    const { id, title } = chapter;
    const sources = await readManuscriptChapter(filename, sourcePath, chapter);
    const unreadable = sources.filter(({ markdown }) => markdown === undefined);
    const missing = unreadable.map(({ label, message }) => label ? `${label} · ${message}` : message).join(" ");
    const entry = { id, title, number: index + 1, missing: missing || undefined };
    if (unreadable.length === sources.length) return { ...entry, characterIds: undefined };
    const ids = new Set<string>();
    for (const { markdown } of sources) {
      if (markdown === undefined) continue;
      for (const { target } of matcher.tokens(readerText(markdown))) {
        if (target) ids.add(target);
      }
    }
    return { ...entry, characterIds: [...ids].sort() };
  }));
  return { characters, chapters };
}

export type CharacterNetworkData = Awaited<ReturnType<typeof buildCharacterNetwork>>;
