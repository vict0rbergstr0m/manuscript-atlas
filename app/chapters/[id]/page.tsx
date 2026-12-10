import Link from "next/link";
import { notFound } from "next/navigation";
import { requireManuscript, scenesInChapter } from "../../../lib/manuscript";
import { NotesPanel } from "../../notes-panel";

export const dynamic = "force-dynamic";

export default async function ChapterPage({ params }: PageProps<"/chapters/[id]">) {
  const { id } = await params;
  const { data, filename, notesPath } = await requireManuscript();
  const { chapters, characters, scenes } = data;
  const index = chapters.findIndex((entry) => entry.id === id);
  const chapter = chapters[index];
  if (!chapter) notFound();

  return (
    <>
      <Link className="back" href="/">← Manuscript</Link>
      <header className="page-heading">
        <p className="eyebrow">Chapter {index + 1}</p>
        <h1>{chapter.title}</h1>
        <p className="lede">{chapter.summary}</p>
      </header>
      <div className="columns">
        <section className="panel" aria-labelledby="scenes-heading">
          <h2 id="scenes-heading">Scenes</h2>
          <ol className="entry-list">
            {scenesInChapter(scenes, id).map((scene, sceneIndex) => {
              const pov = characters.find((entry) => entry.id === scene.povId);
              return (
                <li key={scene.id}>
                  <p className="eyebrow">Scene {sceneIndex + 1}</p>
                  <h3><Link href={`/scenes/${scene.id}`}>{scene.title}</Link></h3>
                  <p>{scene.change}</p>
                  {pov && <p className="small">POV <Link href={`/characters/${pov.id}`}>{pov.name}</Link></p>}
                </li>
              );
            })}
          </ol>
        </section>
        <NotesPanel key={filename} filename={filename} notesPath={notesPath} targetType="chapter" targetId={id} />
      </div>
    </>
  );
}
