import Link from "next/link";
import { notFound } from "next/navigation";
import { editing as editingFor } from "../../../lib/editing";
import { requireManuscript, sceneLocation } from "../../../lib/manuscript";
import { textFields } from "../../editing/fields";
import { Added, before, ManageRecord, Mine, ReadOnlyHint, Suggestions } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";
import { NotesPanel } from "../../notes-panel";

export const dynamic = "force-dynamic";

export default async function CharacterPage({ params }: PageProps<"/characters/[id]">) {
  const { id } = await params;
  const manuscript = await requireManuscript();
  const { data, filename, notes } = manuscript;
  const { characters, scenes } = data;
  const character = characters.find((entry) => entry.id === id);
  if (!character) notFound();
  const editing = editingFor(manuscript);
  const record = `character:${id}`;
  const mine = (field?: string) => <Mine editing={editing} record={record} field={field} />;
  const sheet = [
    ["startingSituation", "Starting situation"], ["goal", "Goal"], ["pressure", "Pressure"], ["latestState", "Latest state"],
  ] as const;
  const sceneName = (sceneId: string) => `${sceneLocation(data, sceneId)} · ${editing.names.scenes[sceneId]}`;
  const used = new Set(character.turningPoints.map(({ sceneId }) => sceneId));

  return (
    <>
      <Link className="back" href="/characters">← Characters</Link>
      <header className="page-heading">
        <p className="eyebrow">{character.role}{mine("role")}</p>
        <h1>{character.name}</h1>
        {mine("name")}<Added editing={editing} record={record} />
        {character.aliases?.length ? <p className="muted">Also called {character.aliases.join(", ")}{mine("aliases")}</p> : null}
      </header>
      <Suggestions editing={editing} record={record} />
      <div className="columns">
        <div className="stack">
          <section className="panel" aria-labelledby="sheet-heading">
            <h2 id="sheet-heading">Character sheet</h2>
            <dl className="fields">
              {sheet.map(([field, label]) => <div key={field}><dt>{label}{mine(field)}</dt><dd>{character[field]}</dd></div>)}
            </dl>
            {character.turningPoints.length > 0 && (
              <>
                <h3 className="subheading">Turning points</h3>
                <ul className="entry-list">
                  {character.turningPoints.map((point, index) => (
                    <li key={`${point.sceneId}:${index}`}>
                      <Link href={`/scenes/${point.sceneId}`}>{sceneLocation(data, point.sceneId)}</Link>
                      {mine(`turningPoints.${point.sceneId}`)}
                      <p>{point.description}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {editing.editor ? (
              <>
                <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit character sheet"
                  fields={[
                    ...textFields(editing, record, [
                      ["name", "Name", "text", character.name], ["aliases", "Also called", "list", character.aliases],
                      ["role", "Role", "text", character.role],
                      ...sheet.map(([field, label]) => [field, label, "area", character[field]] as [string, string, "area", string]),
                    ]),
                    ...character.turningPoints.map((point) => ({
                      type: "point" as const, name: `turningPoints.${point.sceneId}`, value: point.description,
                      label: `Turning point · ${sceneName(point.sceneId)}`,
                      ...before(editing, record, `turningPoints.${point.sceneId}`),
                    })),
                  ]}
                  newItem={{ prefix: "turningPoints", label: "Add a turning point",
                    scenes: scenes.filter((scene) => !used.has(scene.id)).map((scene) => ({ value: scene.id, label: sceneName(scene.id) })) }} />
                <ManageRecord editing={editing} record={record} name={character.name} list="/characters" page="/characters/"
                  mergeOptions={characters.filter((other) => other.id !== id).map((other) => ({ value: `character:${other.id}`, label: other.name }))} />
              </>
            ) : <ReadOnlyHint editing={editing} />}
          </section>
          <section className="panel" aria-labelledby="appearances-heading">
            <h2 id="appearances-heading">Scene appearances</h2>
            <ul className="entry-list">
              {scenes.filter((scene) => scene.characterIds.includes(id)).map((scene) => (
                <li key={scene.id}>
                  <p className="eyebrow">{sceneLocation(data, scene.id)}</p>
                  <Link href={`/scenes/${scene.id}`}>{scene.title}</Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <NotesPanel key={filename} filename={filename} store={notes} targetType="character" targetId={id} />
      </div>
    </>
  );
}
