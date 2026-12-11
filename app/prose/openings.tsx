/** How sentences open, drawn as one bar. Used on the server and in the author comparison. */
import type { FindingView } from "../../lib/prose/findings-view";
import type { Opening } from "../../lib/prose/construction";
import type { Flag } from "../../lib/prose/stats";
import Link from "next/link";
import { FlagVerdict } from "./findings";

/** In bar order: the three subject-first kinds (greens) come first, so their edge is the share. */
export const openings: { id: Opening; label: string; example: string }[] = [
  { id: "pronoun", label: "Pronoun", example: "She, It, They" },
  { id: "name", label: "Name", example: "a character or other name" },
  { id: "determiner", label: "The, a, his…", example: "The door, His hand" },
  { id: "conjunction", label: "And, but, then", example: "And, But, So, Then" },
  { id: "preposition", label: "Place or time phrase", example: "In the hall, That night" },
  { id: "subordinate", label: "As, when, if…", example: "As she turned, If he knew" },
  { id: "participle", label: "-ing phrase", example: "Turning, she…" },
  { id: "adverb", label: "Adverb", example: "Slowly, Then again, Of course" },
  { id: "other", label: "Other", example: "anything else, such as “Rain fell”" },
];

const percent = (value: number) => `${Math.round(value)}%`;

export function describeOpenings(values: Record<Opening, number>) {
  return openings.map(({ id, label }) => `${label} ${percent(values[id])}`).join(", ");
}

export function OpeningBar({ values, label }: { values: Record<Opening, number>; label: string }) {
  return (
    <div className="opening-bar" role="img" aria-label={`${label}: ${describeOpenings(values)}`}>
      {openings.map(({ id, label: name }) => values[id] > 0 && (
        <i key={id} className={`opening-${id}`} style={{ flexGrow: values[id] }} title={`${name}: ${percent(values[id])}`} />
      ))}
    </div>
  );
}

export function OpeningKey() {
  return (
    <ul className="opening-key small" role="list">
      {openings.map(({ id, label, example }) => (
        <li key={id} title={example}><i className={`opening-${id}`} aria-hidden="true" />{label}</li>
      ))}
    </ul>
  );
}

function Highlighted({ text, marks }: Pick<Flag, "marks"> & { text: string }) {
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

/** Each run with the sentence before and after it, and the openings marked. */
export function Runs({ runs, titles, verdicts }: {
  runs: Flag[]; titles?: Map<string, string>; verdicts?: Map<string, FindingView>;
}) {
  return (
    <ul className="prose-sentences prose-runs" role="list">
      {runs.map((run) => (
        <li key={run.key}>
          <p className="small muted">
            {titles && <><Link href={`/prose/${run.chapterId}?show=run#detail`}>{titles.get(run.chapterId)}</Link> · </>}
            {run.terms.length} sentences in a row
          </p>
          {run.earlier && <p className="prose-context">{run.earlier}</p>}
          <p className="prose-run"><Highlighted text={run.sentence} marks={run.marks} /></p>
          {run.later && <p className="prose-context">{run.later}</p>}
          <FlagVerdict finding={verdicts?.get(run.key)} />
        </li>
      ))}
    </ul>
  );
}
