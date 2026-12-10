"use client";

import { useState } from "react";
import type { FileEditor } from "./map-data";
import type { TimelineModel } from "./timeline-data";
import { useManuscriptEdit } from "./use-manuscript-edit";

type Lane = TimelineModel["lanes"][number];

export function PlotOrganizer({ lanes, characters, editor }: {
  lanes: Lane[];
  characters: TimelineModel["characters"];
  editor: FileEditor;
}) {
  const [id, setId] = useState(lanes[0]?.id);
  const lane = lanes.find((entry) => entry.id === id);
  const [category, setCategory] = useState(lane?.category ?? "");
  const [characterIds, setCharacters] = useState(lane?.characterIds ?? []);
  const edit = useManuscriptEdit();
  const categories = [...new Set(lanes.flatMap((entry) => entry.category ?? []))];
  if (!lane) return null;

  return (
    <details className="plot-organizer">
      <summary>Organize plots</summary>
      <form className="plot-organization-form" onSubmit={(event) => {
        event.preventDefault();
        void edit.save("/plot-organization", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...editor, plotId: lane.id, category, characterIds }),
        }, "Plot organization saved.");
      }}>
        <label>Plotline
          <select aria-label="Plotline" value={lane.id} disabled={edit.busy} onChange={(event) => {
            const next = lanes.find(({ id }) => id === event.currentTarget.value);
            if (!next) return;
            setId(next.id);
            setCategory(next.category ?? "");
            setCharacters(next.characterIds);
            edit.setNotice(undefined);
          }}>
            {lanes.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <label>Category
          <input value={category} placeholder="Uncategorized" maxLength={80} list="plot-categories" disabled={edit.busy}
            onChange={(event) => setCategory(event.currentTarget.value)} />
          <datalist id="plot-categories">{categories.map((name) => <option key={name} value={name} />)}</datalist>
        </label>
        <details className="plot-character-picker">
          <summary>Characters on this plot ({characterIds.length})</summary>
          <div className="plot-character-options">
            {characters.map(({ id, name }) => (
              <label key={id}><input type="checkbox" checked={characterIds.includes(id)} disabled={edit.busy}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setCharacters((previous) => checked ? [...previous, id] : previous.filter((entry) => entry !== id));
                }} /> {name}</label>
            ))}
          </div>
        </details>
        <button type="submit" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save plot organization"}</button>
        {edit.notice && !edit.busy && (
          <p className={edit.notice.error ? "error" : "muted"} role={edit.notice.error ? "alert" : "status"}>{edit.notice.text}</p>
        )}
      </form>
    </details>
  );
}
