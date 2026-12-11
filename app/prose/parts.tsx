import Link from "next/link";
import type { FindingView } from "../../lib/prose/findings-view";
import type { Flag } from "../../lib/prose/stats";
import { FlagVerdict } from "./findings";
import { AddWord, WordButton, type Editing } from "./words";

export const metrics = [
  { id: "adverb", label: "Adverbs", short: "Adverbs", percent: false, help: "Words ending in -ly, apart from ones that are not adverbs." },
  { id: "passive", label: "Passive voice", short: "Passive", percent: false, estimate: true,
    help: "A form of “to be” followed by a past participle. Found by pattern, so some are wrong and some are missed." },
  { id: "filler", label: "Filler words", short: "Filler", percent: false,
    help: "Words such as just, really, very, or began to, in narration only. Dialogue is left alone." },
  { id: "filter", label: "Filter words", short: "Filter", percent: false,
    help: "Saw, felt, noticed, wondered and the like, in narration only. They put a character between the reader and the scene." },
  { id: "echo", label: "Echoes", short: "Echoes", percent: false,
    help: "An uncommon word used again within 40 words, in narration. Names, glossary terms and the book’s recurring words are skipped." },
  { id: "watch", label: "Watch words", short: "Watch", percent: false, help: "The words and phrases you chose to watch." },
  { id: "sticky", label: "Sticky sentences", short: "Sticky", percent: true,
    help: "Sentences of 12 words or more where at least 60% are glue words (the, of, was, to). The glue words are highlighted." },
] as const;

export type MetricId = (typeof metrics)[number]["id"];

export const one = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const whole = (value: number) => Math.round(value).toLocaleString("en-US");

export function formatRate(value: number, percent: boolean) {
  return percent ? `${one(value)}%` : one(value);
}

/** Well above the book's usual, not merely above it. */
export function isHigh(value: number, median: number) {
  return value > median * 1.5 && value - median > 1;
}

export function Estimate() {
  return <abbr className="prose-estimate" title="An estimate found by pattern">est.</abbr>;
}

function path(heights: number[], pick: (value: number) => boolean) {
  return heights.map((value, index) => pick(value)
    ? `M${index} 40v-${Math.max(2, Math.min(value, 50) * .8).toFixed(1)}h.85v${Math.max(2, Math.min(value, 50) * .8).toFixed(1)}z` : "").join("");
}

/** One bar per sentence, in order. With `bins`, neighbouring sentences are averaged. */
export function PacingStrip({ lengths, bins, label }: { lengths: number[]; bins?: number; label: string }) {
  let values = lengths;
  if (bins && lengths.length > bins) {
    values = Array.from({ length: bins }, (_, index) => {
      const part = lengths.slice(Math.floor(index * lengths.length / bins), Math.floor((index + 1) * lengths.length / bins));
      return part.reduce((a, b) => a + b, 0) / part.length;
    });
  }
  return (
    <svg className="prose-strip" viewBox={`0 0 ${Math.max(values.length, 1)} 40`} preserveAspectRatio="none" role="img" aria-label={label}>
      <path className="prose-bar-short" d={path(values, (value) => value <= 8)} />
      <path className="prose-bar-medium" d={path(values, (value) => value > 8 && value <= 20)} />
      <path className="prose-bar-long" d={path(values, (value) => value > 20)} />
    </svg>
  );
}

export function StripKey() {
  return (
    <p className="prose-key small muted">
      Taller bars are longer sentences:
      <span><i className="prose-bar-short" />up to 8 words</span>
      <span><i className="prose-bar-medium" />9–20</span>
      <span><i className="prose-bar-long" />over 20</span>
    </p>
  );
}

function Marked({ text, marks }: { text: string; marks: Flag["marks"] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [start, end] of marks) {
    if (start < at) continue;
    parts.push(text.slice(at, start), <mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

export function Sentences({ flags, titles, verdicts }: {
  flags: Flag[]; titles?: Map<string, string>; verdicts?: Map<string, FindingView>;
}) {
  return (
    <ul className="prose-sentences" role="list">
      {flags.map((flag) => (
        <li key={flag.key}>
          {titles && <Link className="small" href={`/prose/${flag.chapterId}`}>{titles.get(flag.chapterId)}</Link>}
          {flag.earlier && <p className="muted small">Earlier: {flag.earlier}</p>}
          <p className="prose-sentence"><Marked text={flag.sentence} marks={flag.marks} /></p>
          <FlagVerdict finding={verdicts?.get(flag.key)} />
        </li>
      ))}
    </ul>
  );
}

export function WatchList({ editing, watch, ignored }: { editing?: Editing; watch: string[]; ignored: string[] }) {
  return (
    <section className="panel prose-words" aria-labelledby="words-heading">
      <h2 id="words-heading">Your words</h2>
      {!editing && <p className="muted">Watch words and ignored words are kept in your author file, which this project does not have, so they cannot be changed here.</p>}
      {editing && (
        <>
          <h3>Watching</h3>
          {watch.length ? (
            <p className="prose-terms">{watch.map((word) => <WordButton key={word} editing={editing} list="watch" word={word} remove>{word}</WordButton>)}</p>
          ) : <p className="muted small">No watch words yet. Add the words you know you lean on.</p>}
          <AddWord editing={editing} list="watch" label="Watch a word or phrase" />
          <h3>Ignored</h3>
          {ignored.length ? (
            <p className="prose-terms">{ignored.map((word) => <WordButton key={word} editing={editing} list="ignored" word={word} remove>{word}</WordButton>)}</p>
          ) : <p className="muted small">Nothing ignored. Use Ignore next to a word to stop it being flagged.</p>}
        </>
      )}
    </section>
  );
}
