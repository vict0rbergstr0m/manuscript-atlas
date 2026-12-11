/** The sentence construction report, for the whole book and for one chapter. */
import Link from "next/link";
import type { BookStats } from "../../lib/prose/book";
import { runLength, type ShapeMeasure } from "../../lib/prose/construction";
import { OpeningBar, OpeningKey, openings } from "./openings";
import { Estimate, isHigh, one, whole } from "./parts";

export const shapeLabels: { id: ShapeMeasure; label: string; short: string; help: string }[] = [
  { id: "subjectFirst", label: "Subject first", short: "Subject first", help: "open with a pronoun, a name, or the, a, his…" },
  { id: "inRuns", label: `In runs of ${runLength}+`, short: `Runs ${runLength}+`, help: `sit in a run of ${runLength} or more subject-first sentences` },
  { id: "sameWord", label: "Same first word", short: "Same word", help: "start with the same word as the sentence before" },
  { id: "ing", label: "“, -ing” clause", short: "“, -ing”", help: "add a clause such as “, watching the door”" },
  { id: "joins", label: "“, and” / “, but”", short: "“, and”", help: "join with “, and” or “, but”" },
  { id: "unbroken", label: "No pause inside", short: "No pause", help: "have no comma, dash, colon or bracket inside" },
  { id: "short", label: "Short (7 words or fewer)", short: "Short", help: "are 7 words or fewer" },
  { id: "medium", label: "Medium (8 to 20)", short: "Medium", help: "are 8 to 20 words" },
  { id: "long", label: "Long (21 or more)", short: "Long", help: "are 21 words or more" },
];

/** Shaded in the chapter table: the ones where more of the same is worth a look. */
const watched = new Set<ShapeMeasure>(["subjectFirst", "inRuns", "sameWord", "ing"]);

export function WhatToLookFor() {
  return (
    <>
      <p className="muted small">
        Narration only: sentences that open inside quotation marks are left out. Opening with the subject (“She…”, “The
        door…”) is ordinary English, and a high share is normal. What a reader tends to notice is a long unbroken run of
        it, or the same word starting sentence after sentence. Short plain runs can also be exactly right, in a fight or a
        shock. There is no score.
      </p>
      <p className="muted small">
        <Estimate /> Openings are sorted by word lists and position, not by a grammar parser, so expect some mistakes. A
        subject without “the” or a name (“Rain fell”) counts as Other.
      </p>
    </>
  );
}

