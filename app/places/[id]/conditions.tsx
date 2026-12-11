"use client";

import { useState } from "react";
import { conditionDirections, conditionModes, conditionRelations, directionWord, modeWord, type Condition } from "../../../lib/schema/conditions";
import type { FileEditor } from "../../map-data";
import { useAction } from "../../editing/record-form";

export type ConditionItem = { condition: Condition; text: string };
type Option = { value: string; label: string };

const relationLabels: Record<typeof conditionRelations[number], string> = {
  "across-sea": "Across the sea", upriver: "Upriver", downriver: "Downriver", coast: "On the coast of", in: "Inside", "in-sight": "In sight of",
};
const blank = { to: "", min: "", max: "", unit: "days", mode: "", direction: "", relation: "", quote: "" };

/** A place's conditions in words, with a small form to add one and a button to remove each. `condition.to` is a place page ID here. */
export function PlaceConditions({ editor, placeKey, items, places }: { editor?: FileEditor; placeKey: string; items: ConditionItem[]; places: Option[] }) {
  const [draft, setDraft] = useState(blank);
  const edit = useAction(editor ?? { manuscript: "", revision: "" });
  const save = (list: Condition[], message: string) => edit.run({ type: "set", key: placeKey, values: { conditions: list } }, message);
  const set = (change: Partial<typeof blank>) => setDraft((previous) => ({ ...previous, ...change }));

  async function add() {
    const distance = draft.min.trim() || draft.max.trim()
      ? { ...(draft.min.trim() ? { min: Number(draft.min) } : {}), ...(draft.max.trim() ? { max: Number(draft.max) } : {}), unit: draft.unit as "km" | "days", ...(draft.mode ? { mode: draft.mode as typeof conditionModes[number] } : {}) }
      : undefined;
    const condition = {
      to: draft.to, ...(distance ? { distance } : {}),
      ...(draft.direction ? { direction: draft.direction as typeof conditionDirections[number] } : {}),
      ...(draft.relation ? { relation: draft.relation as typeof conditionRelations[number] } : {}),
      ...(draft.quote.trim() ? { quote: draft.quote.trim() } : {}),
    } satisfies Condition;
    if (!condition.to) return edit.setNotice({ text: "Choose the place it is measured from.", error: true });
    if (!distance && !condition.direction && !condition.relation) return edit.setNotice({ text: "Give a distance, a direction or a relation.", error: true });
    if (await save([...items.map((item) => item.condition), condition], "Condition added.")) setDraft(blank);
  }

  return (
    <section className="panel" aria-labelledby="place-conditions">
      <h2 id="place-conditions">Conditions</h2>
      {items.length === 0 && <p className="muted">Nothing says where this place lies relative to another.</p>}
      {items.length > 0 && (
        <ul className="place-conditions" role="list">
          {items.map(({ condition, text }, index) => (
            <li key={index}>
              <span>{text}</span>
              {editor && (
                <button type="button" className="quiet-button" disabled={edit.busy} aria-label={`Remove: ${text}`}
                  onClick={() => void save(items.filter((_, at) => at !== index).map((item) => item.condition), "Condition removed.")}>Remove</button>
              )}
              {condition.quote && <blockquote>{condition.quote}</blockquote>}
            </li>
          ))}
        </ul>
      )}
      {editor && (
        <details>
          <summary>Add a condition</summary>
          <form className="map-form" onSubmit={(event) => { event.preventDefault(); void add(); }}>
            <label>Measured from
              <select value={draft.to} disabled={edit.busy} onChange={(event) => set({ to: event.currentTarget.value })}>
                <option value="">Choose a place…</option>
                {places.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <fieldset className="edit-checks">
              <legend>Distance (optional)</legend>
              <label>At least<input type="number" min="0" step="any" value={draft.min} disabled={edit.busy} onChange={(event) => set({ min: event.currentTarget.value })} /></label>
              <label>At most<input type="number" min="0" step="any" value={draft.max} disabled={edit.busy} onChange={(event) => set({ max: event.currentTarget.value })} /></label>
              <label>Unit
                <select value={draft.unit} disabled={edit.busy} onChange={(event) => set({ unit: event.currentTarget.value })}>
                  <option value="days">days</option><option value="km">km</option>
                </select>
              </label>
              <label>Travelling
                <select value={draft.mode} disabled={edit.busy} onChange={(event) => set({ mode: event.currentTarget.value })}>
                  <option value="">Any way</option>
                  {conditionModes.map((mode) => <option key={mode} value={mode}>{modeWord(mode)}</option>)}
                </select>
              </label>
            </fieldset>
            <label>Direction (optional)
              <select value={draft.direction} disabled={edit.busy} onChange={(event) => set({ direction: event.currentTarget.value })}>
                <option value="">None</option>
                {conditionDirections.map((direction) => <option key={direction} value={direction}>{directionWord(direction)}</option>)}
              </select>
            </label>
            <label>Relation (optional)
              <select value={draft.relation} disabled={edit.busy} onChange={(event) => set({ relation: event.currentTarget.value })}>
                <option value="">None</option>
                {conditionRelations.map((relation) => <option key={relation} value={relation}>{relationLabels[relation]}</option>)}
              </select>
            </label>
            <label>What the text says (optional)
              <textarea rows={2} value={draft.quote} disabled={edit.busy} onChange={(event) => set({ quote: event.currentTarget.value })} />
            </label>
            <div className="map-edit-buttons">
              <button type="submit" disabled={edit.busy}>{edit.busy ? "Saving…" : "Add condition"}</button>
            </div>
          </form>
        </details>
      )}
      {edit.notice && !edit.busy && (
        <p className={edit.notice.error ? "error small" : "muted small"} role={edit.notice.error ? "alert" : "status"}>
          {edit.notice.text}{edit.notice.conflict && <> <button type="button" className="quiet-button" onClick={edit.reload}>Refresh data</button></>}
        </p>
      )}
    </section>
  );
}
