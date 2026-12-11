import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadProse } from "../../../lib/prose/load";
import type { ChapterStats } from "../../../lib/prose/stats";
import { ChapterConstruction } from "../construction";
import { AiLabel, FindingGroups } from "../findings";
import { Runs } from "../openings";
import { Estimate, formatRate, metrics, one, PacingStrip, Sentences, StripKey, WatchList, whole } from "../parts";
import { WordButton } from "../words";

export const metadata: Metadata = { title: "Chapter prose" };
export const dynamic = "force-dynamic";

const extras = [
  { id: "run", label: "Runs of subject-first sentences", estimate: true,
    help: "Four or more narration sentences in a row that open with a pronoun, a name or the, a, his… The openings are highlighted; the grey lines are what comes before and after. Speech and scene breaks end a run." },
  { id: "overused", label: "Words this chapter leans on", help: "Words used at least four times as often here as in the rest of the book." },
  { id: "tag", label: "Dialogue tags", estimate: true,
    help: "The verb beside a quote, found by pattern. Listed sentences use something other than said or asked, or add an adverb." },
  { id: "long", label: "Very long sentences", help: "Sentences over 40 words." },
  { id: "sensory", label: "Sensory words", help: "Words for what can be seen, heard, touched, smelled and tasted, from a short list." },
  { id: "consistency", label: "Consistency", help: "Spellings, names, hyphenation and capitals that differ from the rest of the book." },
] as const;

const consistencyTypes = new Set(["spelling", "hyphenation", "capitalization", "name"]);
const pageSize = 50;

function flagsFor(chapter: ChapterStats, show: string) {
  if (show === "sensory") return chapter.sensoryExamples;
  return chapter.flags.filter((flag) => show === "consistency" ? consistencyTypes.has(flag.type) : flag.type === show);
}

function compare(value: number, median: number) {
  if (Math.abs(value - median) <= Math.max(median * .15, .5)) return "about usual";
  return value > median ? "above usual" : "below usual";
}

