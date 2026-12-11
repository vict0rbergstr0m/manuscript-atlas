import Link from "next/link";
import { fieldLabel, showValue } from "../../lib/edit-labels";
import type { Editing } from "../../lib/editing";
import { ActionButton, PickForm } from "./record-form";

/** Marks a value the author changed. With no field, marks any edit of the record. */
export function Mine({ editing, record, field }: { editing: Editing; record: string; field?: string }) {
  const fields = editing.records[record]?.fields ?? {};
  const edited = field === undefined ? Object.keys(fields).length > 0
    : Object.keys(fields).some((name) => name === field || name.startsWith(`${field}.`));
  return edited ? <> <span className="mine">Edited by you</span></> : null;
}

export function Added({ editing, record }: { editing: Editing; record: string }) {
  // A place made from a scene label has your record too, but you did not add the place.
  const added = record.split(":")[1]?.startsWith("a-") && editing.records[record]?.source === "author";
  return added ? <> <span className="mine">Added by you</span></> : null;
}

/** What the value was before the author's edit, for the form to offer. */
export function before(editing: Editing, record: string, field: string) {
  const entry = editing.records[record]?.fields[field];
  return entry ? { mine: showValue(entry.aiValue, field, editing.names) } : {};
}

/** Where the AI has changed its mind about something the author edited. */
export function Suggestions({ editing, record, title }: { editing: Editing; record: string; title?: string }) {
  const { editor, names } = editing;
  const conflicts = Object.entries(editing.records[record]?.fields ?? {}).filter(([, { conflict }]) => conflict);
  if (!editor || !conflicts.length) return null;
  return (
    <aside className="panel suggestions" aria-label={title ? `AI suggestions for ${title}` : "AI suggestions"}>
      {conflicts.map(([field, { aiValue }]) => (
        <div key={field}>
          <p>{title && <><strong>{title}</strong> · </>}The AI now suggests for <em>{fieldLabel(field, names)}</em>: {showValue(aiValue, field, names)}</p>
          <div className="map-edit-buttons">
            <ActionButton editor={editor} action={{ type: "keep", key: record, field }} label="Keep mine" />
            <ActionButton editor={editor} action={{ type: "revert", key: record, field }} label="Use AI’s" />
          </div>
        </div>
      ))}
    </aside>
  );
}

export function ReadOnlyHint({ editing }: { editing: Editing }) {
  if (!editing.readOnly) return null;
  return (
    <p className="muted small">
      {editing.readOnly === "demo" ? "The demo cannot be edited. Open your own project to edit."
        : <>To edit this text, <Link href="/upgrade">upgrade the project</Link>.</>}
    </p>
  );
}

/** Merge, remove, and give back to the AI. Kept closed, out of the way of reading. */
export function ManageRecord({ editing, record, name, mergeOptions, list, page }: {
  editing: Editing;
  record: string;
  name: string;
  mergeOptions?: { value: string; label: string }[];
  /** Where to go after removing it. */
  list: string;
  /** Path of a record page, followed by its ID. */
  page?: string;
}) {
  const { editor } = editing;
  if (!editor) return null;
  const entry = editing.records[record];
  return (
    <details className="manage-record">
      <summary>{mergeOptions ? "Merge or remove" : "Remove"}</summary>
      {mergeOptions && mergeOptions.length > 0 && (
        <PickForm editor={editor} type="merge" source={record} label={`Merge ${name} into`} submit="Merge"
          options={mergeOptions} then={page}
          confirm={`Merge ${name} into the one you chose? It is shown as one record, and you can undo this under Your changes.`} />
      )}
      <div className="map-edit-buttons">
        <ActionButton editor={editor} action={{ type: "remove", key: record }} label={`Remove ${name}`} go={list}
          confirm={`Remove ${name}? It is hidden, and you can restore it under Your changes.`} />
        {entry?.replaces && (
          <ActionButton editor={editor} action={{ type: "useAi", key: record.replace(/^place:/, "location:") }}
            label="Use the AI’s version" confirm="Drop your version of this record and show the AI’s?" />
        )}
      </div>
    </details>
  );
}
