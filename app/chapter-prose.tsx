import type { Link, Parent, Root, RootContent, Text } from "mdast";
import Markdown from "react-markdown";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { readerMarkdown } from "../lib/chapter-source";
import { nameMatcher } from "../lib/name-matches";
import { GlossaryPreview } from "./glossary-preview";

export type ChapterMention = { names: string[]; href: string; definition?: string };
const parser = unified().use(remarkParse);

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

export function ChapterProse({ sources, mentions }: {
  sources: { markdown?: string; label?: string; message?: string }[];
  mentions: ChapterMention[];
}) {
  const previews = new Map(mentions.flatMap(({ href, definition }) => definition ? [[href, definition] as const] : []));
  function readSources() {
    return (tree: Root) => {
      tree.children = sources.flatMap(({ markdown, label, message }, index): RootContent[] => {
        const nodes = markdown === undefined ? [{
          type: "paragraph" as const,
          children: [{ type: "text" as const, value: label ? `${label} · ${message}` : message ?? "Source unavailable." }],
        }] : parser.parse(readerMarkdown(markdown)).children;
        if (markdown !== undefined && label && nodes[0]?.type !== "heading") {
          nodes.unshift({ type: "heading", depth: 2, children: [{ type: "text", value: label.replace(/\.md$/i, "") }] });
        }
        return index === 0 ? nodes : [{ type: "thematicBreak" }, ...nodes];
      });
    };
  }

  return (
    <article aria-label="Chapter text" className="chapter-prose">
      <Markdown skipHtml remarkPlugins={[readSources, () => autoLinkMentions(mentions)]} components={{
        h1: "h2",
        a: ({ node: _node, ...props }) => {
          const definition = previews.get(props.href ?? "");
          return definition && props.href ? <GlossaryPreview href={props.href} definition={definition}>{props.children}</GlossaryPreview>
            : <a {...props} />;
        },
      }} />
    </article>
  );
}
