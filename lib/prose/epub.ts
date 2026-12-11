/**
 * Reads the text of an EPUB for counting. Everything stays in memory: nothing in the archive is written
 * to disk, rendered or run, and only entries the book's own list names are unpacked.
 */
import path from "node:path";
import { inflateRawSync } from "node:zlib";

export class BookFileError extends Error {}

const limits = { entries: 5000, entry: 8 * 1024 * 1024, total: 40 * 1024 * 1024 };
const broken = "This EPUB could not be read. It may be damaged or protected (DRM).";

/** The archive's entries by name, each unpacked only when asked for. */
function openZip(archive: Buffer) {
  const lowest = Math.max(0, archive.length - 22 - 0xffff);
  let end = archive.length - 22;
  while (end >= lowest && archive.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < lowest) throw new BookFileError(broken);
  const count = archive.readUInt16LE(end + 10);
  if (count > limits.entries) throw new BookFileError("This EPUB has too many files inside it.");
  let at = archive.readUInt32LE(end + 16);

  const entries = new Map<string, { method: number; encrypted: boolean; size: number; offset: number }>();
  for (let index = 0; index < count; index++) {
    if (at + 46 > archive.length || archive.readUInt32LE(at) !== 0x02014b50) throw new BookFileError(broken);
    const nameLength = archive.readUInt16LE(at + 28);
    entries.set(archive.toString("utf8", at + 46, at + 46 + nameLength), {
      method: archive.readUInt16LE(at + 10),
      encrypted: (archive.readUInt16LE(at + 8) & 1) === 1,
      size: archive.readUInt32LE(at + 20),
      offset: archive.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }

  let unpacked = 0;
  return (name: string) => {
    const entry = entries.get(name);
    if (!entry) return;
    const { method, encrypted, size, offset } = entry;
    if (encrypted || (method !== 0 && method !== 8) || offset + 30 > archive.length ||
      archive.readUInt32LE(offset) !== 0x04034b50) throw new BookFileError(broken);
    const start = offset + 30 + archive.readUInt16LE(offset + 26) + archive.readUInt16LE(offset + 28);
    if (start + size > archive.length) throw new BookFileError(broken);
    const packed = archive.subarray(start, start + size);
    let contents;
    try {
      contents = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: limits.entry });
    } catch {
      throw new BookFileError(broken);
    }
    unpacked += contents.length;
    if (contents.length > limits.entry || unpacked > limits.total) throw new BookFileError("This EPUB is too large inside.");
    return contents.toString("utf8");
  };
}

const named: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "", mdash: "—", ndash: "–", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  agrave: "à", aacute: "á", acirc: "â", auml: "ä", ccedil: "ç", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë",
  iacute: "í", iuml: "ï", ntilde: "ñ", oacute: "ó", ocirc: "ô", ouml: "ö", uacute: "ú", uuml: "ü", aring: "å", oslash: "ø",
};

function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (match, code: string) => {
    if (code[0] !== "#") return named[code.toLowerCase()] ?? " ";
    const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
  });
}

type Tag = { name: string; closing: boolean; empty: boolean; attributes: string };

/** Walks the markup once, without building or running anything. Comments and declarations are skipped. */
function walk(markup: string, onText: (text: string) => void, onTag: (tag: Tag) => void) {
  let at = 0;
  while (at < markup.length) {
    const open = markup.indexOf("<", at);
    if (open < 0) break;
    onText(markup.slice(at, open));
    const closer = markup.startsWith("<!--", open) ? "-->" : markup.startsWith("<![CDATA[", open) ? "]]>" : ">";
    const close = markup.indexOf(closer, open + 1);
    if (close < 0) return;
    at = close + closer.length;
    const inside = markup.slice(open + 1, close);
    const tag = inside.match(/^(\/?)([a-z][\w:.-]*)/i);
    if (tag) {
      onTag({ name: tag[2].toLowerCase().replace(/^\w+:/, ""), closing: tag[1] === "/", empty: inside.endsWith("/"),
        attributes: inside.slice(tag[0].length) });
    }
  }
  onText(markup.slice(at));
}

