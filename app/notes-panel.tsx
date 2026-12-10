import { notesFor } from "../lib/notes";
import { noteStatuses, type NoteTarget } from "../lib/note-types";
import { submitNote } from "./actions";
import { NoteForm } from "./note-form";

export async function NotesPanel({ targetType, targetId }: { targetType: NoteTarget; targetId: string }) {
  const notes = await notesFor(targetType, targetId);

  return (
    <section className="panel notes" aria-labelledby="notes-heading">
      <h2 id="notes-heading">Revision notes</h2>
      {notes.length === 0 && <p className="muted">No notes yet.</p>}
      {notes.map((note) => (
        <article className="note" key={note.id}>
          <div className="note-heading">
            <h3>{note.title}</h3>
            <span className="status">{noteStatuses[note.status]}</span>
          </div>
          <p className="note-body">{note.body}</p>
          <details>
            <summary>Edit note</summary>
            <NoteForm
              action={submitNote.bind(null, targetType, targetId, note.id)}
              initial={{ attempt: "", fields: note, revision: note.revision }}
              editing
            />
          </details>
        </article>
      ))}
      <details className="new-note">
        <summary>New note</summary>
        <NoteForm
          action={submitNote.bind(null, targetType, targetId, null)}
          initial={{ attempt: "", fields: { title: "", body: "", status: "open" }, revision: "" }}
        />
      </details>
    </section>
  );
}
