"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { ProjectSettings } from "../../lib/project-setup";
import { renameReason, type RenameSuggestion } from "../../lib/schema/chapters";
import { applyRenamedFiles, markChaptersAnalyzed, removeChapterAction, restoreChapterAction } from "./actions";

const number = new Intl.NumberFormat("en");
const shortName = (file: string) => file.split("/").at(-1);
const sceneCount = (count: number) => `${count} scene${count === 1 ? "" : "s"}`;
const pair = ({ from, to }: RenameSuggestion) => JSON.stringify({ from, to });
const dismissKey = ({ from, to }: RenameSuggestion) => `${from}\n${to}`;

/** Which chapters changed since the analysis, and files that seem to have been renamed. */
export function ChapterStatus({ filename, project }: { filename: string; project: ProjectSettings }) {
  const [markError, mark, marking] = useActionState(markChaptersAnalyzed, "");
  const [renameError, rename, renaming] = useActionState(applyRenamedFiles, "");
  const [removeError, remove, removingChapter] = useActionState(removeChapterAction, "");
  const [restoreError, restore, restoring] = useActionState(restoreChapterAction, "");
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [removing, setRemoving] = useState<{ id: string; step: "rename" | "confirm" }>();
  const { chapters, renames, newFiles, revision, analysisStarted, scenes, removed } = project;
  const titles = new Map(chapters.map(({ id, title }) => [id, title]));
  const sure = renames.filter((suggestion) => suggestion.sure);
  const others = renames.filter((suggestion) => !suggestion.sure && !dismissed.includes(dismissKey(suggestion)));
  const busy = renaming || removingChapter || restoring;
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
      {sure.length > 0 && (
        <form action={rename} className="setup-rename">
          {hidden}
          <p><strong>{sure.length} renamed file{sure.length === 1 ? "" : "s"} found</strong></p>
          <ul>
            {sure.map((suggestion) => (
              <li key={suggestion.from}>
                {shortName(suggestion.from)} → {shortName(suggestion.to)}{" "}
                <span className="muted">({titles.get(suggestion.chapterId)} · {sceneCount(scenes[suggestion.chapterId] ?? 0)})</span>
                <input type="hidden" name="rename" value={pair(suggestion)} />
              </li>
            ))}
          </ul>
          <button type="submit" className="manuscript-secondary" disabled={busy}>
            {sure.length === 1 ? "Apply" : "Apply all"}
          </button>
        </form>
      )}
      {others.map((suggestion) => (
        <div key={suggestion.from} className="setup-rename">
          <p>
            <strong>{shortName(suggestion.from)}</strong> is missing. Is it <strong>{shortName(suggestion.to)}</strong>?{" "}
            <span className="muted">({renameReason(suggestion)}) · {sceneCount(scenes[suggestion.chapterId] ?? 0)}</span>
          </p>
          <form action={rename}>
            {hidden}
            <input type="hidden" name="rename" value={pair(suggestion)} />
            <button type="submit" className="manuscript-secondary" disabled={busy}>Use {shortName(suggestion.to)}</button>{" "}
            <button type="button" className="manuscript-secondary" onClick={() => setDismissed([...dismissed, dismissKey(suggestion)])}>Dismiss</button>
          </form>
        </div>
      ))}
      {renameError && <p className="error" role="alert">{renameError}</p>}
      <details open={attention > 0}>
        <summary>{attention ? `${attention} of ${chapters.length} chapters need attention` : `All ${chapters.length} chapters are unchanged since analysis`}</summary>
        <table className="data-table">
          <thead><tr><th scope="col">Chapter</th><th scope="col" className="number">Words</th><th scope="col">State</th><th scope="col"><span className="visually-hidden">Action</span></th></tr></thead>
          <tbody>
            {chapters.map(({ id, title, words, hash, state }) => {
              const suggestions = renames.filter(({ chapterId }) => chapterId === id);
              const count = scenes[id] ?? 0;
              return [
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
                  {removing?.id !== id && (
                    <button type="button" className="manuscript-secondary" disabled={chapters.length < 2}
                      aria-label={`Remove ${title} from your chapters`}
                      onClick={() => setRemoving({ id, step: suggestions.length ? "rename" : "confirm" })}>Remove</button>
                  )}
                </td>
              </tr>,
              removing?.id === id && (
                <tr key={`${id}-remove`}>
                  <td colSpan={4}>
                    {removing.step === "rename" ? (
                      <div className="setup-rename">
                        {suggestions.map((suggestion) => (
                          <form key={suggestion.to} action={rename}>
                            {hidden}
                            <input type="hidden" name="rename" value={pair(suggestion)} />
                            <p>Is this <strong>{shortName(suggestion.to)}</strong>? <span className="muted">({renameReason(suggestion)})</span></p>
                            <button type="submit" className="manuscript-secondary" disabled={busy}>Use {shortName(suggestion.to)}</button>
                          </form>
                        ))}
                        <button type="button" className="manuscript-secondary" onClick={() => setRemoving({ id, step: "confirm" })}>No, remove the chapter</button>{" "}
                        <button type="button" className="manuscript-secondary" onClick={() => setRemoving(undefined)}>Cancel</button>
                      </div>
                    ) : (
                      <form action={remove} className="setup-rename">
                        {hidden}
                        <input type="hidden" name="chapterId" value={id} />
                        <p>This removes {title} from your chapters.{" "}
                          {count > 0 ? `Its ${count} analysed scene${count === 1 ? " is" : "s are"} kept and come back if you restore it.` : "You can restore it later."}</p>
                        <button type="submit" disabled={busy}>Confirm</button>{" "}
                        <button type="button" className="manuscript-secondary" onClick={() => setRemoving(undefined)}>Cancel</button>
                      </form>
                    )}
                  </td>
                </tr>
              ),
              ];
            })}
          </tbody>
        </table>
      </details>
      {removeError && <p className="error" role="alert">{removeError}</p>}
      {removed.length > 0 && (
        <details>
          <summary>Removed chapters ({removed.length})</summary>
          <ul>
            {removed.map(({ id, title, scenes: count }) => (
              <li key={id}>
                {title} <span className="muted">({sceneCount(count)} kept)</span>
                <form action={restore}>
                  {hidden}
                  <input type="hidden" name="chapterId" value={id} />
                  <button type="submit" className="manuscript-secondary" disabled={busy}
                    aria-label={`Restore ${title} to your chapters`}>Restore</button>
                </form>
              </li>
            ))}
          </ul>
          {restoreError && <p className="error" role="alert">{restoreError}</p>}
        </details>
      )}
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
