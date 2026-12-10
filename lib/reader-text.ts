import "server-only";
import type { RootContent } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { readerMarkdown } from "./chapter-source";
import { visibleWikiLabels } from "./name-matches";

const parser = unified().use(remarkParse);

export function readerText(markdown: string, includeHeadings = false) {
  function visibleText(node: RootContent): string {
    if (node.type === "text") return node.value.replace(/\r?\n[ \t]*/g, " ");
    if (node.type === "break") return " ";
    if (node.type === "inlineCode" || node.type === "image" || node.type === "imageReference") return "\n";
    if ((!includeHeadings && node.type === "heading") || node.type === "footnoteDefinition") return "";
    if ("children" in node) {
      const joiner = node.type === "paragraph" || node.type === "heading" || node.type === "emphasis" || node.type === "strong" ||
        node.type === "link" || node.type === "linkReference" ? "" : "\n";
      return node.children.map(visibleText).join(joiner);
    }
    return "";
  }
  const prose = parser.parse(readerMarkdown(markdown)).children.map(visibleText).join("\n");
  return visibleWikiLabels(prose.normalize("NFC"));
}
