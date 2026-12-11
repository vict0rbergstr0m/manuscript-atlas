/** AI opinions about the prose, always labelled as such. */
import Link from "next/link";
import type { FindingView } from "../../lib/prose/findings-view";
import { triageTypes } from "../../lib/prose/triage";
import type { Verdict } from "../../lib/schema/findings";
import { openFindings } from "../../lib/story";
import { CopyRewrite, DismissButton } from "./finding-buttons";
import type { Editing } from "./words";

const labels: Record<string, string> = {
  telling: "Telling rather than showing",
  dialogue: "Dialogue",
  clarity: "Clarity",
  rhythm: "Rhythm",
  construction: "Sentences built alike",
  narration: "Narrator’s voice",
  speech: "Character’s speech",
  continuity: "Contradiction",
  "plot-logic": "Plot question",
  ...Object.fromEntries(triageTypes.map(({ id, label }) => [id, label])),
};

export const verdictLabels: Record<Verdict, string> = { problem: "Problem", intentional: "Looks intentional", unsure: "Unsure" };

export function AiLabel() {
  return <span className="ai-label">AI opinion</span>;
}

export function VerdictChip({ verdict }: { verdict: Verdict }) {
  return <span className={`verdict verdict-${verdict}`}>{verdictLabels[verdict]}</span>;
}

/** The verdict beside a flagged sentence in the statistics. */
export function FlagVerdict({ finding }: { finding?: FindingView }) {
  if (!finding?.verdict) return null;
  return (
    <p className="flag-verdict small">
      <AiLabel /> <VerdictChip verdict={finding.verdict} /> {finding.comment} <a href={`#${finding.id}`}>More</a>
    </p>
  );
}

type Names = { characters: Map<string, string>; chapters?: Map<string, string> };

/** Without `editing` the card is read only, as in a run's review. */
export function FindingCard({ finding, editing, names }: { finding: FindingView; editing?: Editing; names: Names }) {
  const { context, rewrite, otherQuote, otherChapterId, needs } = finding;
  const story = finding.kind === "continuity" || finding.kind === "plot-logic";
  const about = finding.quote.length > 60 ? `${finding.quote.slice(0, 60)}…` : finding.quote;
  const passage = context
    ? <p className="finding-text">{context.before}<mark>{context.quote}</mark>{context.after}</p>
    : <blockquote className="finding-text">{finding.quote}</blockquote>;
  return (
    <li className={story ? "finding finding-story" : "finding"} id={finding.id}>
      <p className="finding-head small">
        {names.chapters && <Link href={story ? `/chapters/${finding.chapterId}` : `/prose/${finding.chapterId}#${finding.id}`}>{names.chapters.get(finding.chapterId) ?? finding.chapterId}</Link>}
        <b>{labels[finding.type] ?? finding.type}</b>
        {finding.characterId && <span>{names.characters.get(finding.characterId) ?? finding.characterId}</span>}
        {finding.verdict && <VerdictChip verdict={finding.verdict} />}
        {finding.stale && <span className="status">Text changed</span>}
      </p>
      {story ? (
        <>
          <p className="finding-comment">{finding.comment}</p>
          <div className="finding-pair">
            <figure>
              <figcaption className="small muted">{names.chapters?.get(finding.chapterId) ?? "The passage"}</figcaption>
              {passage}
            </figure>
            {otherQuote && (
              <figure>
                <figcaption className="small muted">
                  {finding.kind === "continuity" ? "Disagrees with" : "Compare"}
                  {otherChapterId && names.chapters?.get(otherChapterId) ? ` (${names.chapters.get(otherChapterId)})` : ""}
                </figcaption>
                <blockquote className="finding-text">{otherQuote}</blockquote>
              </figure>
            )}
            {needs && (
              <div>
                <p className="small muted">To answer it, the book would need</p>
                <p className="small">{needs}</p>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {passage}
          <p className="finding-comment">{finding.comment}</p>
          {needs && <p className="small">To answer it, the book would need: {needs}</p>}
          {otherQuote && (
            <p className="small muted">Compare{otherChapterId && names.chapters?.get(otherChapterId) ? ` (${names.chapters.get(otherChapterId)})` : ""}: “{otherQuote}”</p>
          )}
        </>
      )}
      {rewrite && (
        <div className="finding-rewrite">
          <p className="small muted">A possible rewrite. Your file is not changed.</p>
          <p className="finding-text">{rewrite}</p>
          <CopyRewrite text={rewrite} />
        </div>
      )}
      {editing && <p className="finding-actions"><DismissButton editing={editing} id={finding.id} dismissed={finding.dismissed} about={about} /></p>}
    </li>
  );
}

function List({ findings, ...rest }: { findings: FindingView[]; editing?: Editing; names: Names }) {
  return <ul className="finding-list" role="list">{findings.map((finding) => <FindingCard key={finding.id} finding={finding} {...rest} />)}</ul>;
}

/** Open findings first; those judged intentional and those dismissed are folded away. */
export function FindingGroups({ findings, ...rest }: { findings: FindingView[]; editing?: Editing; names: Names }) {
  const open = openFindings(findings);
  const intentional = findings.filter((finding) => !finding.dismissed && finding.verdict === "intentional");
  const dismissed = findings.filter((finding) => finding.dismissed);
  return (
    <>
      {open.length ? <List findings={open} {...rest} /> : <p className="muted">Nothing open.</p>}
      {intentional.length > 0 && (
        <details className="prose-group">
          <summary>Looks intentional ({intentional.length})</summary>
          <List findings={intentional} {...rest} />
        </details>
      )}
      {dismissed.length > 0 && (
        <details className="prose-group">
          <summary>Dismissed by you ({dismissed.length}). Not raised again.</summary>
          <List findings={dismissed} {...rest} />
        </details>
      )}
    </>
  );
}