export function BookConstruction({ book, chapters, titles }: {
  book: BookStats; chapters: { id: string; title: string }[]; titles: Map<string, string>;
}) {
  const stats = new Map(book.chapters.map((chapter) => [chapter.id, chapter]));
  const written = chapters.flatMap((chapter) => {
    const entry = stats.get(chapter.id);
    return entry?.construction.narration ? [{ ...chapter, entry }] : [];
  });
  const runs = written.reduce((total, { entry }) => total + entry.construction.runs.length, 0);
  if (!written.length) return null;

  return (
    <section className="panel" aria-labelledby="construction-heading">
      <h2 id="construction-heading">Sentence construction <Estimate /></h2>
      <WhatToLookFor />
      <dl className="prose-figures">
        <div><dt>Subject first</dt><dd>{whole(book.shape.subjectFirst)}%</dd><p>of narration sentences</p></div>
        <div><dt>In runs of {runLength}+</dt><dd>{whole(book.shape.inRuns)}%</dd><p>{runs === 1 ? "1 run" : `${runs} runs`} in the book</p></div>
        <div><dt>Same first word</dt><dd>{whole(book.shape.sameWord)}%</dd><p>as the sentence before</p></div>
      </dl>
      <h3 className="subheading">How sentences open, chapter by chapter</h3>
      <OpeningKey />
      <p className="muted small">Green is subject first. The figure on the right is the share in runs; open a chapter to read them.</p>
      <ol className="opening-chapters" role="list">
        <li>
          <span title="Book median"><b>Median</b></span>
          <OpeningBar values={book.medians.shape.openings} label="Book median" />
          <span>{whole(book.medians.shape.inRuns)}%</span>
        </li>
        {written.map(({ id, title, entry }) => (
          <li key={id}>
            <Link href={`/prose/${id}`}>{titles.get(id)}</Link>
            <OpeningBar values={entry.shape.openings} label={title} />
            <Link href={`/prose/${id}?show=run#detail`} aria-label={`${whole(entry.shape.inRuns)}% in runs, ${entry.construction.runs.length} runs in ${title}`}
              data-high={isHigh(entry.shape.inRuns, book.medians.shape.inRuns) || undefined}>{whole(entry.shape.inRuns)}%</Link>
          </li>
        ))}
      </ol>
      <details className="prose-group">
        <summary>All the numbers by chapter</summary>
        <p className="muted small">Percent of narration sentences. Shaded cells are well above your book’s median.</p>
        <div className="prose-table-scroll" tabIndex={0} role="region" aria-label="Sentence construction by chapter">
          <table className="prose-table">
            <thead>
              <tr>
                <th scope="col">Chapter</th>
                {shapeLabels.map(({ id, short, help }) => <th scope="col" key={id} title={`Sentences that ${help}`}>{short}</th>)}
                {openings.map(({ id, label }) => <th scope="col" key={id}>Opens: {label}</th>)}
              </tr>
            </thead>
            <tbody>
              {written.map(({ id, entry }) => (
                <tr key={id}>
                  <th scope="row"><Link href={`/prose/${id}`}>{titles.get(id)}</Link></th>
                  {shapeLabels.map(({ id: measure }) => (
                    <td key={measure} data-high={(watched.has(measure) && isHigh(entry.shape[measure], book.medians.shape[measure])) || undefined}>
                      {one(entry.shape[measure])}
                    </td>
                  ))}
                  {openings.map(({ id: type }) => <td key={type}>{one(entry.shape.openings[type])}</td>)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Book median</th>
                {shapeLabels.map(({ id }) => <td key={id}>{one(book.medians.shape[id])}</td>)}
                {openings.map(({ id }) => <td key={id}>{one(book.medians.shape.openings[id])}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      </details>
    </section>
  );
}

export function ChapterConstruction({ book, chapterId }: { book: BookStats; chapterId: string }) {
  const chapter = book.chapters.find(({ id }) => id === chapterId);
  if (!chapter) return null;
  const { construction, shape } = chapter;
  const repeated = Object.entries(construction.repeated).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return (
    <section className="panel" aria-labelledby="construction-heading">
      <h2 id="construction-heading">Sentence construction <Estimate /></h2>
      {!construction.narration ? <p className="muted">No narration sentences were found in this chapter.</p> : (
        <>
          <WhatToLookFor />
          <OpeningKey />
          <div className="opening-compare">
            <p className="small">This chapter</p>
            <OpeningBar values={shape.openings} label="This chapter" />
            <p className="small">Book median</p>
            <OpeningBar values={book.medians.shape.openings} label="Book median" />
          </div>
          <dl className="prose-figures">
            {shapeLabels.map(({ id, label }) => (
              <div key={id}><dt>{label}</dt><dd>{whole(shape[id])}%</dd><p>book median {whole(book.medians.shape[id])}%</p></div>
            ))}
          </dl>
          <p className="small muted">
            {construction.narration} narration sentences.
            {repeated.length > 0 && ` Most often repeated as a first word: ${repeated.map(([word, count]) => `${word} (${count})`).join(", ")}.`}
          </p>
          <p className="small">
            {construction.runs.length
              ? <Link href={`/prose/${chapterId}?show=run#detail`}>Read the {construction.runs.length === 1 ? "run" : `${construction.runs.length} runs`} of {runLength} or more subject-first sentences</Link>
              : `No run of ${runLength} or more subject-first sentences.`}
          </p>
          <details className="prose-group">
            <summary>Openings as numbers</summary>
            <dl className="opening-numbers small">
              {openings.map(({ id, label, example }) => (
                <div key={id}>
                  <dt>{label} <span className="muted">({example})</span></dt>
                  <dd>{construction.openings[id]} · {one(shape.openings[id])}%, book median {one(book.medians.shape.openings[id])}%</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </section>
  );
}
