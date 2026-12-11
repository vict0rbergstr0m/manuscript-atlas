import type { Metadata } from "next";
import { editing as editingFor } from "../../lib/editing";
import { requireManuscript } from "../../lib/manuscript";
import { buildPlaces } from "../../lib/places";
import { buildMap, buildMapEditor } from "../map-data";
import { MapView } from "./map-view";

export const metadata: Metadata = { title: "Map" };
export const dynamic = "force-dynamic";

export default async function MapPage({ searchParams }: PageProps<"/map">) {
  const [{ data, filename, revision }, query] = await Promise.all([requireManuscript(), searchParams]);
  const catalog = buildPlaces(data);
  const map = buildMap(data, filename, catalog);
  const editor = revision ? buildMapEditor(data, catalog, { manuscript: filename, revision }) : undefined;
  const chapter = data.chapters.find(({ id }) => id === query.chapter)?.id ?? data.chapters[0]?.id;
  const place = typeof query.place === "string" ? query.place : undefined;

  return (
    <div className="wide">
      <header className="page-heading">
        <h1>Map</h1>
      </header>
      <section className="map-section" aria-label="Map">
        <MapView key={JSON.stringify([filename, chapter, place])} model={map} editor={editor} initialChapter={chapter} highlightedPlace={place} />
      </section>
    </div>
  );
}
