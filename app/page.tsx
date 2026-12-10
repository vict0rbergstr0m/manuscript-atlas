import Link from "next/link";
import { redirect } from "next/navigation";
import { bundledDemo, requireManuscript } from "../lib/manuscript";
import { manuscriptNotes, unresolvedNoteCounts } from "../lib/notes";
import { buildPlaces } from "../lib/places";
import { buildMap, buildMapEditor } from "./map-data";
import { OverviewViews } from "./overview-views";
import { buildTimeline } from "./timeline-data";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: PageProps<"/">) {
  const query = await searchParams;
  if (query.view === "network") {
    const chapter = typeof query.chapter === "string" ? `?chapter=${encodeURIComponent(query.chapter)}` : "";
    redirect(`/${chapter}#character-network`);
  }

  const { data, filename, notes, revision } = await requireManuscript();
  const { title, sample, characters } = data;
  const snapshot = await manuscriptNotes(notes);
  const catalog = buildPlaces(data);
  const model = buildTimeline(data, unresolvedNoteCounts(snapshot.notes), catalog);
  const map = buildMap(data, filename, catalog);
  const initialView = query.view === "map" ? "map" : "timeline";
  const initialChapter = data.chapters.find(({ id }) => id === query.chapter)?.id;
  const highlightedPlace = typeof query.place === "string" ? query.place : undefined;
  const file = revision ? { manuscript: filename, revision } : undefined;
  const mapEditor = file ? buildMapEditor(data, catalog, file) : undefined;

  return (
    <>
      <header className="page-heading overview-heading">
        {sample && <p className="eyebrow">{filename === bundledDemo.value ? "Bundled demo" : "Sample manuscript"}</p>}
        <h1>{title}</h1>
      </header>
      <OverviewViews key={JSON.stringify([filename, initialView, initialChapter, highlightedPlace])}
        timeline={model} map={map} mapEditor={mapEditor} plotEditor={file} noteError={snapshot.error}
        initialView={initialView} initialChapter={initialChapter} highlightedPlace={highlightedPlace}>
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
