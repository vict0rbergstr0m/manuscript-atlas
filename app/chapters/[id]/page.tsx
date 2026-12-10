import Link from "next/link";
import { notFound } from "next/navigation";
import { readManuscriptChapter } from "../../../lib/chapter-source";
import { chapterAppearances, chapterGlossary } from "../../../lib/chapter-appearances";
import { glossaryHref, glossaryThrough } from "../../../lib/glossary";
import { bundledDemo, requireManuscript, scenesInChapter, type Manuscript } from "../../../lib/manuscript";
import { buildPlaces, placeHref } from "../../../lib/places";
import { ChapterProse } from "../../chapter-prose";
import { ChapterAppearancesPanel } from "../../chapter-appearances";
import { NotesPanel } from "../../notes-panel";

export const dynamic = "force-dynamic";

function ChapterNavigation({ previous, next, label }: {
  previous?: Manuscript["chapters"][number];
  next?: Manuscript["chapters"][number];
  label: string;
}) {
  if (!previous && !next) return null;
  return (
    <nav className="chapter-navigation" aria-label={label}>
      {previous && (
        <Link href={`/chapters/${previous.id}`} rel="prev">
          <span className="eyebrow">← Previous chapter</span>
          <strong>{previous.title}</strong>
        </Link>
      )}
      {next && (
        <Link href={`/chapters/${next.id}`} rel="next">
          <span className="eyebrow">Next chapter →</span>
          <strong>{next.title}</strong>
        </Link>
      )}
    </nav>
  );
}

export default async function ChapterPage({ params }: PageProps<"/chapters/[id]">) {
  const { id } = await params;
  const { data, filename, notes, sourcePath } = await requireManuscript();
  const { chapters, characters, scenes } = data;
  const index = chapters.findIndex((entry) => entry.id === id);
  const chapter = chapters[index];
  if (!chapter) notFound();

  const sources = await readManuscriptChapter(filename, sourcePath, chapter);
  const catalog = buildPlaces(data);
  const { places, scenes: scenePlaces } = catalog;
  const previous = chapters[index - 1];
  const next = chapters[index + 1];

  return (
    <>
      <Link className="back" href="/">← Manuscript</Link>
      <header className="page-heading">
        <p className="eyebrow">Chapter {index + 1}</p>
        <h1>{chapter.title}</h1>
        <p className="lede">{chapter.summary}</p>
      </header>
      <ChapterNavigation previous={previous} next={next} label="Chapter navigation before text" />
      {sources.some(({ markdown }) => markdown !== undefined) ? (
        <>
          {filename === bundledDemo.value && <p className="muted">Demo chapter excerpt</p>}
          <ChapterProse sources={sources} mentions={[
            ...characters.map((character) => ({
              names: [character.name, ...character.aliases ?? []], href: `/characters/${character.id}`,
            })),
            ...[...places.values()].map((place) => ({
              names: [place.name, ...place.aliases], href: placeHref(place.id, id),
            })),
            ...glossaryThrough(data, id).map((entry) => ({
              names: [entry.term, ...entry.aliases ?? []], href: glossaryHref(entry.id, id), definition: entry.definition,
            })),
          ]} />
          <ChapterNavigation previous={previous} next={next} label="Chapter navigation after text" />
        </>
      ) : <div className="panel chapter-source-status muted">
        {sources.map(({ label, message }, index) => <p key={index}>{label && `${label} · `}{message}</p>)}
      </div>}
      <ChapterAppearancesPanel chapterId={id} appearances={chapterAppearances(data, chapter, catalog)}
        glossary={chapterGlossary(data, id, sources)} />
      <div className="columns chapter-details">
        <section className="panel" aria-labelledby="scenes-heading">
          <h2 id="scenes-heading">Scenes</h2>
          <ol className="entry-list">
            {scenesInChapter(scenes, id).map((scene, sceneIndex) => {
              const pov = characters.find((entry) => entry.id === scene.povId);
              const place = scenePlaces.get(scene.id);
              return (
                <li key={scene.id}>
                  <p className="eyebrow">Scene {sceneIndex + 1}</p>
                  <h3><Link href={`/scenes/${scene.id}`}>{scene.title}</Link></h3>
                  <p>{scene.change}</p>
                  {pov && <p className="small">POV <Link href={`/characters/${pov.id}`}>{pov.name}</Link></p>}
                  {place && <p className="small"><Link href={placeHref(place.id, id)}>{place.name}</Link></p>}
                </li>
              );
            })}
          </ol>
        </section>
        <NotesPanel key={filename} filename={filename} store={notes} targetType="chapter" targetId={id} />
      </div>
    </>
  );
}
