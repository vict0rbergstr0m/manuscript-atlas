import Link from "next/link";
import { chapters, characters, sample, scenesInChapter, title } from "../lib/manuscript";

export default function Home() {
  return (
    <>
      <header className="page-heading overview-heading">
        {sample && <p className="eyebrow">Sample manuscript</p>}
        <h1>{title}</h1>
      </header>
      <div className="columns">
        <section className="panel" aria-labelledby="chapters-heading">
          <h2 id="chapters-heading">Chapters</h2>
          <ol className="entry-list">
            {chapters.map((chapter, index) => {
              const chapterScenes = scenesInChapter(chapter.id);
              return (
                <li className="chapter-entry" key={chapter.id}>
                  <span className="chapter-number" aria-label={`Chapter ${index + 1}`}>{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <h3><Link href={`/chapters/${chapter.id}`}>{chapter.title}</Link></h3>
                    <p>{chapter.summary}</p>
                    <ul className="scene-shortcuts" aria-label={`Scenes in ${chapter.title}`}>
                      {chapterScenes.map((scene) => (
                        <li key={scene.id}><Link href={`/scenes/${scene.id}`}>{scene.title}</Link></li>
                      ))}
                    </ul>
                  </div>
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
