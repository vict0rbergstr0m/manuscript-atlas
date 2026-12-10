import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireManuscript } from "../../../lib/manuscript";
import { buildPlaces } from "../../../lib/places";

export default async function PlacePage({ params, searchParams }: PageProps<"/places/[id]">) {
  const [manuscript, { id }, query] = await Promise.all([requireManuscript(), params, searchParams]);
  const { data } = manuscript;
  const { places } = buildPlaces(data);
  const oldId = id.startsWith("map-name-") ? id.slice(4) : undefined;
  if (oldId && places.get(oldId)?.mapLocationId === oldId) {
    redirect(`/places/${oldId}${typeof query.chapter === "string" ? `?chapter=${encodeURIComponent(query.chapter)}` : ""}`);
  }
  const place = places.get(id);
  if (!place) notFound();

  const origin = data.chapters.find(({ id }) => id === query.chapter);
  const chapters = data.chapters.filter(({ id }) => place.chapterIds.has(id));
  const mapHref = place.mapLocationId && place.mapChapterId
    ? `/?${new URLSearchParams({ view: "map", chapter: place.mapChapterId, place: place.mapLocationId })}`
    : undefined;

  return (
    <>
      <Link className="back" href={origin ? `/chapters/${origin.id}` : "/"}>← {origin?.title ?? "Manuscript"}</Link>
      <header className="page-heading">
        <p className="eyebrow">Place</p>
        <h1>{place.name}</h1>
        {mapHref && <p className="lede"><Link href={mapHref}>Find on map</Link></p>}
      </header>
      <section className="panel" aria-labelledby="place-chapters">
        <h2 id="place-chapters">Chapters and scenes</h2>
        {chapters.length === 0 && <p className="muted">This place has no chapter or scene links yet.</p>}
        <ol className="entry-list">
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <h3><Link href={`/chapters/${chapter.id}`}>{chapter.title}</Link></h3>
              <ul className="scene-shortcuts" role="list">
                {place.scenes.filter(({ chapterId }) => chapterId === chapter.id).map((scene) => (
                  <li key={scene.id}><Link href={`/scenes/${scene.id}`}>{scene.title}</Link></li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
