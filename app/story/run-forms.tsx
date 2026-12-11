"use client";

import { useState } from "react";
import { ChapterChoice, RunForm } from "../prose/ask/forms";

type Props = { filename: string; chapters: Parameters<typeof ChapterChoice>[0]["chapters"] };

function useReadable(chapters: Props["chapters"]) {
  return useState(() => new Set(chapters.filter((chapter) => chapter.readable).map(({ id }) => id)));
}

export function ContinuityForm({ filename, chapters }: Props) {
  const [chosen, setChosen] = useReadable(chapters);
  return (
    <details className="prose-group">
      <summary>Prepare a continuity run</summary>
      <RunForm filename={filename} kind="continuity" title="Check continuity" button="Prepare continuity run"
        help="The AI reads your chapters for facts, times, places, objects and knowledge that disagree. Ticked chapters are where it looks for new trouble; it compares them with the whole book.">
        <ChapterChoice chapters={chapters} chosen={chosen} setChosen={setChosen} />
      </RunForm>
    </details>
  );
}

export function PlotLogicForm({ filename, chapters }: Props) {
  const [chosen, setChosen] = useReadable(chapters);
  return (
    <details className="prose-group">
      <summary>Prepare a plot logic run</summary>
      <RunForm filename={filename} kind="plot-logic" title="Look for plot holes" button="Prepare plot logic run"
        help="The AI reads the whole book, so that a later answer counts. Ticked chapters are the ones whose open questions it reports.">
        <ChapterChoice chapters={chapters} chosen={chosen} setChosen={setChosen} />
        <label>Note for this run (optional)
          <textarea name="note" rows={3} maxLength={2000}
            placeholder="For example: this is book 1 of a series, and who sent the letter is paid off later." />
        </label>
        <p className="muted small">What holds for every run belongs in the guidance in Project settings.</p>
      </RunForm>
    </details>
  );
}
