import { formatProblem, type Problem } from "../../lib/run-check";
import type { RunProgress } from "../../lib/runs";
import { CopyCommand } from "./forms";

type Location = { directory: string; relative?: string; local?: string };

/** Where the agent finds the run folder: here on the computer, or on a server inside the synced book folder. */
export function RunFolder({ id, location }: { id: string; location: Location }) {
  if (location.relative === undefined) return <p className="muted small">The agent reads copies kept in {location.directory}.</p>;
  const command = location.local ? `cd ${JSON.stringify(location.local)}` : `cd "$(npm run --silent atlas -- run-path ${id})"`;
  return (
    <>
      <p className="muted small">
        The run folder is <code>{location.relative}</code> in your book folder. It reaches your computer through the sync, which can take a few minutes after you prepare it.
      </p>
      <CopyCommand command={command}
        hint={location.local ? "Opens the run folder." : "In the Manuscript Atlas app folder on your computer; prints and opens the run folder."} />
    </>
  );
}

/** How far the agent's output has come, and the checker's findings once all of it is here. */
export function RunCheck({ id, progress, problems, remote }: { id: string; progress: RunProgress; problems: Problem[]; remote: boolean }) {
  const { stage, present, missing } = progress;
  const blocking = problems.filter(({ own }) => !own);
  return (
    <section className="panel" aria-labelledby="check-heading">
      <h2 id="check-heading">Check</h2>
      {stage === "prepared" && (
        <p>Waiting for the agent. Nothing has reached out/ yet.{remote && " Run the prompt on your computer; what the agent writes syncs up from there."}</p>
      )}
      {stage === "partial" && (
        <>
          <p>The output is incomplete{remote && ", or still syncing"}.</p>
          <p className="muted small">Here: {present.map((file) => `out/${file}`).join(", ")}</p>
          <p>Missing: {missing.map((file) => `out/${file}`).join(", ")}</p>
          {missing.some((file) => file.startsWith("chapters/")) && !present.some((file) => file.startsWith("chapters/")) && (
            <p className="muted small">out/chapters/ is not there until the agent writes a chapter file into it.</p>
          )}
        </>
      )}
      {stage === "complete" && (problems.length ? (
        <>
          <p className="error">{problems.length} problem(s).{blocking.length ? " Ask the agent to fix them." : ""}</p>
          <ul className="prose-items">{problems.map((problem, index) => <li key={index}>{formatProblem(problem)}</li>)}</ul>
        </>
      ) : <p role="status">The output is complete and passed every check.</p>)}
      <p><a href={`/updates/runs/${id}`}>{stage === "complete" ? "Check again" : "Refresh"}</a>
        {remote && stage !== "complete" && <span className="muted"> · Files can take a few minutes to sync. Refresh after the agent finishes.</span>}</p>
    </section>
  );
}
