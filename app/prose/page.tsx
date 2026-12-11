import type { Metadata } from "next";
import Link from "next/link";
import type { Inconsistency } from "../../lib/prose/consistency";
import { bookComments, commentTotals, countLabel } from "../../lib/comments";
import { loadComparisons } from "../../lib/comparisons";
import { requireManuscript } from "../../lib/manuscript";
import { bookStyle, loadProse } from "../../lib/prose/load";
import type { Flag } from "../../lib/prose/stats";
import { AuthorComparison } from "./compare";
import { BookConstruction } from "./construction";
import { AiOverview } from "./overview";
import { Estimate, formatRate, isHigh, metrics, one, PacingStrip, Sentences, StripKey, WatchList, whole } from "./parts";
import { WordButton } from "./words";

export const metadata: Metadata = { title: "Prose" };
export const dynamic = "force-dynamic";

const dialects = {
  US: "US spelling", UK: "UK spelling", mixed: "Mixed US and UK", unclear: "Not enough to tell",
};
const kinds: { type: Inconsistency["type"]; label: string }[] = [
  { type: "spelling", label: "Spelling" },
  { type: "name", label: "Names that may be misspelled" },
  { type: "hyphenation", label: "Hyphenation" },
  { type: "capitalization", label: "Capitals" },
];

/** The flags behind one inconsistency: the less used forms. */
function sentencesFor(item: Inconsistency, flags: Flag[]) {
  const stray = new Set(item.forms.slice(1).map(({ form }) => form.toLowerCase()));
  const first = item.forms[0].form.toLowerCase();
  return flags.filter((flag) => flag.type === item.type && flag.marks.some(([start, end]) => {
    const found = flag.sentence.slice(start, end).toLowerCase().replace(/’/g, "'").replace(/'s$|'$/, "");
    // Capitals differ only by case, so match the exact word.
    return item.type === "capitalization" ? found === first && flag.terms.includes(first) : stray.has(found);
  }));
}

