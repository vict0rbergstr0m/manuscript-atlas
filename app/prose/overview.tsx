/** The AI's opinions for the whole book, on the Prose page. */
import Link from "next/link";
import type { FindingView } from "../../lib/prose/findings-view";
import { AiLabel, FindingGroups } from "./findings";
import type { Editing } from "./words";

export function AiOverview({ findings, unreadable, titles, characters, editing }: {
  findings: FindingView[]; unreadable: boolean; titles: Map<string, string>; characters: Map<string, string>; editing?: Editing;
}) {
  const open = findings.filter((finding) => !finding.dismissed && finding.verdict !== "intentional");
  const voice = findings.filter((finding) => finding.kind === "voice");
  const chapters = [...titles.keys()].filter((id) => findings.some((finding) => finding.chapterId === id));
  const changed = open.filter(({ stale }) => stale).length;
  return (
    <section className="panel" aria-labelledby="ai-heading">
      <h2 id="ai-heading">Notes from an AI <AiLabel /></h2>
      <p className="muted small">Coaching, voice checks and verdicts on the counts, from runs you applied. Opinions for you to weigh, not measurements.</p>
      {unreadable && <p className="error">The findings file could not be read. Restore a backup on Updates.</p>}
      {!findings.length ? <p className="muted">None yet.</p> : (
        <>
          <p>{open.length} open{changed > 0 && `, ${changed} on text that has since changed`}.</p>
          <ul className="setup-state-list">
            {chapters.map((id) => (
              <li key={id}>
                <Link href={`/prose/${id}#ai`}>{titles.get(id)}</Link>
                <span className="muted">{open.filter((finding) => finding.chapterId === id).length} open</span>
              </li>
            ))}
          </ul>
          {voice.length > 0 && (
            <details className="prose-group">
              <summary>Voice and speech, across the book ({voice.filter(({ dismissed }) => !dismissed).length})</summary>
              <FindingGroups findings={voice} editing={editing} names={{ characters, chapters: titles }} />
            </details>
          )}
        </>
      )}
      <p className="prose-links"><Link href="/prose/ask">Ask an AI about your prose</Link></p>
    </section>
  );
}
