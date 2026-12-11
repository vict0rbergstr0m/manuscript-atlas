import type { Link, Parent, PhrasingContent, Root, RootContent, Text } from "mdast";
import Markdown from "react-markdown";
import { commentMarker, markdownParser, markedMarkdown, paragraphLayout, plainWords } from "../lib/reader-text";
import { nameMatcher } from "../lib/name-matches";
import { countLabel } from "../lib/comments";
import { CommentedProse, CommentMarker } from "./chapter-comments";
import { GlossaryPreview } from "./glossary-preview";

export type ChapterMention = { names: string[]; href: string; definition?: string };

/** Lines shorter than this are taken as verse or an address, not as hard-wrapped prose. */
const shortLine = 55;

/** Keeps meaningful single line breaks: all of them in quoted letters and poems, and after short lines. */
function keepLineBreaks(tree: Root) {
  function walk(parent: Parent, quoted: boolean) {
    for (const node of parent.children as RootContent[]) {
      if (node.type === "paragraph") {
        let length = 0;
        node.children = node.children.flatMap((child): PhrasingContent[] => {
          if (child.type !== "text" || isMarker(child)) {
            length += "children" in child ? child.children.reduce((total, part) => total + ("value" in part ? part.value.length : 0), 0) : 0;
            return [child];
          }
          return child.value.split("\n").flatMap((line, index): PhrasingContent[] => {
            const keep = index > 0 && (quoted || length < shortLine);
            if (index > 0) length = 0;
            length += line.length;
            const text: Text = { type: "text", value: index > 0 && !keep ? ` ${line}` : line };
            return keep ? [{ type: "break" }, text] : [text];
          });
        });
      } else if ("children" in node) walk(node, quoted || node.type === "blockquote");
    }
  }
  walk(tree, false);
}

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
        if (node.type === "text") return isMarker(node) ? [node] : transform(node);
        if (node.type === "link") linked.add(node.url);
        else if ("children" in node && node.type !== "linkReference" && node.type !== "heading") walk(node);
        return [node];
      });
    }

    walk(tree);
  };
}

const isMarker = (node: object) => "data" in node && Boolean((node.data as { comment?: boolean } | undefined)?.comment);

/** Turns the comment marks in the text into elements of their own. */
function placeMarkers(parent: Parent) {
  parent.children = (parent.children as RootContent[]).flatMap((node): RootContent[] => {
    if ("children" in node) placeMarkers(node);
    if (node.type !== "text") return [node];
    return node.value.split(commentMarker).flatMap((part, index): RootContent[] => {
      // The split alternates between text and comment numbers.
      if (index % 2 === 0) return part ? [{ type: "text", value: part }] : [];
      return [{ type: "text", value: "", data: { comment: true, hName: "span", hProperties: { "data-comment": part } } } as RootContent];
    });
  });
}

/** A paragraph holding only comment marks is not prose: its marks join the paragraph after it, or before it. */
function foldMarkerParagraphs(nodes: RootContent[]) {
  let waiting: PhrasingContent[] = [];
  const result: RootContent[] = [];
  for (const node of nodes) {
    if (node.type === "paragraph" && node.children.some(isMarker) &&
        node.children.every((child) => isMarker(child) || (child.type === "text" && !child.value.trim()))) {
      waiting.push(...node.children.filter(isMarker));
      continue;
    }
    if (waiting.length) {
      // Marks stay on their own side of a scene break or quotation.
      const before = result.at(-1);
      const target = node.type === "paragraph" || node.type === "heading" ? node
        : before?.type === "paragraph" || before?.type === "heading" ? before : undefined;
      if (target === node) target.children.unshift(...waiting);
      else target?.children.push(...waiting);
      if (target) waiting = [];
    }
    result.push(node);
  }
  if (waiting.length) {
    const last = result.findLast((node) => node.type === "paragraph" || node.type === "heading");
    if (last) last.children.push(...waiting);
    else result.push({ type: "paragraph", children: waiting });
  }
  return result;
}

export function ChapterProse({ sources, mentions }: {
  sources: { markdown?: string; label?: string; message?: string }[];
  mentions: ChapterMention[];
}) {
  const previews = new Map(mentions.flatMap(({ href, definition }) => definition ? [[href, definition] as const] : []));
  const comments: string[] = [];
  const documents = sources.map(({ markdown }) => {
    if (markdown === undefined) return undefined;
    const marked = markedMarkdown(markdown, comments.length);
    comments.push(...marked.comments);
    return paragraphLayout(marked.markdown);
  });

  function readSources() {
    return (tree: Root) => {
      tree.children = sources.flatMap(({ label, message }, index): RootContent[] => {
        const document = documents[index];
        let nodes: RootContent[];
        if (document === undefined) {
          nodes = [{ type: "paragraph", children: [{ type: "text", value: label ? `${label} · ${message}` : message ?? "Source unavailable." }] }];
        } else {
          const parsed = markdownParser.parse(document);
          placeMarkers(parsed);
          nodes = foldMarkerParagraphs(parsed.children);
          if (label && nodes[0]?.type !== "heading") {
            nodes.unshift({ type: "heading", depth: 2, children: [{ type: "text", value: label.replace(/\.md$/i, "") }] });
          }
        }
        return index === 0 ? nodes : [{ type: "thematicBreak" }, ...nodes];
      });
      keepLineBreaks(tree);
    };
  }
  const summary = () => countLabel({ comments: comments.length, words: comments.reduce((total, text) => total + plainWords(text), 0) });

  return (
    <CommentedProse comments={comments} summary={summary()}>
    <article aria-label="Chapter text" className="chapter-prose">
      <Markdown skipHtml remarkPlugins={[readSources, () => autoLinkMentions(mentions)]} components={{
        h1: "h2",
        hr: () => <div role="separator" className="scene-break">***</div>,
        a: ({ node: _node, ...props }) => {
          const definition = previews.get(props.href ?? "");
          return definition && props.href ? <GlossaryPreview href={props.href} definition={definition}>{props.children}</GlossaryPreview>
            : <a {...props} />;
        },
        span: ({ node: _node, ...props }) => {
          const comment = (props as { "data-comment"?: string })["data-comment"];
          return comment === undefined ? <span {...props} /> : <CommentMarker index={Number(comment)} />;
        },
      }} />
    </article>
    </CommentedProse>
  );
}
