"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import type { FileEditor } from "../map-data";
import type { addableKinds, EditAction } from "../../lib/schema/edit-actions";
import { useManuscriptEdit } from "../use-manuscript-edit";

type Option = { value: string; label: string };
type Score = { score: string; reason: string };
type Beat = { kind: string; summary: string };
type Base = { name: string; label: string; /** The AI's value, when the author's edit is showing. */ mine?: string };
export type Field = Base & (
  | { type: "text"; value: string; suggestions?: string[] }
  | { type: "number"; value: string; min?: number; max?: number; step?: number }
  | { type: "area" | "list"; value: string }
  | { type: "select"; value: string; options: Option[] }
  | { type: "checks"; value: string[]; options: Option[] }
  | { type: "score"; value: Score }
  | { type: "point"; value: string }
  | { type: "beat"; value: Beat }
  | { type: "parts"; value: Record<string, string>; parts: Part[] }
);
export type Part = { name: string; label: string; options?: Option[] };
export type NewItem = {
  prefix: "turningPoints" | "beats" | "knows" | "events";
  label: string;
  /** What the new item is about: scenes, or characters for who knows. */
  scenes: Option[];
  pick?: string;
  /** For items of several values, in place of "What happens". */
  parts?: Part[];
};
type Target = { key: string } | { add: typeof addableKinds[number] };

const beatKinds = [["start", "Start"], ["development", "Development"], ["turn", "Turn"], ["resolution", "Resolution"]];
const lines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean);

function sent(field: Field, value: unknown) {
  if (value === null) return null;
  if (field.type === "number") return value === "" ? null : Number(value);
  if (field.type === "list") return lines(value as string);
  if (field.type === "score") {
    const { score, reason } = value as Score;
    return score ? { score: Number(score), reason } : null;
  }
  return value;
}

export function useAction(editor: FileEditor) {
  const edit = useManuscriptEdit();
  const run = (action: EditAction, message: string) => edit.save("/edit", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...editor, action }),
  }, message);
  return { ...edit, run };
}

function Notice({ edit }: { edit: ReturnType<typeof useAction> }) {
  if (!edit.notice || edit.busy) return null;
  return (
    <p className={edit.notice.error ? "error small" : "muted small"} role={edit.notice.error ? "alert" : "status"}>
      {edit.notice.text}
      {edit.notice.conflict && <> <button type="button" className="quiet-button" onClick={edit.reload}>Refresh data</button></>}
    </p>
  );
}

