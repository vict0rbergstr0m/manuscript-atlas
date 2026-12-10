import "server-only";
import type { RootContent } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { readerMarkdown, readManuscriptChapter } from "./chapter-source";
import type { Manuscript } from "./manuscript";
import { nameMatcher, visibleWikiLabels } from "./name-matches";

const parser = unified().use(remarkParse);

function visibleText(node: RootContent): string {
  if (node.type === "text") return node.value.replace(/\r?\n[ \t]*/g, " ");
  if (node.type === "break") return " ";
  if (node.type === "inlineCode" || node.type === "image" || node.type === "imageReference") return "\n";
  if (node.type === "heading" || node.type === "footnoteDefinition") return "";
  if ("children" in node) {
    const joiner = node.type === "paragraph" || node.type === "emphasis" || node.type === "strong" ||
      node.type === "link" || node.type === "linkReference" ? "" : "\n";
    return node.children.map(visibleText).join(joiner);
  }
  return "";
}

export async function buildCharacterNetwork(data: Manuscript, filename: string, sourcePath?: string) {
  const characters = data.characters.map(({ id, name }) => ({ id, name }));
  const matcher = nameMatcher(data.characters.map(({ id, name, aliases }) => ({
    target: id,
    names: [name, ...aliases ?? []],
  })));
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
      const prose = parser.parse(readerMarkdown(markdown)).children.map(visibleText).join("\n");
      for (const { target } of matcher.tokens(visibleWikiLabels(prose.normalize("NFC")))) {
        if (target) ids.add(target);
      }
    }
    return { ...entry, characterIds: [...ids].sort() };
  }));
  return { characters, chapters };
}

export type CharacterNetworkData = Awaited<ReturnType<typeof buildCharacterNetwork>>;