const attribute = (attributes: string, name: string) => {
  const found = attributes.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  const value = found?.[1] ?? found?.[2];
  return value === undefined ? undefined : decode(value);
};

const blocks = new Set(["p", "div", "br", "li", "blockquote", "section", "article", "tr", "table", "ul", "ol", "pre", "hr", "body", "dt", "dd"]);
const unread = new Set(["head", "script", "style", "svg", "math", "nav", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "sup"]);
const matter = /(?:^|\s)(?:frontmatter|backmatter|toc|titlepage|halftitlepage|copyright-page|dedication|epigraph|acknowledgments|colophon|index|glossary|appendix|bibliography|endnotes|footnotes)(?:\s|$)/;
const matterName = /(?:^|[^a-z])(?:cover|title(?:page)?|halftitle|copyright|toc|contents|nav|dedication|ack(?:nowledge?ments?)?|about|colophon|imprint|index|glossary|appendix|bibliography|alsoby|also[-_]by|praise|adverts?|newsletter)(?:[^a-z]|$)/i;

/** The paragraphs of one XHTML document; none when it says it is front or back matter. */
export function markupParagraphs(markup: string) {
  const paragraphs = [""];
  let skipping: string | undefined;
  let depth = 0;
  let aside = false;
  walk(markup, (text) => {
    if (!skipping) paragraphs[paragraphs.length - 1] += decode(text.replace(/\s+/g, " "));
  }, ({ name, closing, empty, attributes }) => {
    if ((name === "body" || name === "section") && !closing && matter.test(attribute(attributes, "epub:type") ?? "")) aside = true;
    if (skipping) {
      if (name === skipping && !empty) depth += closing ? -1 : 1;
      if (!depth) skipping = undefined;
    } else if (unread.has(name) && !closing && !empty) {
      skipping = name;
      depth = 1;
    } else if (blocks.has(name)) paragraphs.push("");
  });
  return aside ? [] : paragraphs.map((paragraph) => paragraph.trim()).filter(Boolean);
}

function elements(markup: string) {
  const found: Tag[] = [];
  walk(markup, () => {}, (tag) => {
    if (!tag.closing) found.push(tag);
  });
  return found;
}

/** The book's paragraphs in reading order, one list per document, without evident front and back matter. */
export function epubChapters(archive: Buffer) {
  const read = openZip(archive);
  const container = read("META-INF/container.xml");
  const packagePath = container && elements(container).filter(({ name }) => name === "rootfile")
    .map(({ attributes }) => attribute(attributes, "full-path")).find(Boolean);
  const packageText = packagePath ? read(packagePath) : undefined;
  if (!packagePath || !packageText) throw new BookFileError(broken);

  const items = new Map<string, { href: string; properties: string; type: string }>();
  const spine: string[] = [];
  for (const { name, attributes } of elements(packageText)) {
    const id = attribute(attributes, "id");
    const href = attribute(attributes, "href");
    if (name === "item" && id && href) {
      items.set(id, { href, properties: attribute(attributes, "properties") ?? "", type: attribute(attributes, "media-type") ?? "" });
    }
    const reference = name === "itemref" && attribute(attributes, "linear") !== "no" ? attribute(attributes, "idref") : undefined;
    if (reference) spine.push(reference);
  }

  const chapters = [...new Set(spine)].flatMap((id) => {
    const item = items.get(id);
    if (!item || item.properties.includes("nav") || !/html/i.test(item.type)) return [];
    let href = item.href.split("#")[0];
    try {
      href = decodeURIComponent(href);
    } catch {
      // A literal % in a file name.
    }
    // Names are only looked up in the archive's own list, never used as paths on disk.
    const entry = path.posix.join(path.posix.dirname(packagePath), href);
    const stem = path.posix.basename(entry).replace(/\.\w+$/, "");
    if (matterName.test(stem) || matterName.test(id)) return [];
    const markup = read(entry);
    const paragraphs = markup ? markupParagraphs(markup) : [];
    return paragraphs.length ? [paragraphs] : [];
  });
  if (!chapters.length) throw new BookFileError("No readable text was found in this EPUB. It may be protected (DRM).");
  return chapters;
}
