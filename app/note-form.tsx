"use client";

import { useActionState } from "react";
import { noteStatuses, type NoteFormState } from "../lib/note-types";

type NoteAction = (previous: NoteFormState, form: FormData) => Promise<NoteFormState>;

export function NoteForm({ action, initial, editing = false }: {
  action: NoteAction;
  initial: NoteFormState;
  editing?: boolean;
}) {
  const [state, dispatch, pending] = useActionState(action, initial);

  return (
    <form action={dispatch} className="note-form">
      <fieldset key={state.attempt} disabled={pending}>
        <input type="hidden" name="revision" value={state.revision} />
        <label>
          Title
          <input name="title" defaultValue={state.fields.title} maxLength={120} required />
        </label>
        <label>
          Note
          <textarea name="body" defaultValue={state.fields.body} maxLength={8000} rows={4} required />
        </label>
        <div className="form-footer">
          <label>
            Status
            <select name="status" defaultValue={state.fields.status}>
              {Object.entries(noteStatuses).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <button disabled={state.conflict}>{pending ? "Saving…" : editing ? "Save changes" : "Add note"}</button>
        </div>
      </fieldset>
      {state.message && <p className={state.error ? "error" : "muted"} role={state.error ? "alert" : "status"}>{state.message}</p>}
    </form>
  );
}