function Parts({ legend, parts, value, change, disabled }: {
  legend: string; parts: Part[]; value: Record<string, string>; change: (value: Record<string, string>) => void; disabled: boolean;
}) {
  return parts.map((part) => (
    <label key={part.name}>{part.label}
      {part.options ? (
        <select aria-label={`${part.label}: ${legend}`} value={value[part.name] ?? ""} disabled={disabled}
          onChange={(event) => change({ ...value, [part.name]: event.currentTarget.value })}>
          {part.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : (
        <input aria-label={`${part.label}: ${legend}`} value={value[part.name] ?? ""} disabled={disabled}
          onChange={(event) => change({ ...value, [part.name]: event.currentTarget.value })} />
      )}
    </label>
  ));
}

function Input({ field, value, change, disabled }: {
  field: Field; value: unknown; change: (value: unknown) => void; disabled: boolean;
}) {
  const list = useId();
  if (field.type === "number") return (
    <label>{field.label}
      <input type="number" value={value as string} min={field.min} max={field.max} step={field.step ?? 1}
        disabled={disabled} onChange={(event) => change(event.currentTarget.value)} />
    </label>
  );
  if (field.type === "text") {
    return (
      <label>{field.label}
        <input value={value as string} disabled={disabled} list={field.suggestions ? list : undefined}
          onChange={(event) => change(event.currentTarget.value)} />
        {field.suggestions && <datalist id={list}>{field.suggestions.map((name) => <option key={name} value={name} />)}</datalist>}
      </label>
    );
  }
  if (field.type === "area" || field.type === "list" || field.type === "point") {
    return (
      <label>{field.label}{field.type === "list" && <span className="field-hint">One per line</span>}
        <textarea rows={field.type === "list" ? 2 : 3} value={value as string} disabled={disabled}
          onChange={(event) => change(event.currentTarget.value)} />
      </label>
    );
  }
  if (field.type === "select") {
    return (
      <label>{field.label}
        <select value={value as string} disabled={disabled} onChange={(event) => change(event.currentTarget.value)}>
          {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    );
  }
  if (field.type === "checks") {
    const chosen = value as string[];
    return (
      <fieldset className="edit-checks">
        <legend>{field.label}</legend>
        <div className="plot-character-options">
          {field.options.length === 0 && <p className="muted small">None yet.</p>}
          {field.options.map((option) => (
            <label key={option.value}>
              <input type="checkbox" checked={chosen.includes(option.value)} disabled={disabled}
                onChange={(event) => change(event.currentTarget.checked
                  ? [...chosen, option.value] : chosen.filter((entry) => entry !== option.value))} /> {option.label}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (field.type === "score") {
    const score = value as Score;
    return (
      <fieldset className="edit-checks">
        <legend>{field.label}</legend>
        <label>Score
          <select aria-label={`${field.label} score`} value={score.score} disabled={disabled}
            onChange={(event) => change({ ...score, score: event.currentTarget.value })}>
            <option value="">No score</option>
            {["1", "2", "3", "4", "5"].map((entry) => <option key={entry} value={entry}>{entry}</option>)}
          </select>
        </label>
        <label>Reason
          <textarea aria-label={`${field.label} reason`} rows={2} value={score.reason} disabled={disabled}
            onChange={(event) => change({ ...score, reason: event.currentTarget.value })} />
        </label>
      </fieldset>
    );
  }
  if (field.type === "parts") {
    return (
      <fieldset className="edit-checks">
        <legend>{field.label}</legend>
        <Parts legend={field.label} parts={field.parts} value={value as Record<string, string>} change={change} disabled={disabled} />
      </fieldset>
    );
  }
  const beat = value as Beat;
  return (
    <fieldset className="edit-checks">
      <legend>{field.label}</legend>
      <label>Kind
        <select aria-label={`Kind of ${field.label}`} value={beat.kind} disabled={disabled}
          onChange={(event) => change({ ...beat, kind: event.currentTarget.value })}>
          {beatKinds.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select>
      </label>
      <label>What happens
        <textarea aria-label={`What happens in ${field.label}`} rows={2} value={beat.summary} disabled={disabled}
          onChange={(event) => change({ ...beat, summary: event.currentTarget.value })} />
      </label>
    </fieldset>
  );
}

/** A form that stays closed until asked for. Only what you change is sent, so only that becomes yours. */
export function RecordForm({ editor, target, summary, submit = "Save", fields, newItem, then }: {
  editor: FileEditor;
  target: Target;
  summary: string;
  submit?: string;
  fields: Field[];
  newItem?: NewItem;
  /** Path to show the added record at, followed by its ID. */
  then?: string;
}) {
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [item, setItem] = useState({ scene: "", text: "", kind: "development" });
  const [parts, setParts] = useState<Record<string, string>>({});
  const details = useRef<HTMLDetailsElement>(null);
  const edit = useAction(editor);
  const router = useRouter();
  const adding = "add" in target;
  const current = (field: Field) => field.name in draft ? draft[field.name] : field.value;
  const changed = fields.filter((field) => field.name in draft &&
    JSON.stringify(draft[field.name]) !== JSON.stringify(field.value));

  async function save() {
    const values = Object.fromEntries((adding ? fields : changed).map((field) => [field.name, sent(field, current(field))]));
    if (newItem && item.scene) {
      values[`${newItem.prefix}.${item.scene}`] = newItem.parts ? parts
        : newItem.prefix === "beats" ? { kind: item.kind, summary: item.text } : item.text;
    }
    if (!Object.keys(values).length) {
      edit.setNotice({ text: "Nothing changed." });
      return;
    }
    const result = await edit.run(adding ? { type: "add", kind: target.add, values } : { type: "set", key: target.key, values },
      adding ? "Added." : "Saved.");
    if (!result) return;
    setDraft({});
    setItem({ scene: "", text: "", kind: "development" });
    setParts({});
    if (details.current) details.current.open = false;
    if (adding && then && result.id) router.push(`${then}${result.id}`);
  }

  async function revert(field: Field) {
    if (adding) return;
    const done = await edit.run({ type: "revert", key: target.key, field: field.name }, "Reverted.");
    if (done) setDraft((previous) => Object.fromEntries(Object.entries(previous).filter(([name]) => name !== field.name)));
  }

  return (
    <div className="record-edit">
      <details ref={details}>
        <summary>{summary}</summary>
        <form onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}>
          {fields.map((field) => {
            const removable = field.type === "point" || field.type === "beat" || field.type === "parts";
            const removed = draft[field.name] === null;
            return (
              <div key={field.name} className="edit-field">
                {removed ? <p className="muted small">{field.label} will be removed.</p>
                  : <Input field={field} value={current(field)} disabled={edit.busy}
                      change={(value) => setDraft((previous) => ({ ...previous, [field.name]: value }))} />}
                {removable && (
                  <button type="button" className="quiet-button" disabled={edit.busy} onClick={() => setDraft((previous) => removed
                    ? Object.fromEntries(Object.entries(previous).filter(([name]) => name !== field.name))
                    : { ...previous, [field.name]: null })}>
                    {removed ? "Keep it" : "Remove"}
                  </button>
                )}
                {field.mine !== undefined && (
                  <p className="edit-original">
                    <span>Without your edit: {field.mine}</span>
                    <button type="button" className="quiet-button" disabled={edit.busy} aria-label={`Revert ${field.label}`}
                      onClick={() => void revert(field)}>Revert</button>
                  </p>
                )}
              </div>
            );
          })}
          {newItem && newItem.scenes.length > 0 && (
            <fieldset className="edit-checks">
              <legend>{newItem.label}</legend>
              <label>{newItem.pick ?? "Scene"}
                <select value={item.scene} disabled={edit.busy} onChange={(event) => setItem({ ...item, scene: event.currentTarget.value })}>
                  <option value="">Choose…</option>
                  {newItem.scenes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              {newItem.prefix === "beats" && (
                <label>Kind
                  <select value={item.kind} disabled={edit.busy} onChange={(event) => setItem({ ...item, kind: event.currentTarget.value })}>
                    {beatKinds.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                  </select>
                </label>
              )}
              {newItem.parts
                ? <Parts legend={newItem.label} parts={newItem.parts} value={parts} change={setParts} disabled={edit.busy} />
                : (
                  <label>What happens
                    <textarea rows={2} value={item.text} disabled={edit.busy} onChange={(event) => setItem({ ...item, text: event.currentTarget.value })} />
                  </label>
                )}
            </fieldset>
          )}
          <div className="map-edit-buttons">
            <button type="submit" disabled={edit.busy}>{edit.busy ? "Saving…" : submit}</button>
            <button type="button" className="map-control" disabled={edit.busy} onClick={() => {
              setDraft({});
              edit.setNotice(undefined);
              if (details.current) details.current.open = false;
            }}>Cancel</button>
          </div>
        </form>
      </details>
      <Notice edit={edit} />
    </div>
  );
}

/** One editing action as a button. */
export function ActionButton({ editor, action, label, describe, confirm, go, quiet }: {
  editor: FileEditor;
  action: EditAction;
  label: string;
  /** A fuller name for screen readers, when the label repeats in a list. */
  describe?: string;
  confirm?: string;
  go?: string;
  quiet?: boolean;
}) {
  const edit = useAction(editor);
  const router = useRouter();
  return (
    <span className="edit-action">
      <button type="button" className={quiet ? "quiet-button" : "map-control"} disabled={edit.busy} aria-label={describe}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          if (await edit.run(action, "Saved.") && go) router.push(go);
        }}>{label}</button>
      {edit.notice?.error && <Notice edit={edit} />}
    </span>
  );
}

/** Choose a record and act on this one with it: merging, or moving an edit to it. */
export function PickForm({ editor, type, source, label, submit, options, confirm, then }: {
  editor: FileEditor;
  type: "merge" | "reassign";
  source: string;
  label: string;
  submit: string;
  options: Option[];
  confirm?: string;
  then?: string;
}) {
  const [chosen, setChosen] = useState("");
  const edit = useAction(editor);
  const router = useRouter();
  return (
    <form className="pick-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!chosen || (confirm && !window.confirm(confirm))) return;
      const result = await edit.run(type === "merge" ? { type, key: source, into: chosen } : { type, key: source, to: chosen }, "Saved.");
      if (result && then && result.id) router.push(`${then}${result.id}`);
    }}>
      <label>{label}
        <select value={chosen} disabled={edit.busy} onChange={(event) => setChosen(event.currentTarget.value)}>
          <option value="">Choose…</option>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <button type="submit" className="map-control" disabled={edit.busy || !chosen}>{submit}</button>
      <Notice edit={edit} />
    </form>
  );
}

/** One value that is an action of its own: the gap before a scene, or a period's name. */
export function ValueForm({ editor, change, label, submit, value }: {
  editor: FileEditor;
  change: { type: "gap"; sceneId: string } | { type: "renamePeriod"; from: string };
  label: string;
  submit: string;
  value: string;
}) {
  const [draft, setDraft] = useState<string>();
  const edit = useAction(editor);
  const current = (draft ?? value).trim();
  const number = change.type === "gap";
  return (
    <form className="pick-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!current || current === value) return;
      const done = await edit.run(change.type === "gap" ? { ...change, days: Number(current) } : { ...change, to: current }, "Saved.");
      if (done) setDraft(undefined);
    }}>
      <label>{label}
        <input type={number ? "number" : "text"} min={number ? 0 : undefined} step={number ? 1 : undefined} value={draft ?? value}
          disabled={edit.busy} onChange={(event) => setDraft(event.currentTarget.value)} />
      </label>
      <button type="submit" className="map-control" disabled={edit.busy || !current || current === value}>{submit}</button>
      <Notice edit={edit} />
    </form>
  );
}
