"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { ProjectSettings } from "../../lib/project-setup";
import { markChaptersAnalyzed, applyRenamedFile } from "./actions";

const number = new Intl.NumberFormat("en");
const shortName = (file: string) => file.split("/").at(-1);

/** Which chapters changed since the analysis, and files that seem to have been renamed. */
export function ChapterStatus({ filename, project }: { filename: string; project: ProjectSettings }) {
  const [markError, mark, marking] = useActionState(markChaptersAnalyzed, "");
  const [renameError, rename, renaming] = useActionState(applyRenamedFile, "");
  const { chapters, renames, newFiles, revision, analysisStarted } = project;
  const labels = {
    current: "Unchanged since analysis",
    changed: "Changed since analysis",
    unrecorded: "Analyzed, but the text it read was not recorded",
    new: analysisStarted ? "New, not analyzed" : "Not analyzed yet",
    missing: "A file is missing or unreadable",
    "no-file": "No file",
  };
  const unrecorded = chapters.filter(({ state }) => state === "unrecorded");
  const attention = chapters.filter(({ state }) => state !== "current").length;
  const hidden = <><input type="hidden" name="filename" value={filename} /><input type="hidden" name="revision" value={revision} /></>;

  return (
    <section className="panel setup-status" aria-labelledby="chapter-text">
      <h2 id="chapter-text">Chapter text</h2>
      <p className="small"><Link href="/updates">Prepare AI runs and compare versions on Updates</Link></p>
      {newFiles.length > 0 && (
        <p>New files in the chapter folder, not in your list: {newFiles.map(shortName).join(", ")}. Include them under Chapters below.</p>
      )}
      {renames.map(({ from, candidates }) => (
        <div key={from} className="setup-rename">
          <p><strong>{shortName(from)}</strong> is missing. The same text is in:</p>
          {candidates.map((to) => (
            <form key={to} action={rename}>
              {hidden}
              <input type="hidden" name="from" value={from} />
              <input type="hidden" name="to" value={to} />
              <button type="submit" className="manuscript-secondary" disabled={renaming}>Use {shortName(to)}</button>
            </form>
          ))}
        </div>
      ))}
      {renameError && <p className="error" role="alert">{renameError}</p>}
      <details open={attention > 0}>
        <summary>{attention ? `${attention} of ${chapters.length} chapters need attention` : `All ${chapters.length} chapters are unchanged since analysis`}</summary>
        <table className="data-table">
          <thead><tr><th scope="col">Chapter</th><th scope="col" className="number">Words</th><th scope="col">State</th><th scope="col"><span className="visually-hidden">Action</span></th></tr></thead>
          <tbody>
            {chapters.map(({ id, title, words, hash, state }) => (
              <tr key={id}>
                <th scope="row"><Link href={`/chapters/${id}`}>{title}</Link></th>
                <td className="number">{words === undefined ? "" : number.format(words)}</td>
                <td><span className={state === "current" ? "muted" : "status"}>{labels[state]}</span></td>
                <td className="number">
                  {(state === "changed" || state === "unrecorded") && (
                    <form action={mark}>
                      {hidden}
                      <input type="hidden" name="chapter" value={`${id}:${hash}`} />
                      <button type="submit" className="manuscript-secondary" disabled={marking}
                        aria-label={`Treat current text of ${title} as analyzed`}>Treat as analyzed</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {unrecorded.length > 0 && (
        <form action={mark} className="setup-mark-all">
          {hidden}
          {unrecorded.map(({ id, hash }) => <input key={id} type="hidden" name="chapter" value={`${id}:${hash}`} />)}
          <p className="muted">If the analysis matches what you have now, record the current text so later changes show up.</p>
          <button type="submit" disabled={marking}>Treat current text as analyzed ({unrecorded.length})</button>
        </form>
      )}
      {markError && <p className="error" role="alert">{markError}</p>}
    </section>
  );
}
