import Link from "next/link";
import { requireManuscript, scenesInChapter } from "../lib/manuscript";
import { manuscriptNotes, unresolvedNoteCounts } from "../lib/notes";

export const dynamic = "force-dynamic";

const wordCountFormat = new Intl.NumberFormat("en");

export default async function Home() {
  const { data: { chapters, characters, sample, scenes, title }, notesPath } = await requireManuscript();
  const snapshot = await manuscriptNotes(notesPath);
  const noteCounts = unresolvedNoteCounts(snapshot.notes);

  return (
    <>
      <header className="page-heading overview-heading">
        {sample && <p className="eyebrow">Sample manuscript</p>}
        <h1>{title}</h1>
      </header>
      <div className="columns overview-columns">
        <section aria-labelledby="chapters-heading">
          <h2 className="timeline-heading" id="chapters-heading">Chapter timeline</h2>
          {snapshot.error && <p className="error">{snapshot.error}</p>}
          <ol className="chapter-timeline" role="list">
            {chapters.map((chapter, index) => {
              const chapterScenes = scenesInChapter(scenes, chapter.id);
              const povNames = [...new Set(chapterScenes.map((scene) => scene.povId))]
                .map((id) => characters.find((character) => character.id === id)?.name)
                .filter(Boolean);
              const chapterNotes = noteCounts.chapter.get(chapter.id) ?? 0;
              const sceneNotes = chapterScenes.reduce((count, scene) => count + (noteCounts.scene.get(scene.id) ?? 0), 0);

              return (
                <li className="timeline-entry" key={chapter.id}>
                  <details className="timeline-chapter" name="chapters" open={index === 0}>
                    <summary className="timeline-toggle" aria-label={`Chapter ${index + 1}, ${chapter.title}`}>
                      <span className="timeline-node" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                      <span className="timeline-title">{chapter.title}</span>
                      <span className="timeline-chevron" aria-hidden="true" />
                    </summary>
                    <div className="timeline-content">
                      <p className="timeline-summary">{chapter.summary}</p>
                      <dl className="timeline-meta">
                        {povNames.length > 0 && <div><dt>POV</dt><dd>{povNames.join(", ")}</dd></div>}
                        <div><dt>Scenes</dt><dd>{chapterScenes.length}</dd></div>
                        {chapter.wordCount != null && <div><dt>Words</dt><dd>{wordCountFormat.format(chapter.wordCount)}</dd></div>}
                        {!snapshot.error && <div><dt>Unresolved notes</dt><dd>{chapterNotes + sceneNotes}</dd></div>}
                      </dl>
                      {chapterScenes.length > 0 && (
                        <ol className="timeline-scenes" role="list" aria-label={`Scenes in ${chapter.title}`}>
                          {chapterScenes.map((scene, sceneIndex) => {
                            const count = noteCounts.scene.get(scene.id) ?? 0;
                            return (
                              <li key={scene.id}>
                                <span className="timeline-scene-number" aria-hidden="true">{sceneIndex + 1}.</span>
                                <Link href={`/scenes/${scene.id}`}>{scene.title}</Link>
                                {count > 0 && (
                                  <Link className="timeline-note-link" href={`/scenes/${scene.id}#notes-heading`} aria-label={`${count} unresolved ${count === 1 ? "note" : "notes"} for ${scene.title}`}>
                                    {count} {count === 1 ? "note" : "notes"}
                                  </Link>
                                )}
                              </li>
                            );
                          })}
                        </ol>
                      )}
                      <div className="timeline-links">
                        <Link className="timeline-chapter-link" href={`/chapters/${chapter.id}`}>Open chapter <span aria-hidden="true">→</span></Link>
                        <Link href={`/chapters/${chapter.id}#notes-heading`}>Chapter notes{chapterNotes > 0 && ` (${chapterNotes})`}</Link>
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>
        <section className="panel" aria-labelledby="characters-heading">
          <h2 id="characters-heading">Characters</h2>
          <ul className="entry-list">
            {characters.map((character) => (
              <li key={character.id}>
                <h3><Link href={`/characters/${character.id}`}>{character.name}</Link></h3>
                <p>{character.role}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
