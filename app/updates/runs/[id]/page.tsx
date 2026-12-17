import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Markdown from "react-markdown";
import { formatProblem } from "../../../../lib/run-check";
import { findRun, loadRun, RunError } from "../../../../lib/runs";
import { isProseKind } from "../../../../lib/schema/findings";
import { ProseRun } from "./prose-run";
import { conflictId, type Conflict, type Section } from "../../../../lib/schema/run-diff";
import { fieldLabel, showValue, type ValueNames } from "../../../../lib/edit-labels";
import { buildPlaces } from "../../../../lib/places";
import { merge } from "../../../../lib/schema/merge";
import { readProject } from "../../../../lib/project-setup";
import { ApplyForm, CancelRunForm, CopyPrompt } from "../../forms";
import { RunCheck, RunFolder } from "../../run-status";
import { runProject } from "../../project";
import { kindLabels, runDate, runState } from "../../run-labels";
import { Unavailable } from "../../unavailable";

export const metadata: Metadata = { title: "Run" };
export const dynamic = "force-dynamic";

async function load(masterPath: string, id: string) {
  try {
    const [run, { setup, analysis, author }] = await Promise.all([loadRun(masterPath, id), readProject(masterPath)]);
    const { data } = merge(setup, analysis, author);
    const entries = <T,>(list: T[], pair: (entry: T) => [string, string]) => Object.fromEntries(list.map(pair));
    const names: ValueNames = {
      categories: entries(setup.categories, ({ id, name }) => [id, name]),
      characters: entries(data.characters, ({ id, name }) => [id, name]),
      // A place of scene labels has the ID its location would get, so a run that makes it one can name it.
      locations: { ...entries([...buildPlaces(data).places.values()].filter(({ mapLocationId }) => !mapLocationId), ({ id, name }) => [id, name]),
        ...entries(data.map?.locations ?? [], ({ id, name }) => [id, name]) },
      chapters: entries(data.chapters, ({ id, title }) => [id, title]),
      scenes: entries(data.scenes, ({ id, title }) => [id, title]),
    };
    return { run, names };
  } catch (error) {
    if (error instanceof RunError) notFound();
    throw error;
  }
}

