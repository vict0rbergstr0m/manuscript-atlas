import type { Link, Parent, Root, RootContent, Text } from "mdast";
import Markdown from "react-markdown";
import { readerMarkdown } from "../lib/chapter-source";

export type ChapterMention = { names: string[]; href: string };

function escapePattern(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function autoLinkMentions(mentions: ChapterMention[]) {
  const targets = new Map<string, Set<string>>();
  for (const { names, href } of mentions) {
    for (const name of names) {
      const match = name.normalize("NFC");
      const links = targets.get(match) ?? new Set<string>();
      links.add(href);
      targets.set(match, links);
    }
  }

  const alternatives = [...targets.keys()].sort((a, b) => b.length - a.length).map(escapePattern);
  const wiki = String.raw`\[\[([^|\]\r\n]+)(?:\|([^\]\r\n]+))?\]\]`;
  const name = alternatives.length ? String.raw`|(?<![\p{L}\p{M}\p{N}_])(?:${alternatives.join("|")})(?![\p{L}\p{M}\p{N}_])` : "";
  const pattern = new RegExp(wiki + name, "gu");

  return (tree: Root) => {
    const linked = new Set<string>();

    function transform(text: Text): RootContent[] {
      const value = text.value.normalize("NFC");
      const parts: RootContent[] = [];
      let start = 0;
      for (const match of value.matchAll(pattern)) {
        const [token, wikiTarget, wikiLabel] = match;
        const index = match.index;
        const display = wikiLabel ?? wikiTarget ?? token;
        const choices = targets.get((wikiTarget ?? token).trim());
        const href = choices?.size === 1 ? choices.values().next().value : undefined;
        if (index > start) parts.push({ type: "text", value: value.slice(start, index) });
        const label: Text = { type: "text", value: display };
        if (href && !linked.has(href)) {
          const link: Link = { type: "link", url: href, children: [label] };
          parts.push(link);
          linked.add(href);
        } else parts.push(label);
        start = index + token.length;
      }
      if (!parts.length) return [text];
      if (start < value.length) parts.push({ type: "text", value: value.slice(start) });
      return parts;
    }

    function walk(parent: Parent) {
      parent.children = parent.children.flatMap((node) => {
        if (node.type === "text") return transform(node);
        if (node.type === "link") linked.add(node.url);
        else if ("children" in node && node.type !== "linkReference" && node.type !== "heading") walk(node);
        return [node];
      });
    }

    walk(tree);
  };
}

export function ChapterProse({ markdown, mentions }: { markdown: string; mentions: ChapterMention[] }) {
  return (
    <article aria-label="Chapter text" className="chapter-prose">
      <Markdown skipHtml remarkPlugins={[() => autoLinkMentions(mentions)]} components={{ h1: "h2" }}>
        {readerMarkdown(markdown)}
      </Markdown>
    </article>
  );
}
