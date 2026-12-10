import type { Link, Parent, Root, RootContent, Text } from "mdast";
import Markdown from "react-markdown";
import { readerMarkdown } from "../lib/chapter-source";
import { nameMatcher } from "../lib/name-matches";

export type ChapterMention = { names: string[]; href: string };

function autoLinkMentions(mentions: ChapterMention[]) {
  const matcher = nameMatcher(mentions.map(({ names, href }) => ({ names, target: href })));

  return (tree: Root) => {
    const linked = new Set<string>();

    function transform(text: Text): RootContent[] {
      const value = text.value.normalize("NFC");
      const parts: RootContent[] = [];
      let start = 0;
      for (const { index, length, label: display, target: href } of matcher.tokens(value)) {
        if (index > start) parts.push({ type: "text", value: value.slice(start, index) });
        const label: Text = { type: "text", value: display };
        if (href && !linked.has(href)) {
          const link: Link = { type: "link", url: href, children: [label] };
          parts.push(link);
          linked.add(href);
        } else parts.push(label);
        start = index + length;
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
