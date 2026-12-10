import Link from "next/link";
import { bundledDemo, requireManuscript } from "../lib/manuscript";
import { manuscriptNotes, unresolvedNoteCounts } from "../lib/notes";
import { PlotTimeline } from "./plot-timeline";
import { buildTimeline } from "./timeline-data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { data, filename, notes } = await requireManuscript();
  const { title, sample, characters } = data;
  const snapshot = await manuscriptNotes(notes);
  const model = buildTimeline(data, unresolvedNoteCounts(snapshot.notes));

  return (
    <>
      <header className="page-heading overview-heading">
        {sample && <p className="eyebrow">{filename === bundledDemo.value ? "Bundled demo" : "Sample manuscript"}</p>}
        <h1>{title}</h1>
      </header>
      <section className="timeline-section" aria-labelledby="chapters-heading">
        <h2 className="timeline-heading" id="chapters-heading">{model.lanes.length ? "Plotline timeline" : "Chapter timeline"}</h2>
        {snapshot.error && <p className="error">{snapshot.error}</p>}
        <PlotTimeline key={filename} model={model} showNotes={!snapshot.error} />
      </section>
      {characters.length > 0 && (
        <section className="panel timeline-cast" aria-labelledby="characters-heading">
          <h2 id="characters-heading">Characters</h2>
          <ul className="timeline-cast-list" role="list">
            {characters.map((character) => (
              <li key={character.id}>
                <h3><Link href={`/characters/${character.id}`}>{character.name}</Link></h3>
                <p>{character.role}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
