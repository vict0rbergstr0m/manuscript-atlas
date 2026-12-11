/** Plot logic findings, and the run that looks for them. */
import Link from "next/link";
import type { requireManuscript } from "../../lib/manuscript";
import type { loadStoryFindings } from "../../lib/prose/story-findings";
import { AiLabel, FindingGroups } from "../prose/findings";
import { PlotLogicForm } from "./run-forms";
import { fullName } from "../../lib/schema/titles";

const explanation = "A plot logic run reads the book as a sceptical first reader: a solution nobody tries, "
  + "a choice without a believable motive, a forgotten rule or object, an event without a cause, a question that is raised and dropped.";

export function PlotLogic({ manuscript, loaded }: {
  manuscript: Awaited<ReturnType<typeof requireManuscript>>;
  /** Absent unless this is your own project in the current layout. */
  loaded?: Awaited<ReturnType<typeof loadStoryFindings>>;
}) {
  const { data, sourcePath, filename, revision } = manuscript;
  if (!loaded || !revision) {
    return (
      <p className="muted">
        {explanation} It needs your own project in the current layout:{" "}
        <Link href={sourcePath ? "/upgrade" : "/manuscripts"}>{sourcePath ? "upgrade it" : "open or start one"}</Link>.
      </p>
    );
  }
  const { findings, chapters, unreadable } = loaded;
  return (
    <>
      <p className="muted small"><AiLabel /> Each note quotes the passage that raises a question. Dismiss one and later runs leave it alone.</p>
      {unreadable && <p className="error">The findings file could not be read.</p>}
      {findings.length ? (
        <FindingGroups findings={findings} editing={{ manuscript: filename, revision }} names={{
          characters: new Map(data.characters.map((character) => [character.id, fullName(character)])),
          chapters: new Map(data.chapters.map(({ id, title }) => [id, title])),
        }} />
      ) : <p className="muted">No plot questions are listed. {explanation} It reads your chapter text, so no analysis is needed first.</p>}
      <PlotLogicForm filename={filename} chapters={chapters} />
    </>
  );
}
