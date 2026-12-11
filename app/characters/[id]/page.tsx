import Link from "next/link";
import { notFound } from "next/navigation";
import { characterLooks } from "../../../lib/character-colors";
import { editing as editingFor } from "../../../lib/editing";
import { requireManuscript, sceneLocation } from "../../../lib/manuscript";
import { fullName } from "../../../lib/schema/titles";
import { characterOverview } from "../../../lib/story";
import { textFields } from "../../editing/fields";
import { Added, before, ManageRecord, Mine, ReadOnlyHint, Suggestions } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";
import { NotesPanel } from "../../notes-panel";
import { Avatar } from "../../ui/avatar";
import { Tips } from "../../ui/tips";
import { Appearances } from "./appearances";
import { LookEditor } from "./look-editor";

export const dynamic = "force-dynamic";

function Facts({ id, facts }: { id: string; facts: ReturnType<typeof characterOverview>["knows"] }) {
  return (
    <ul className="turns">
      {facts.map((entry) => (
        <li key={entry.id}>
          {entry.at ? <Link href={`/scenes/${entry.at.scene.id}`}>{entry.at.label}</Link> : <span className="muted">From the start</span>}
          <p><Link href={`/story?character=${id}#fact-${entry.id}`}>{entry.fact}</Link></p>
        </li>
      ))}
    </ul>
  );
}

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
  const name = fullName(character);
  const overview = characterOverview(data, id);
  const look = characterLooks(data, filename)[id];
  const figures: [string, number][] = [
    ["Scenes", overview.scenes.length], ["POV scenes", overview.pov],
    ["Chapters", overview.chapters.filter((chapter) => chapter.scenes.length).length],
    ["Plotlines", overview.plots.length], ["Facts known", overview.knows.length], ["Objects held", overview.holds.length],
  ];

  return (
    <div className="wide character-page">
      <Link className="back" href="/characters">← Characters</Link>
      <header className="page-heading">
        <p className="eyebrow">{character.role}{mine("role")}</p>
        <h1 className="with-avatar"><Avatar look={look} name={character.name} large />{name}</h1>
        {mine("title")}{mine("name")}<Added editing={editing} record={record} />
        {character.aliases?.length ? <p className="muted">Also called {character.aliases.join(", ")}{mine("aliases")}</p> : null}
        <dl className="figures">
          {figures.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </header>
      <Suggestions editing={editing} record={record} />
      <Tips />
      <div className="stack">
        <section className="panel" aria-labelledby="sheet-heading">
          <h2 id="sheet-heading">Character sheet</h2>
          <dl className="sheet">
            {sheet.map(([field, label]) => <div key={field}><dt>{label}{mine(field)}</dt><dd>{character[field] || <span className="muted">—</span>}</dd></div>)}
          </dl>
          {editing.editor ? (
            <div className="sheet-tools">
              <LookEditor key={look.color} editor={editing.editor} character={id} look={look} />
              <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit character sheet"
                fields={[
                  ...textFields(editing, record, [
                    ["title", "Title (optional)", "text", character.title], ["name", "Name", "text", character.name],
                    ["aliases", "Also called", "list", character.aliases], ["role", "Role", "text", character.role],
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
              <ManageRecord editing={editing} record={record} name={name} list="/characters" page="/characters/"
                mergeOptions={characters.filter((other) => other.id !== id).map((other) => ({ value: `character:${other.id}`, label: fullName(other) }))} />
            </div>
          ) : <ReadOnlyHint editing={editing} />}
        </section>
        <section className="panel" aria-labelledby="appearances-heading">
          <h2 id="appearances-heading">Scene appearances</h2>
          <Appearances chapters={overview.chapters} />
        </section>
        <div className="character-columns">
          <div className="stack">
            {character.turningPoints.length > 0 && (
              <section className="panel" aria-labelledby="turns-heading">
                <h2 id="turns-heading">Turning points</h2>
                <ul className="turns">
                  {character.turningPoints.map((point, index) => (
                    <li key={`${point.sceneId}:${index}`}>
                      <Link href={`/scenes/${point.sceneId}`}>{sceneLocation(data, point.sceneId)}</Link>
                      <p>{point.description}{mine(`turningPoints.${point.sceneId}`)}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {overview.knows.length > 0 && (
              <section className="panel" aria-labelledby="knows-heading">
                <h2 id="knows-heading">Facts known</h2>
                <Facts id={id} facts={overview.knows.slice(0, 8)} />
                {overview.knows.length > 8 && (
                  <details className="bible-more">
                    <summary>{overview.knows.length - 8} more facts</summary>
                    <Facts id={id} facts={overview.knows.slice(8)} />
                  </details>
                )}
              </section>
            )}
          </div>
          <div className="stack">
            {overview.plots.length > 0 && (
              <section className="panel" aria-labelledby="plots-heading">
                <h2 id="plots-heading">Plotlines</h2>
                <ul className="side-list">
                  {overview.plots.map((plot) => <li key={plot.id}><Link href={`/plots/${plot.id}`}>{plot.title}</Link></li>)}
                </ul>
              </section>
            )}
            {overview.holds.length > 0 && (
              <section className="panel" aria-labelledby="objects-heading">
                <h2 id="objects-heading">Objects held</h2>
                <ul className="side-list">
                  {overview.holds.map((object) => (
                    <li key={object.id}>
                      <Link href={`/story#object-${object.id}`}>{object.name}</Link>
                      <span className="muted small"> · ch. {object.chapters.join(", ")}{object.now && " · still has it"}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <NotesPanel key={filename} filename={filename} store={notes} targetType="character" targetId={id} />
          </div>
        </div>
      </div>
    </div>
  );
}
