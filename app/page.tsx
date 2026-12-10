import Link from "next/link";
import { bundledDemo, requireManuscript } from "../lib/manuscript";
import { manuscriptNotes, unresolvedNoteCounts } from "../lib/notes";
import { buildMap } from "./map-data";
import { OverviewViews } from "./overview-views";
import { buildTimeline } from "./timeline-data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { data, filename, notes, revision } = await requireManuscript();
  const { title, sample, characters } = data;
  const snapshot = await manuscriptNotes(notes);
  const model = buildTimeline(data, unresolvedNoteCounts(snapshot.notes));
  const mapEditor = revision ? { manuscript: filename, revision, locations: data.map?.locations ?? [] } : undefined;

  return (
    <>
      <header className="page-heading overview-heading">
        {sample && <p className="eyebrow">{filename === bundledDemo.value ? "Bundled demo" : "Sample manuscript"}</p>}
        <h1>{title}</h1>
      </header>
      <OverviewViews key={filename} timeline={model} map={buildMap(data, filename)} mapEditor={mapEditor} noteError={snapshot.error}>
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
      </OverviewViews>
    </>
  );
}
