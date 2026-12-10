import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManuscript, sceneLocation } from "../../../lib/manuscript";
import { buildPlaces, placeHref } from "../../../lib/places";
import { NotesPanel } from "../../notes-panel";

export const dynamic = "force-dynamic";

export default async function ScenePage({ params }: PageProps<"/scenes/[id]">) {
  const { id } = await params;
  const { data, filename, notes } = await requireManuscript();
  const { chapters, characters, scenes } = data;
  const scene = scenes.find((entry) => entry.id === id);
  const chapter = chapters.find((entry) => entry.id === scene?.chapterId);
  if (!scene || !chapter) notFound();
  const place = buildPlaces(data).scenes.get(id);
  const pov = characters.find((entry) => entry.id === scene.povId);

  return (
    <>
      <Link className="back" href={`/chapters/${chapter.id}`}>← {chapter.title}</Link>
      <header className="page-heading">
        <p className="eyebrow">{sceneLocation(data, id)}</p>
        <h1>{scene.title}</h1>
        {(place || scene.place || scene.time) && (
          <p className="lede">
            {place ? <Link href={placeHref(place.id, chapter.id)}>{scene.place || place.name}</Link> : scene.place}
            {(place || scene.place) && scene.time && " · "}{scene.time}
          </p>
        )}
      </header>
      <div className="columns">
        <div className="stack">
          <section className="panel" aria-labelledby="scene-heading">
            <h2 id="scene-heading">Scene record</h2>
            <dl className="fields">
              <div><dt>POV</dt><dd>{pov ? <Link href={`/characters/${pov.id}`}>{pov.name}</Link> : "Unspecified"}</dd></div>
              <div><dt>Goal</dt><dd>{scene.goal}</dd></div>
              <div><dt>What changes</dt><dd>{scene.change}</dd></div>
              <div><dt>First-read observation</dt><dd>{scene.readerNote}</dd></div>
            </dl>
            {scene.excerpt && <blockquote>{scene.excerpt}</blockquote>}
          </section>
          <section className="panel" aria-labelledby="cast-heading">
            <h2 id="cast-heading">Characters in this scene</h2>
            <ul className="scene-shortcuts">
              {characters.filter((character) => scene.characterIds.includes(character.id)).map((character) => (
                <li key={character.id}><Link href={`/characters/${character.id}`}>{character.name}</Link></li>
              ))}
            </ul>
          </section>
        </div>
        <NotesPanel key={filename} filename={filename} store={notes} targetType="scene" targetId={id} />
      </div>
    </>
  );
}