function Records({ section, names }: { section: Section; names: ValueNames }) {
  const { title, added, changed, removed } = section;
  const counts = [[added.length, "added"], [changed.length, "changed"], [removed.length, "retired or removed"]]
    .filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(", ");
  return (
    <details className="prose-group">
      <summary>{title}: {counts}</summary>
      <ul className="prose-items" role="list">
        {added.map(({ id, label }) => <li key={`a-${id}`}><span className="status">Added</span> {label}</li>)}
        {removed.map(({ id, label, reason, replacedBy }) => (
          <li key={`r-${id}`}>
            <span className="status">Removed</span> {label}
            {(reason || replacedBy) && <p className="muted small">{reason}{replacedBy && ` Replaced by ${replacedBy}.`}</p>}
          </li>
        ))}
        {changed.map(({ id, label, fields }) => (
          <li key={`c-${id}`}>
            <span className="status">Changed</span> {label}
            <dl className="run-fields">
              {fields.map(({ field, before, after }) => (
                <div key={field}>
                  <dt>{fieldLabel(field)}</dt>
                  <dd><del>{showValue(before, field, names)}</del> <ins>{showValue(after, field, names)}</ins></dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** A places run's merges and removals, each ticked to apply, so one can be turned down without the rest. */
function Decisions({ decisions }: { decisions: NonNullable<Awaited<ReturnType<typeof load>>["run"]["decisions"]> }) {
  const { merges, removals } = decisions;
  const box = (key: string, label: string) => (
    <label className="upgrade-check">
      <input type="hidden" name="decision-listed" value={key} />
      <input type="checkbox" name="decision-apply" value={key} defaultChecked /> <span>{label}</span>
    </label>
  );
  return (
    <>
      {merges.length > 0 && (
        <section className="panel" aria-labelledby="merges-heading">
          <h2 id="merges-heading">Merges ({merges.length})</h2>
          <p className="muted">Each place is shown as part of the one it merges into. You can undo a merge later from the place it went into.</p>
          <ul className="prose-items" role="list">
            {merges.map(({ id, name, intoName, reason, quote, notes }) => (
              <li key={id}>
                {box(`merge:${id}`, `${name} into ${intoName}`)}
                <p className="muted small">{reason}{quote && <> “{quote}”</>}</p>
                {notes?.map((note) => <p key={note} className="muted small">{note.charAt(0).toUpperCase() + note.slice(1)}{note.endsWith(".") ? "" : "."}</p>)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {removals.length > 0 && (
        <section className="panel" aria-labelledby="removals-heading">
          <h2 id="removals-heading">Removals ({removals.length})</h2>
          <p className="muted">Each is hidden, and what lay inside it moves up. You can bring it back under Your changes.</p>
          <ul className="prose-items" role="list">
            {removals.map(({ id, name, reason, notes }) => (
              <li key={id}>
                {box(`remove:${id}`, name)}
                <p className="muted small">{reason}</p>
                {notes?.map((note) => <p key={note} className="muted small">{note.charAt(0).toUpperCase() + note.slice(1)}{note.endsWith(".") ? "" : "."}</p>)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** A place the run found only in scene labels has no map entry yet, so the review cannot name it; the page's place list can. */
function conflictLabel({ key, label }: Conflict, names: ValueNames) {
  return label === key && key.startsWith("location:") ? names.locations[key.slice("location:".length)] ?? label : label;
}

function Conflicts({ conflicts, names }: { conflicts: Conflict[]; names: ValueNames }) {
  return (
    <section className="panel" aria-labelledby="conflicts-heading">
      <h2 id="conflicts-heading">Where the AI differs from your edits ({conflicts.length})</h2>
      <p className="muted">Your value stays unless you choose the AI’s.</p>
      {conflicts.map((conflict) => (
        <fieldset key={conflictId(conflict)} className="run-conflict">
          <legend>{conflictLabel(conflict, names)} · {fieldLabel(conflict.field, names)}</legend>
          <label><input type="radio" name={`conflict:${conflictId(conflict)}`} value="mine" defaultChecked />
            Keep mine: {showValue(conflict.mine, conflict.field, names)}</label>
          <label><input type="radio" name={`conflict:${conflictId(conflict)}`} value="ai" />
            Use the AI’s: {showValue(conflict.ai, conflict.field, names)}</label>
        </fieldset>
      ))}
    </section>
  );
}

export default async function RunPage({ params }: PageProps<"/updates/runs/[id]">) {
  const { id } = await params;
  const project = await runProject();
  if ("message" in project) return <Unavailable reason={project.message!} />;
  const found = await findRun(project.masterPath!, id).catch((error) => {
    if (error instanceof RunError) notFound();
    throw error;
  });
  if (isProseKind(found.request.kind)) return <ProseRun masterPath={project.masterPath!} filename={project.filename!} id={id} />;
  const { run, names } = await load(project.masterPath!, id);
  const { request, appliedAt, cancelledAt, progress, problems, review, report, revision, decisions } = run;
  const required = request.chapters.filter((chapter) => chapter.required);
  const blocking = problems.filter(({ own }) => !own);

  return (
    <>
      <Link className="back" href="/updates">← Updates</Link>
      <header className="page-heading">
        <h1>{kindLabels[request.kind]}</h1>
        <p className="lede">Prepared {runDate(request.createdAt)} · {runState(run)}{appliedAt && ` ${runDate(appliedAt)}`}{!appliedAt && cancelledAt && ` ${runDate(cancelledAt)}`}</p>
      </header>

      <div className="stack">
        <section className="panel" aria-labelledby="scope-heading">
          <h2 id="scope-heading">Chapters in this run</h2>
          {required.length ? (
            <ul className="setup-state-list">
              {required.map((chapter) => (
                <li key={chapter.id}>
                  <Link href={`/chapters/${chapter.id}`}>{chapter.number}. {chapter.title}</Link>
                  <Link href={`/updates/diff?chapter=${chapter.id}&from=${request.id}&to=current`}>Compare with the text now</Link>
                </li>
              ))}
            </ul>
          ) : <p>{request.kind === "places" ? "This run reads the whole book for its places only, and changes no chapter." : "No chapter text changed; this run refits the plots to your categories."}</p>}
          <RunFolder id={request.id} location={run.location} />
        </section>

        {!appliedAt && !cancelledAt && run.prompt && (
          <section className="panel setup-form" aria-label="Prompt">
            <CopyPrompt prompt={run.prompt} />
          </section>
        )}

        {!appliedAt && !cancelledAt && <RunCheck id={request.id} progress={progress} problems={problems} remote={run.location.relative !== undefined} />}

        {report && (
          <section className="panel run-report" aria-labelledby="report-heading">
            <h2 id="report-heading">The agent’s report</h2>
            <Markdown skipHtml components={{ img: () => null, h1: "h3", h2: "h3" }}>{report}</Markdown>
          </section>
        )}

        {!appliedAt && !cancelledAt && progress.stage === "complete" && (
          <ApplyForm filename={project.filename!} run={request.id} revision={revision}
            needsConfirmation={problems.some(({ own }) => own)} blocked={blocking.length > 0 || !review}>
            {review && (
              <>
                <section className="panel" aria-labelledby="changes-heading">
                  <h2 id="changes-heading">What applying changes</h2>
                  {!review.sections.length && <p className="muted">No record changes.</p>}
                  {review.sections.map((section) => <Records key={section.title} section={section} names={names} />)}
                </section>
                {decisions && <Decisions decisions={decisions} />}
                {review.kept.length > 0 && (
                  <section className="panel" aria-labelledby="kept-heading">
                    <h2 id="kept-heading">Kept as you set them ({review.kept.length})</h2>
                    <p className="muted">The AI proposed other values for these places. Yours stay.</p>
                    <ul className="prose-items" role="list">
                      {review.kept.map(({ id, label, fields }) => (
                        <li key={id}>{label}
                          <dl className="run-fields">
                            {fields.map(({ field, mine, proposed }) => (
                              <div key={field}>
                                <dt>{fieldLabel(field)}</dt>
                                <dd>{showValue(mine, field, names)} <span className="muted">(not {showValue(proposed, field, names)})</span></dd>
                              </div>
                            ))}
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {review.conflicts.length > 0 && <Conflicts conflicts={review.conflicts} names={names} />}
                {review.orphans.length > 0 && (
                  <section className="panel" aria-labelledby="orphans-heading">
                    <h2 id="orphans-heading">Your edits without a record</h2>
                    <p className="muted">These stay in your author file.</p>
                    <ul>{review.orphans.map(({ key, fields }) => <li key={key}>{key}: {fields.join(", ")}</li>)}</ul>
                  </section>
                )}
              </>
            )}
          </ApplyForm>
        )}

        {!appliedAt && <CancelRunForm filename={project.filename!} run={request.id} cancelled={Boolean(cancelledAt)} />}
      </div>
    </>
  );
}