export default async function ProsePage() {
  const { book, markdowns, chapters, unreadable, watch, ignored, editing, demo, ai, characterNames } = await loadProse();
  const comparisons = await loadComparisons();
  const manuscript = await requireManuscript();
  const comments = commentTotals(await bookComments(manuscript.data, manuscript.filename, manuscript.sourcePath));
  const stats = new Map(book.chapters.map((chapter) => [chapter.id, chapter]));
  const titles = new Map(chapters.map((chapter) => [chapter.id, `${chapter.number}. ${chapter.title}`]));
  const flags = book.chapters.flatMap((chapter) => chapter.flags);
  const open = new Map<string, number>();
  for (const finding of ai?.findings ?? []) {
    if (!finding.dismissed && finding.verdict !== "intentional") open.set(finding.chapterId, (open.get(finding.chapterId) ?? 0) + 1);
  }
  const raised = new Set(ai?.findings.map(({ chapterId }) => chapterId));
  const noted = Boolean(ai?.findings.length);
  const spikes = chapters.flatMap((chapter) => {
    const overused = stats.get(chapter.id)?.overused;
    return overused?.length ? [{ ...chapter, overused }] : [];
  });

  return (
    <div className="wide">
      <header className="page-heading">
        <h1>Prose</h1>
        <p className="lede">Counted from your text on this computer, without AI. These are things to look at, not faults, and there is no score.</p>
        {demo && <p className="muted">The demo has only short excerpts, so its numbers say little.</p>}
      </header>

      <p className="project-status"><Link href="/prose/comments">Your comments</Link> <span className="muted small">{countLabel(comments)}</span></p>

      {!book.words ? (
        <section className="panel"><p>No chapter text could be read. {unreadable[0]?.message}</p></section>
      ) : (
        <div className="stack">
          <section className="panel" aria-labelledby="summary-heading">
            <h2 id="summary-heading">The whole book</h2>
            <dl className="prose-figures">
              <div><dt>Words</dt><dd>{whole(book.words)}</dd><p>{book.chapters.length} chapters</p></div>
              <div><dt>Sentence length</dt><dd>{one(book.sentences.mean)}</dd><p>words on average, ±{one(book.sentences.deviation)}</p></div>
              <div><dt>Dialogue <Estimate /></dt><dd>{whole(book.totals.dialogue)}%</dd><p>of words inside quotes</p></div>
              <div><dt>Reading grade <Estimate /></dt><dd>{one(book.totals.grade)}</dd><p>reading ease {whole(book.totals.ease)} of 100</p></div>
              <div><dt>Spelling</dt><dd className="prose-word-figure">{dialects[book.dialect.verdict]}</dd><p>{book.dialect.us} US and {book.dialect.uk} UK spellings</p></div>
            </dl>
            <p className="muted small">Marked <Estimate />: dialogue, dialogue tags and passive voice are found by pattern, and reading grade and ease (Flesch) count syllables approximately.</p>
          </section>

          {ai && <AiOverview {...ai} titles={titles} editing={editing} characters={characterNames} />}

          <AuthorComparison yours={bookStyle(markdowns)} {...comparisons} />

          <section className="panel" aria-labelledby="chapters-heading">
            <h2 id="chapters-heading">Chapter by chapter</h2>
            <p className="muted small">Counts are per 1,000 words, except sticky sentences (share of sentences). Shaded cells are well above your book’s median. Open a chapter to see the sentences.</p>
            <div className="prose-table-scroll" tabIndex={0} role="region" aria-labelledby="chapters-heading">
              <table className="prose-table">
                <thead>
                  <tr>
                    <th scope="col">Chapter</th>
                    <th scope="col">Words</th>
                    <th scope="col">Sentence</th>
                    <th scope="col">Dialogue</th>
                    {metrics.map((metric) => <th scope="col" key={metric.id}>{metric.short}{"estimate" in metric && <> <Estimate /></>}</th>)}
                    {noted && <th scope="col">Open AI notes</th>}
                  </tr>
                </thead>
                <tbody>
                  {chapters.map((chapter) => {
                    const entry = stats.get(chapter.id);
                    return (
                      <tr key={chapter.id}>
                        <th scope="row"><Link href={`/prose/${chapter.id}`}>{titles.get(chapter.id)}</Link></th>
                        {entry ? (
                          <>
                            <td>{whole(entry.words)}</td>
                            <td>{one(entry.sentences.mean)}</td>
                            <td>{whole(entry.dialogue)}%</td>
                            {metrics.map((metric) => (
                              <td key={metric.id} data-high={isHigh(entry.rates[metric.id], book.medians.rates[metric.id]) || undefined}>
                                <Link href={`/prose/${chapter.id}?show=${metric.id}#detail`}>{formatRate(entry.rates[metric.id], metric.percent)}</Link>
                              </td>
                            ))}
                          </>
                        ) : <td colSpan={metrics.length + 3} className="muted">Text not readable</td>}
                        {noted && <td>{raised.has(chapter.id) ? <Link href={`/prose/${chapter.id}#ai`}>{open.get(chapter.id) ?? 0}</Link> : ""}</td>}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Book median</th>
                    <td />
                    <td>{one(book.medians.sentenceMean)}</td>
                    <td>{whole(book.medians.dialogue)}%</td>
                    {metrics.map((metric) => <td key={metric.id}>{formatRate(book.medians.rates[metric.id], metric.percent)}</td>)}
                    {noted && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <BookConstruction book={book} chapters={chapters} titles={titles} />

          <section className="panel" aria-labelledby="pacing-heading">
            <h2 id="pacing-heading">Pacing</h2>
            <StripKey />
            <ol className="prose-pacing" role="list">
              {chapters.map((chapter) => {
                const entry = stats.get(chapter.id);
                return entry && (
                  <li key={chapter.id}>
                    <Link href={`/prose/${chapter.id}`}>{titles.get(chapter.id)}</Link>
                    <PacingStrip lengths={entry.lengths} bins={120}
                      label={`Sentence lengths through ${chapter.title}: average ${one(entry.sentences.mean)} words`} />
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="pair">
            <section className="panel" aria-labelledby="consistency-heading">
              <h2 id="consistency-heading">Consistency</h2>
              {!book.inconsistencies.length && <p className="muted">No mixed spellings, hyphenation, capitals or name variants found.</p>}
              {kinds.map(({ type, label }) => {
                const items = book.inconsistencies.filter((item) => item.type === type);
                return items.length > 0 && (
                  <details key={type} className="prose-group">
                    <summary>{label} ({items.length})</summary>
                    <ul className="prose-items" role="list">
                      {items.map((item) => {
                        const found = sentencesFor(item, flags);
                        const word = (type === "name" ? item.forms.at(-1)! : item.forms[0]).form.toLowerCase();
                        return (
                          <li key={item.forms.map(({ form }) => form).join("|")}>
                            <WordButton editing={editing} list="ignored" word={word}>
                              <strong>{item.forms.map(({ form, count }) => `${form} (${count})`).join(" · ")}</strong>
                            </WordButton>
                            {item.note && <p className="muted small">{item.note}</p>}
                            {found.length > 0 && (
                              <details>
                                <summary>{found.length === 1 ? "1 sentence" : `${found.length} sentences`}</summary>
                                <Sentences flags={found.slice(0, 8)} titles={titles} />
                                {found.length > 8 && <p className="muted small">The first 8 are shown.</p>}
                              </details>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                );
              })}
            </section>

            <section className="panel" aria-labelledby="repeats-heading">
              <h2 id="repeats-heading">Repetition</h2>
              <details className="prose-group">
                <summary>Phrases used five times or more ({book.phrases.length})</summary>
                {book.phrases.length ? (
                  <p className="prose-terms">{book.phrases.map(({ phrase, count }) => (
                    <WordButton key={phrase} editing={editing} list="ignored" word={phrase}>{phrase} <b>{count}</b></WordButton>
                  ))}</p>
                ) : <p className="muted">No phrase is repeated that often.</p>}
              </details>
              <details className="prose-group">
                <summary>Words a chapter leans on more than the rest of the book ({spikes.length} chapters)</summary>
                {spikes.length ? (
                  <ul className="prose-items" role="list">
                    {spikes.map((chapter) => (
                      <li key={chapter.id}>
                        <Link href={`/prose/${chapter.id}?show=overused#detail`}>{titles.get(chapter.id)}</Link>
                        <p className="muted small">{chapter.overused.map(({ word, count }) => `${word} (${count})`).join(", ")}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="muted">Nothing stands out.</p>}
              </details>
            </section>
          </div>

          <WatchList editing={editing} watch={watch} ignored={ignored} />
        </div>
      )}
    </div>
  );
}
