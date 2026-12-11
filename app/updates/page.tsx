import type { Metadata } from "next";
import Link from "next/link";
import { comparableChapters, listBackups, listRuns, updateStatus } from "../../lib/runs";
import { PrepareForm, RestoreForm } from "./forms";
import { runProject } from "./project";
import { kindLabels, runDate, runState } from "./run-labels";
import { Unavailable } from "./unavailable";

export const metadata: Metadata = { title: "Updates" };
export const dynamic = "force-dynamic";

async function load(masterPath: string) {
  try {
    const [status, runs, backups] = await Promise.all([updateStatus(masterPath), listRuns(masterPath), listBackups(masterPath)]);
    return { status, runs, backups };
  } catch (error) {
    console.error("Could not load the update status", error);
    return null;
  }
}

export default async function UpdatesPage() {
  const project = await runProject();
  const loaded = "masterPath" in project ? await load(project.masterPath!) : null;

  return (
    <div className="wide">
      <header className="page-heading">
        <h1>Updates</h1>
        <p className="lede">Prepare a run, give its prompt to your AI, review the result, then apply it. The app calls no AI itself.</p>
      </header>
      {"message" in project ? <Unavailable reason={project.message!} />
        : !loaded ? <section className="panel"><p className="error">The project could not be read. Check Project settings.</p></section>
        : <Overview filename={project.filename!} {...loaded} />}
    </div>
  );
}

function Overview({ filename, status, runs, backups }: { filename: string } & NonNullable<Awaited<ReturnType<typeof load>>>) {
  const { analysed, changed, missing, unrecorded, categoriesChanged, chapters, revision, lackingStory } = status;
  const canUpdate = analysed && (changed.length > 0 || categoriesChanged);
  const pending = runs.find((run) => !run.appliedAt);
  const earlier = comparableChapters(chapters, runs);
  const compared = changed.some(({ lastRun }) => lastRun);

  return (
    <div className="updates-grid">
      <div className="stack">
        <section className="panel" aria-labelledby="changes-heading">
          <h2 id="changes-heading">Since the last analysis</h2>
          {!analysed && <p>This book has not been analyzed yet.</p>}
          {analysed && !changed.length && !missing.length && !unrecorded.length && !categoriesChanged && <p>No chapter or category has changed.</p>}
          {categoriesChanged && <p>Your categories changed. An update refits the plots to them.</p>}
          {analysed && changed.length > 0 && (
            <table className="data-table">
              <thead><tr><th scope="col">Chapter</th><th scope="col">State</th>{compared && <th scope="col">Text</th>}</tr></thead>
              <tbody>
                {changed.map(({ id, title, state, lastRun }) => (
                  <tr key={id}>
                    <th scope="row"><Link href={`/chapters/${id}`}>{title}</Link></th>
                    <td><span className="status">{state === "new" ? "New" : "Changed"}</span></td>
                    {compared && <td>{lastRun && <Link href={`/updates/diff?chapter=${id}`}>See what changed</Link>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {missing.length > 0 && (
            <p className="error">
              A file is missing or unreadable for {missing.length > 5 ? `${missing.length} chapters` : missing.map(({ title }) => title).join(", ")}.
              {" "}<Link href="/setup?settings=1">Fix it in Project settings</Link>.
            </p>
          )}
          {unrecorded.length > 0 && (
            <p className="muted">
              {unrecorded.length} analyzed chapter(s) have no record of the text the analysis read, so changes to them cannot be seen.
              If the analysis matches your text now, <Link href="/setup?settings=1">treat the current text as analyzed</Link>, or run a full analysis.
            </p>
          )}
          {lackingStory.length > 0 && (
            <p className="muted">
              {lackingStory.length} unchanged chapter(s) lack story details (scene purpose, story order, and story day or period, which the{" "}
              <Link href="/story">Story</Link> page uses). Adding them means the AI reads those chapters again, so it costs about as much as a full analysis.
            </p>
          )}
          <div className="manuscript-actions">
            {canUpdate && <PrepareForm filename={filename} kind="update" label="Prepare update run"
              backfill={lackingStory.length ? "offer" : undefined} places="offer" />}
            {!canUpdate && lackingStory.length > 0 && <PrepareForm filename={filename} kind="update" backfill="always"
              label="Add story details (reads the whole book)" />}
            {analysed && !canUpdate && <PrepareForm filename={filename} kind="update" places="always" secondary
              label="Propose place types, parents and conditions (reads the whole book)" />}
            <PrepareForm filename={filename} kind="initial" secondary={analysed}
              label={analysed ? "Prepare full analysis" : "Prepare first run"} />
          </div>
          {pending && (
            <p><Link href={`/updates/runs/${pending.request.id}`}>Continue the run from {runDate(pending.request.createdAt)}</Link>
              {" "}<span className="muted">{runState(pending)}</span></p>
          )}
        </section>

        <section className="panel" aria-labelledby="history-heading">
          <h2 id="history-heading">History</h2>
          {!runs.length && <p className="muted">No runs yet.</p>}
          {runs.length > 0 && (
            <table className="data-table">
              <thead><tr><th scope="col">Prepared</th><th scope="col">Kind</th><th scope="col" className="number">Chapters</th><th scope="col">State</th></tr></thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.request.id}>
                    <th scope="row"><Link href={`/updates/runs/${run.request.id}`}>{runDate(run.request.createdAt)}</Link></th>
                    <td>{kindLabels[run.request.kind]}</td>
                    <td className="number">{run.request.chapters.filter(({ required }) => required).length}</td>
                    <td><span className={run.appliedAt ? "muted" : "status"}>{runState(run)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {earlier.length > 0 && (
            <details>
              <summary>Compare a chapter’s versions</summary>
              <ul className="column-list" role="list">
                {earlier.map(({ id, title }) => <li key={id}><Link href={`/updates/diff?chapter=${id}`}>{title}</Link></li>)}
              </ul>
            </details>
          )}
        </section>
      </div>

      <div className="stack">
        <section className="panel" aria-labelledby="prose-runs-heading">
          <h2 id="prose-runs-heading">Prose</h2>
          <p><Link href="/prose/ask">Ask an AI about your prose</Link>: coaching, voice, or verdicts on the statistics.</p>
          <p><Link href="/story#contradictions">Check continuity</Link>: contradictions in the story, each with both passages quoted.</p>
          <p><Link href="/story#plot-logic">Look for plot holes</Link>: the questions a sceptical reader would ask.</p>
        </section>

        {backups.length > 0 && (
          <section className="panel" aria-labelledby="backups-heading">
            <h2 id="backups-heading">Backups</h2>
            <p className="muted">The analysis, or the AI’s notes, as they were before each apply or restore, in history/.</p>
            <table className="data-table">
              <thead><tr><th scope="col">Taken</th><th scope="col">Why</th><th scope="col"><span className="visually-hidden">Restore</span></th></tr></thead>
              <tbody>
                {backups.map(({ name, label }) => (
                  <tr key={name}>
                    <th scope="row">{name.slice(0, 10)} {name.slice(11, 13)}:{name.slice(13, 15)}</th>
                    <td>{label === "findings" ? "AI notes" : label === "apply" ? "Before an apply" : "Before a restore"}</td>
                    <td className="number">
                      <RestoreForm filename={filename} backup={name} revision={revision} label={name}
                        what={label === "findings" ? "set of AI notes" : "analysis"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
}