export default async function ChapterProsePage({ params, searchParams }: PageProps<"/prose/[chapterId]">) {
  const [{ chapterId }, query, prose] = await Promise.all([params, searchParams, loadProse()]);
  const { book, chapters, unreadable, watch, ignored, editing, ai, characterNames } = prose;
  const index = chapters.findIndex(({ id }) => id === chapterId);
  if (index < 0) notFound();
  const chapter = chapters[index];
  const stats = book.chapters.find(({ id }) => id === chapterId);
  const findings = ai?.findings.filter((finding) => finding.chapterId === chapterId) ?? [];
  const open = findings.filter((finding) => !finding.dismissed && finding.verdict !== "intentional").length;
  // Beside the statistics, only verdicts the author has not dismissed.
  const verdicts = new Map(findings.flatMap((finding) =>
    finding.flagKey && !finding.dismissed ? [[finding.flagKey, finding] as const] : []));

  const selected = [...metrics, ...extras].find(({ id }) => id === query.show);
  const flags = stats && selected ? flagsFor(stats, selected.id) : [];
  const shown = query.all ? flags : flags.slice(0, pageSize);
  const href = (show: string) => `/prose/${chapterId}?show=${show}#detail`;

  const termCounts = (type: string) => {
    if (!stats) return [];
    if (type === "overused") return stats.overused.map(({ word, count }) => [word, count] as const);
    if (type === "sensory") {
      return Object.keys(stats.sensory).flatMap((sense) => Object.entries(stats.terms[sense] ?? {}))
        .sort((a, b) => b[1] - a[1]).slice(0, 24);
    }
    if (type === "run" || type === "sticky" || type === "long" || type === "consistency") return [];
    return Object.entries(stats.terms[type] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 24);
  };

  const tagTotal = stats ? stats.tags.tagged : 0;
  const plain = stats ? (stats.tags.verbs.said ?? 0) + (stats.tags.verbs.asked ?? 0) : 0;

  return (
    <>
      <Link className="back" href="/prose">← Prose, whole book</Link>
      <header className="page-heading">
        <p className="eyebrow">Chapter {chapter.number}</p>
        <h1>{chapter.title}</h1>
        <p className="prose-links small">
          {chapters[index - 1] && <Link href={`/prose/${chapters[index - 1].id}`}>← Previous</Link>}
          <Link href={`/chapters/${chapter.id}`}>Read the chapter</Link>
          {findings.length > 0 && <a href="#ai">AI opinion ({open} open)</a>}
          {chapters[index + 1] && <Link href={`/prose/${chapters[index + 1].id}`}>Next →</Link>}
        </p>
      </header>

      {!stats ? (
        <section className="panel"><p>{unreadable.find(({ id }) => id === chapterId)?.message ?? "This chapter’s text could not be read."}</p></section>
      ) : (
        <div className="stack">
          <section className="panel" aria-labelledby="shape-heading">
            <h2 id="shape-heading">Shape</h2>
            <dl className="prose-figures">
              <div><dt>Words</dt><dd>{whole(stats.words)}</dd><p>{stats.sentences.count} sentences</p></div>
              <div><dt>Sentence length</dt><dd>{one(stats.sentences.mean)}</dd><p>book median {one(book.medians.sentenceMean)}</p></div>
              <div><dt>Sentence variety</dt><dd>±{one(stats.sentences.deviation)}</dd><p>book median ±{one(book.medians.sentenceDeviation)}</p></div>
              <div><dt>Paragraph length</dt><dd>{one(stats.paragraphs.mean)}</dd><p>±{one(stats.paragraphs.deviation)}, book median {one(book.medians.paragraphMean)}</p></div>
              <div><dt>Dialogue <Estimate /></dt><dd>{whole(stats.dialogue)}%</dd><p>book median {whole(book.medians.dialogue)}%</p></div>
              <div><dt>Reading grade <Estimate /></dt><dd>{one(stats.readability.grade)}</dd><p>book median {one(book.medians.grade)}; ease {whole(stats.readability.ease)}</p></div>
            </dl>
            <h3 className="subheading">Pacing</h3>
            <PacingStrip lengths={stats.lengths} label={`Sentence lengths in order. ${whole(stats.sentences.short)}% are up to 8 words, ${whole(stats.sentences.long)}% over 20.`} />
            <StripKey />
            <p className="small muted">{whole(stats.sentences.short)}% short, {whole(stats.sentences.medium)}% medium, {whole(stats.sentences.long)}% long. Longest: {stats.sentences.longest} words.</p>
          </section>

          <ChapterConstruction book={book} chapterId={chapterId} />

          <section aria-label="Statistics">
            <ul className="prose-cards" role="list">
              {metrics.map((metric) => (
                <li key={metric.id}>
                  <Link href={href(metric.id)} aria-current={selected?.id === metric.id || undefined}>
                    <span className="prose-card-label">{metric.label}{"estimate" in metric && <> <Estimate /></>}</span>
                    <strong>{formatRate(stats.rates[metric.id], metric.percent)}</strong>
                    <span>{metric.percent ? "of sentences" : "per 1,000 words"}</span>
                    <span>{compare(stats.rates[metric.id], book.medians.rates[metric.id])} (median {formatRate(book.medians.rates[metric.id], metric.percent)})</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="prose-links">
              {extras.map(({ id, label }) => {
                const count = id === "overused" ? stats.overused.length : flagsFor(stats, id).length;
                return <Link key={id} href={href(id)} aria-current={selected?.id === id || undefined}>{label} ({count})</Link>;
              })}
            </p>
          </section>

          <section className="panel" id="detail" aria-labelledby="detail-heading">
            {!selected ? (
              <>
                <h2 id="detail-heading">Sentences</h2>
                <p className="muted">Choose a statistic above to see the sentences behind it.</p>
              </>
            ) : (
              <>
                <h2 id="detail-heading">{selected.label}{"estimate" in selected && <> <Estimate /></>}</h2>
                <p className="muted small">{selected.help}</p>
                {selected.id === "tag" && (
                  <p>{stats.tags.quotes} quotes, {tagTotal} with a tag found. {tagTotal > 0 && `${whole(plain / tagTotal * 100)}% of tags are said or asked; ${stats.tags.withAdverb} add an adverb.`}</p>
                )}
                {selected.id === "sensory" && (
                  <p className="small">Per 1,000 words: {Object.entries(stats.sensory).map(([sense, rate]) => `${sense} ${one(rate)}`).join(", ")}. Book median for all five: {one(book.medians.rates.sensory)}.</p>
                )}
                {selected.id === "overused" && stats.overused.length > 0 && (
                  <p className="small">{stats.overused.map(({ word, rate, elsewhere }) => `${word}: ${one(rate)} here, ${one(elsewhere)} elsewhere`).join(" · ")} (per 1,000 words)</p>
                )}
                {termCounts(selected.id).length > 0 && (
                  <p className="prose-terms">{termCounts(selected.id).map(([word, count]) => (
                    <WordButton key={word} editing={editing} list={selected.id === "watch" ? "watch" : "ignored"} word={word}
                      remove={selected.id === "watch"}>{word} <b>{count}</b></WordButton>
                  ))}</p>
                )}
                {selected.id === "echo" && stats.phrases.length > 0 && (
                  <>
                    <h3>Repeated phrases</h3>
                    <p className="prose-terms">{stats.phrases.map(({ phrase, count }) => (
                      <WordButton key={phrase} editing={editing} list="ignored" word={phrase}>{phrase} <b>{count}</b></WordButton>
                    ))}</p>
                  </>
                )}
                {!flags.length ? <p className="muted">Nothing found in this chapter.</p> : selected.id === "run" ? <Runs runs={shown} verdicts={verdicts} /> : <Sentences flags={shown} verdicts={verdicts} />}
                {shown.length < flags.length && (
                  <p><Link href={`/prose/${chapterId}?show=${selected.id}&all=1#detail`}>Show all {flags.length} {selected.id === "run" ? "runs" : "sentences"}</Link></p>
                )}
              </>
            )}
          </section>

          {ai && (
            <section className="panel" id="ai" aria-labelledby="ai-heading">
              <h2 id="ai-heading">Notes on this chapter <AiLabel /></h2>
              <p className="muted small">What an AI made of the text, for you to weigh. These are not counts, and it can be wrong.</p>
              {ai.unreadable && <p className="error">The findings file could not be read.</p>}
              {findings.length > 0 ? <FindingGroups findings={findings} editing={editing} names={{ characters: characterNames }} />
                : <p className="muted">No AI notes for this chapter yet.</p>}
              <p className="prose-links">
                <Link href={`/prose/ask?chapter=${chapterId}`}>Ask an AI about this chapter</Link>
              </p>
            </section>
          )}

          <WatchList editing={editing} watch={watch} ignored={ignored} />
        </div>
      )}
    </>
  );
}
