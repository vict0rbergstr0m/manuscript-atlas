"use client";

import { startTransition, useActionState, useState } from "react";
import { prepareProse } from "../../updates/actions";

type Chapter = { id: string; title: string; words?: number; readable: boolean; counts: Record<string, [number, number]> };

export function ChapterChoice({ chapters, chosen, setChosen }: {
  chapters: Chapter[]; chosen: Set<string>; setChosen: (chosen: Set<string>) => void;
}) {
  const readable = chapters.filter((chapter) => chapter.readable);
  const words = readable.reduce((total, chapter) => total + (chosen.has(chapter.id) ? chapter.words ?? 0 : 0), 0);
  return (
    <fieldset className="ask-choice">
      <legend>Chapters</legend>
      <p className="ask-all">
        <button type="button" className="prose-chip-button" onClick={() => setChosen(new Set(readable.map(({ id }) => id)))}>All</button>
        <button type="button" className="prose-chip-button" onClick={() => setChosen(new Set())}>None</button>
        <span className="small muted" role="status">{chosen.size} chosen{words > 0 && `, ${words.toLocaleString("en-US")} words`}</span>
      </p>
      <div className="ask-list">
        {chapters.map((chapter) => (
          <label key={chapter.id}>
            <input type="checkbox" name="chapter" value={chapter.id} disabled={!chapter.readable} checked={chosen.has(chapter.id)}
              onChange={(event) => {
                const next = new Set(chosen);
                if (event.target.checked) next.add(chapter.id);
                else next.delete(chapter.id);
                setChosen(next);
              }} />
            <span>{chapter.title}{!chapter.readable && " (not readable)"}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function RunForm({ filename, kind, title, help, children, button }: {
  filename: string; kind: string; title: string; help: string; children: React.ReactNode; button: string;
}) {
  const [error, action, busy] = useActionState(prepareProse, "");
  return (
    <form className="setup-form" onSubmit={(event) => {
      // Submitted by hand so that the choices stay when the app answers with a problem.
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => action(data));
    }}>
      <section className="panel" aria-labelledby={`${kind}-heading`}>
        <h2 id={`${kind}-heading`}>{title}</h2>
        <p className="muted small">{help}</p>
        <input type="hidden" name="filename" value={filename} />
        <input type="hidden" name="kind" value={kind} />
        {children}
        <div className="manuscript-actions"><button type="submit" disabled={busy}>{busy ? "Preparing…" : button}</button></div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </form>
  );
}

export function AskForms({ filename, chapters, references, analysed, types, cap, selected }: {
  filename: string; chapters: Chapter[]; references: string[]; analysed: boolean;
  types: { id: string; label: string }[]; cap: number; selected?: string;
}) {
  const first = () => new Set(chapters.some(({ id, readable }) => id === selected && readable) ? [selected!] : []);
  const [coach, setCoach] = useState(first);
  const [voice, setVoice] = useState(first);
  const [triage, setTriage] = useState(first);
  const [wanted, setWanted] = useState(new Set(["run", "echo"]));
  const [skipJudged, setSkipJudged] = useState(true);

  const total = (type: string, ids: Set<string>) => chapters.reduce((sum, chapter) =>
    sum + (ids.has(chapter.id) ? chapter.counts[type]?.[skipJudged ? 1 : 0] ?? 0 : 0), 0);
  const flagged = [...wanted].reduce((sum, type) => sum + total(type, triage), 0);
  const referenceTitles = chapters.filter(({ id }) => references.includes(id)).map(({ title }) => title);

  return (
    <div className="stack">
      <RunForm filename={filename} kind="coach" title="Coach a passage or chapters" button="Prepare coaching run"
        help="Showing and telling, flat dialogue, muddy or monotonous sentences, sentences built alike. Each note quotes your words; some offer a rewrite.">
        <ChapterChoice chapters={chapters} chosen={coach} setChosen={setCoach} />
        <label>Or paste one passage from your text
          <textarea name="passage" rows={4} maxLength={20000} placeholder="The app finds it in your chapters. Ticked chapters narrow the search." />
        </label>
      </RunForm>

      <RunForm filename={filename} kind="voice" title="Check the voice" button="Prepare voice run"
        help="Where the narration drifts from your usual voice, and where a character stops sounding like themselves.">
        <p className="small">
          {referenceTitles.length ? `Compared with your reference chapters: ${referenceTitles.join(", ")}.`
            : "You have named no reference chapters, so the AI compares the chapters you choose with each other. Name some in Project settings."}
          {!analysed && " Without a character list (run an analysis first) speech by character is not reported."}
        </p>
        <ChapterChoice chapters={chapters} chosen={voice} setChosen={setVoice} />
      </RunForm>

      <RunForm filename={filename} kind="triage" title="Judge flagged sentences" button="Prepare verdict run"
        help="The AI reads what the statistics flagged and says for each: problem, intentional, or unsure.">
        <ChapterChoice chapters={chapters} chosen={triage} setChosen={setTriage} />
        <fieldset className="ask-choice">
          <legend>Kinds of flag</legend>
          <div className="ask-list">
            {types.map(({ id, label }) => (
              <label key={id}>
                <input type="checkbox" name="type" value={id} checked={wanted.has(id)} onChange={(event) => {
                  const next = new Set(wanted);
                  if (event.target.checked) next.add(id);
                  else next.delete(id);
                  setWanted(next);
                }} />
                <span>{label} <span className="muted">({total(id, triage)})</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="upgrade-check">
          <input type="checkbox" name="skipJudged" checked={skipJudged} onChange={(event) => setSkipJudged(event.target.checked)} />
          <span>Leave out sentences that already have a verdict</span>
        </label>
        <p role="status">
          <b>{flagged.toLocaleString("en-US")}</b> flagged.{" "}
          {flagged > cap ? `A run takes at most ${cap}, spread over your choices; run again for more, or choose less.`
            : `A run takes at most ${cap}.`}
        </p>
      </RunForm>
    </div>
  );
}
