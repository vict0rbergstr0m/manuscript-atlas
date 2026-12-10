import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManuscript, sceneLocation } from "../../../lib/manuscript";
import { NotesPanel } from "../../notes-panel";

export const dynamic = "force-dynamic";

export default async function CharacterPage({ params }: PageProps<"/characters/[id]">) {
  const { id } = await params;
  const { data, filename, notesPath } = await requireManuscript();
  const { characters, scenes } = data;
  const character = characters.find((entry) => entry.id === id);
  if (!character) notFound();

  return (
    <>
      <Link className="back" href="/characters">← Characters</Link>
      <header className="page-heading">
        <p className="eyebrow">{character.role}</p>
        <h1>{character.name}</h1>
      </header>
      <div className="columns">
        <div className="stack">
          <section className="panel" aria-labelledby="sheet-heading">
            <h2 id="sheet-heading">Character sheet</h2>
            <dl className="fields">
              <div><dt>Starting situation</dt><dd>{character.startingSituation}</dd></div>
              <div><dt>Goal</dt><dd>{character.goal}</dd></div>
              <div><dt>Pressure</dt><dd>{character.pressure}</dd></div>
              <div><dt>Latest state</dt><dd>{character.latestState}</dd></div>
            </dl>
            {character.turningPoints.length > 0 && (
              <>
                <h3 className="subheading">Turning points</h3>
                <ul className="entry-list">
                  {character.turningPoints.map((point) => (
                    <li key={point.sceneId}>
                      <Link href={`/scenes/${point.sceneId}`}>{sceneLocation(data, point.sceneId)}</Link>
                      <p>{point.description}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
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
        <NotesPanel key={filename} filename={filename} notesPath={notesPath} targetType="character" targetId={id} />
      </div>
    </>
  );
}
