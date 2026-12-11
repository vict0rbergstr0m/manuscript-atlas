/** The review of a coaching, voice, verdict, continuity, or plot logic run. */
import Link from "next/link";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import type { FindingView } from "../../../../lib/prose/findings-view";
import { readProject } from "../../../../lib/project-setup";
import { loadProseRun } from "../../../../lib/prose-runs";
import { formatProblem } from "../../../../lib/run-check";
import { RunError } from "../../../../lib/runs";
import { isStoryKind } from "../../../../lib/schema/findings";
import { merge } from "../../../../lib/schema/merge";
import { AiLabel, FindingCard } from "../../../prose/findings";
import { ApplyForm, CopyPrompt } from "../../forms";
import { kindLabels, runDate, runState } from "../../run-labels";
import { fullName } from "../../../../lib/schema/titles";

async function load(masterPath: string, id: string) {
  try {
    const [run, { setup, analysis, author }] = await Promise.all([loadProseRun(masterPath, id), readProject(masterPath)]);
    const { data } = merge(setup, analysis, author);
    return {
      run,
      names: {
        characters: new Map(data.characters.map((character) => [character.id, fullName(character)])),
        chapters: new Map(data.chapters.map((chapter) => [chapter.id, chapter.title])),
      },
    };
  } catch (error) {
    if (error instanceof RunError) notFound();
    throw error;
  }
}

export async function ProseRun({ masterPath, filename, id }: { masterPath: string; filename: string; id: string }) {
  const { run, names } = await load(masterPath, id);
  const { request, appliedAt, hasOutput, problems, review, report, revision, scope } = run;
  const reviewed = request.chapters.filter((chapter) => chapter.required);
  const blocking = problems.filter(({ own }) => !own);
  const story = isStoryKind(request.kind);
  const section = request.kind === "plot-logic" ? "plot-logic" : "contradictions";
  const where = story ? <Link href={`/story#${section}`}>Story</Link> : <Link href="/prose">Prose</Link>;

  return (
    <>
      <Link className="back" href="/updates">← Updates</Link>
      <header className="page-heading">
        <h1>{kindLabels[request.kind]}</h1>
        <p className="lede">Prepared {runDate(request.createdAt)} · {runState(run)}{appliedAt && ` ${runDate(appliedAt)}`}</p>
      </header>

      <div className="stack">
        <section className="panel" aria-labelledby="scope-heading">
          <h2 id="scope-heading">What this run is about</h2>
          {run.flags > 0 && <p>{run.flags} flagged sentences to give a verdict on.</p>}
          <ul className="setup-state-list">
            {reviewed.map((chapter) => (
              <li key={chapter.id}><Link href={story ? `/chapters/${chapter.id}` : `/prose/${chapter.id}`}>{chapter.number}. {chapter.title}</Link></li>
            ))}
          </ul>
          {run.note && <p>Your note for this run: {run.note}</p>}
          {scope?.passage && <blockquote className="finding-text">{scope.passage}</blockquote>}
          <p className="muted small">The agent reads copies kept in {run.directory}.</p>
        </section>

        {!appliedAt && run.prompt && (
          <section className="panel setup-form" aria-label="Prompt">
            <CopyPrompt prompt={run.prompt} />
          </section>
        )}

        {!appliedAt && (
          <section className="panel" aria-labelledby="check-heading">
            <h2 id="check-heading">Check</h2>
            {!hasOutput ? <p>Waiting for the agent to write out/findings.json.</p>
              : problems.length ? (
                <>
                  <p className="error">{problems.length} problem(s).{blocking.length ? " Ask the agent to fix them." : ""}</p>
                  <ul className="prose-items">{problems.map((problem, index) => <li key={index}>{formatProblem(problem)}</li>)}</ul>
                </>
              ) : <p role="status">The output passed every check.</p>}
            <p><a href={`/updates/runs/${request.id}`}>Check again</a></p>
          </section>
        )}

        {report && (
          <section className="panel run-report" aria-labelledby="report-heading">
            <h2 id="report-heading">The agent’s report</h2>
            <Markdown skipHtml components={{ img: () => null, h1: "h3", h2: "h3" }}>{report}</Markdown>
          </section>
        )}

        {appliedAt && (
          <section className="panel"><p>These notes are on the {where} page.</p></section>
        )}

        {!appliedAt && hasOutput && (
          <ApplyForm filename={filename} run={request.id} revision={revision}
            needsConfirmation={problems.some(({ own }) => own)} blocked={blocking.length > 0 || !review}
            effect={`Applying adds these notes to the ${story ? "Story page" : "Prose pages"}, after backing up the earlier ones to history/. Your manuscript is not changed.`}>
            {review && (
              <section className="panel" aria-labelledby="notes-heading">
                <h2 id="notes-heading">{review.findings.length} note(s) <AiLabel /></h2>
                <p className="muted small">
                  {review.replaced} earlier note(s) on the same ground are replaced; {review.kept} other(s) stay.
                </p>
                <ul className="finding-list" role="list">
                  {review.findings.map((finding) => (
                    <FindingCard key={finding.id} names={names}
                      finding={{ ...finding, dismissed: false, stale: false } as FindingView} />
                  ))}
                </ul>
              </section>
            )}
          </ApplyForm>
        )}
      </div>
    </>
  );
}
