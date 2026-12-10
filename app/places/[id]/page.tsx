import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireManuscript } from "../../../lib/manuscript";
import { buildPlaces, describePlace, placeHref } from "../../../lib/places";
import { PlaceAppearances, placeDescription } from "../../place-details";

export default async function PlacePage({ params, searchParams }: PageProps<"/places/[id]">) {
  const [manuscript, { id }, query] = await Promise.all([requireManuscript(), params, searchParams]);
  const { data } = manuscript;
  const { places } = buildPlaces(data);
  const originId = typeof query.chapter === "string" ? query.chapter : undefined;
  if (Array.isArray(query.through)) notFound();
  const throughId = typeof query.through === "string" ? query.through : undefined;
  const oldId = id.startsWith("map-name-") ? id.slice(4) : undefined;
  if (oldId && places.get(oldId)?.mapLocationId === oldId) {
    redirect(placeHref(oldId, originId, throughId));
  }
  const place = places.get(id);
  if (!place) notFound();

  const origin = data.chapters.find(({ id }) => id === originId);
  const details = describePlace(data, place);
  const through = throughId === undefined ? undefined : data.chapters.findIndex(({ id }) => id === throughId) + 1;
  const chapters = through === undefined ? details.chapters : details.chapters.filter(({ number }) => number <= through);
  if (through !== undefined && !chapters.length) notFound();
  const description = placeDescription(details, through ?? data.chapters.length);
  const mapChapter = throughId ?? place.mapChapterId;
  const mapHref = place.mapLocationId && mapChapter
    ? `/?${new URLSearchParams({ view: "map", chapter: mapChapter, place: place.mapLocationId })}`
    : undefined;

  return (
    <>
      <Link className="back" href={origin ? `/chapters/${origin.id}` : throughId && mapHref ? mapHref : "/places"}>
        ← {origin?.title ?? (throughId && mapHref ? "Map" : "Locations")}
      </Link>
      <header className="page-heading">
        <p className="eyebrow">Place</p>
        <h1>{place.name}</h1>
        {description && <p className="lede place-description">{description}</p>}
        {mapHref && <p className="lede"><Link href={mapHref}>Find on map</Link></p>}
      </header>
      <section className="panel" aria-labelledby="place-chapters">
        <h2 id="place-chapters">Chapters and scenes</h2>
        <PlaceAppearances chapters={chapters} />
      </section>
    </>
  );
}
