import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { requireManuscript } from "../../lib/manuscript";
import { textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";

export default async function CharactersPage() {
  const manuscript = await requireManuscript();
  const editing = editingFor(manuscript);
  const { characters } = manuscript.data;

  return (
    <>
      <header className="page-heading"><h1>Characters</h1></header>
      {characters.length === 0 && <p className="muted">No characters yet.</p>}
      <ul className="character-grid">
        {characters.map((character) => (
          <li className="panel" key={character.id}>
            <p className="eyebrow">{character.role}</p>
            <h2><Link href={`/characters/${character.id}`}>{character.name}</Link></h2>
            <p>{character.startingSituation}</p>
            <Added editing={editing} record={`character:${character.id}`} />
            <Mine editing={editing} record={`character:${character.id}`} />
          </li>
        ))}
      </ul>
      <section className="panel add-record" aria-label="Add a character">
        {editing.editor ? (
          <RecordForm editor={editing.editor} target={{ add: "character" }} summary="Add a character" submit="Add character"
            then="/characters/" fields={textFields(editing, "", [
              ["name", "Name", "text", ""], ["aliases", "Also called", "list", []], ["role", "Role", "text", ""],
              ["startingSituation", "Starting situation", "area", ""], ["goal", "Goal", "area", ""],
              ["pressure", "Pressure", "area", ""], ["latestState", "Latest state", "area", ""],
            ])} />
        ) : <ReadOnlyHint editing={editing} />}
      </section>
    </>
  );
}
