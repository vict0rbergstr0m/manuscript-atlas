/** Continuity findings, and the run that looks for them. */
import Link from "next/link";
import type { requireManuscript } from "../../lib/manuscript";
import { loadStoryFindings } from "../../lib/prose/story-findings";
import { AiLabel, FindingGroups } from "../prose/findings";
import { ContinuityForm } from "./run-forms";

export async function Contradictions({ manuscript }: { manuscript: Awaited<ReturnType<typeof requireManuscript>> }) {
  const { data, layers, sourcePath, filename, revision } = manuscript;
  if (!layers || !sourcePath || !revision) {
    return (
      <p className="muted">
        A continuity run looks for places where the story contradicts itself, quoting both. It needs your own project
        in the current layout: <Link href={sourcePath ? "/upgrade" : "/manuscripts"}>{sourcePath ? "upgrade it" : "open or start one"}</Link>.
      </p>
    );
  }
  const { findings, chapters, unreadable } = await loadStoryFindings(manuscript, "continuity");
  return (
    <>
      <p className="muted small"><AiLabel /> Each note quotes the two passages that disagree. Dismiss one and later runs leave it alone.</p>
      {unreadable && <p className="error">The findings file could not be read.</p>}
      {findings.length ? (
        <FindingGroups findings={findings} editing={{ manuscript: filename, revision }} names={{
          characters: new Map(data.characters.map(({ id, name }) => [id, name])),
          chapters: new Map(data.chapters.map(({ id, title }) => [id, title])),
        }} />
      ) : <p className="muted">No contradictions are listed. A continuity run fills this in.</p>}
      <ContinuityForm filename={filename} chapters={chapters} />
    </>
  );
}
