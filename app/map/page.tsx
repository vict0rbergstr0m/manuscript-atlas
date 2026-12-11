import type { Metadata } from "next";
import { requireManuscript } from "../../lib/manuscript";
import { buildPlaces } from "../../lib/places";
import { buildMap, buildMapPlaces } from "../map-data";
import { MapWorkspace } from "./map-workspace";

export const metadata: Metadata = { title: "Map" };
export const dynamic = "force-dynamic";

export default async function MapPage({ searchParams }: PageProps<"/map">) {
  const [{ data, filename, revision, layers }, query] = await Promise.all([requireManuscript(), searchParams]);
  const catalog = buildPlaces(data);
  const chapter = data.chapters.find(({ id }) => id === query.chapter)?.id ?? data.chapters[0]?.id;
  const place = typeof query.place === "string" ? query.place : undefined;
  const city = typeof query.city === "string" ? query.city : undefined;
  // Only a project you can write to is editable; types and new locations also need the upgraded layout.
  const editor = revision ? { manuscript: filename, revision, records: Boolean(layers) } : undefined;

  return (
    <div className="wide">
      <header className="page-heading">
        <h1>Map</h1>
      </header>
      <section className="map-section" aria-label="Map">
        <MapWorkspace key={JSON.stringify([filename, chapter, place, city])} model={buildMap(data, filename, catalog)}
          places={buildMapPlaces(data, catalog)} seed={data.map?.seed} widthKm={data.map?.widthKm} heightKm={data.map?.heightKm} features={data.map?.features}
          editor={editor} initialChapter={chapter} highlightedPlace={place} cityId={city} />
      </section>
    </div>
  );
}
