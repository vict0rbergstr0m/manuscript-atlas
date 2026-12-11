/** Findings as the Prose pages show them: dismissed or not, still true to the text, and in context. Pure. */
import { containsQuote, squeeze, visibleText } from "../quote-match";
import { dismissedFindings, isStoryKind, type Dismissed, type Finding } from "../schema/findings";
import { chapterSections } from "./text";

export type FindingView = (Finding | (Dismissed & { id: string; verdict?: undefined; rewrite?: undefined; otherChapterId?: undefined; otherQuote?: string })) & {
  dismissed: boolean;
  /** The quoted words are no longer in the chapter. */
  stale: boolean;
  /** The paragraph around the quote, split at it. */
  context?: { before: string; quote: string; after: string };
};

/** `chapters` has an entry for every chapter of the project, null when its text cannot be read. */
export function viewFindings(findings: Finding[], status: Record<string, unknown>, chapters: Map<string, string[] | null>) {
  const dismissed = dismissedFindings(status);
  const stored = new Set(findings.map(({ id }) => id));
  const texts = new Map<string, { visible: string; paragraphs: string[] }>();
  const read = (id: string) => {
    const markdowns = chapters.get(id);
    if (!markdowns) return;
    let text = texts.get(id);
    if (!text) {
      texts.set(id, text = { visible: markdowns.map(visibleText).join(" "), paragraphs: chapterSections(markdowns).paragraphs });
    }
    return text;
  };
  // A dismissed finding that a restored backup no longer holds can still be brought back.
  const only = [...dismissed].flatMap(([id, record]) => stored.has(id) ? [] : [{ id, ...record }]);

  const views = [...findings, ...only].map((finding) => {
    const text = read(finding.chapterId);
    let stale = text ? !containsQuote(text.visible, finding.quote) : !chapters.has(finding.chapterId);
    // A story note is about every passage it quotes, so it is out of date as soon as one is gone.
    const { otherChapterId, otherQuote } = finding as Partial<Finding>;
    if (!stale && isStoryKind(finding.kind) && otherChapterId && otherQuote) {
      const other = read(otherChapterId);
      if (other) stale = !containsQuote(other.visible, otherQuote);
    }
    let context: FindingView["context"];
    let at = Number.MAX_SAFE_INTEGER;
    if (text && !stale) {
      const quote = [squeeze(finding.quote), visibleText(finding.quote)].find((part) => part && text.visible.includes(part))!;
      at = text.visible.indexOf(quote);
      const paragraph = text.paragraphs.find((entry) => squeeze(entry).includes(quote));
      if (paragraph) {
        const whole = squeeze(paragraph);
        const start = whole.indexOf(quote);
        context = { before: whole.slice(0, start), quote, after: whole.slice(start + quote.length) };
      }
    }
    return { view: { ...finding, dismissed: dismissed.has(finding.id), stale, context } as FindingView, at };
  });
  const order = [...chapters.keys()];
  return views.sort((a, b) => order.indexOf(a.view.chapterId) - order.indexOf(b.view.chapterId) || a.at - b.at)
    .map(({ view }) => view);
}
