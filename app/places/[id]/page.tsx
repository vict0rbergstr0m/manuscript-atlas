import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { editing as editingFor } from "../../../lib/editing";
import { requireManuscript } from "../../../lib/manuscript";
import { buildPlaces, describePlace, placeHref } from "../../../lib/places";
import { chapterOptions, textFields } from "../../editing/fields";
import { Added, ManageRecord, Mine, ReadOnlyHint } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";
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
  const released = placeDescription(details, through ?? data.chapters.length);
  // Outside a reading position this is your own page, so a private description shows too.
  const description = released ?? (through === undefined && !originId ? details.note?.description : undefined);
  const editing = editingFor(manuscript);
  const key = `place:${place.id}`;
  const record = `location:${place.mapLocationId}`;
  const mine = (field: string) => <Mine editing={editing} record={record} field={field} />;
  const mapChapter = throughId ?? place.mapChapterId;
  const pin = data.map?.locations.find((location) => location.id === place.mapLocationId);
  const mapHref = place.mapLocationId && pin?.x !== undefined && mapChapter
    ? `/?${new URLSearchParams({ view: "map", chapter: mapChapter, place: place.mapLocationId })}#map`
    : undefined;

  return (
    <div className="wide">
      <Link className="back" href={origin ? `/chapters/${origin.id}` : throughId && mapHref ? mapHref : "/places"}>
        ← {origin?.title ?? (throughId && mapHref ? "Map" : "Locations")}
      </Link>
      <header className="page-heading">
        <p className="eyebrow">Place</p>
        <h1>{place.name}</h1>
        {mine("name")}<Added editing={editing} record={record} />
        {description && <p className="lede place-description">{description}</p>}
        {description && !released && <p className="muted small">Only you see this description.</p>}
      </header>
      <div className="detail-columns">
        <aside className="panel detail-side" aria-label="About this place">
          <dl className="fields">
            {place.aliases.length > 0 && <div><dt>Also called{mine("aliases")}</dt><dd>{place.aliases.join(", ")}</dd></div>}
            <div>
              <dt>Appears in</dt>
              <dd>
                {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"} · {chapters.reduce((total, chapter) => total + chapter.scenes.length, 0)} scenes
              </dd>
            </div>
          </dl>
          {mapHref && <p><Link href={mapHref}>Find on map</Link></p>}
          {editing.editor ? (
            <>
              <RecordForm editor={editing.editor} target={{ key }} summary="Edit location"
                fields={[
                  ...textFields(editing, record, [["name", "Name", "text", place.name], ["aliases", "Also called", "list", place.aliases]]),
                  ...textFields(editing, record, [["description", "Description", "area", details.note?.description]]),
                  { type: "select", name: "visibleFromChapterId", label: "Show description from chapter",
                    value: details.note?.visibleFromChapterId ?? "", options: chapterOptions(editing, "Only you") },
                ]} />
              <ManageRecord editing={editing} record={key} name={place.name} list="/places" page="/places/"
                mergeOptions={[...places.values()].filter((other) => other.id !== place.id)
                  .sort((a, b) => a.name.localeCompare(b.name)).map((other) => ({ value: `place:${other.id}`, label: other.name }))} />
            </>
          ) : <ReadOnlyHint editing={editing} />}
        </aside>
        <section className="panel place-chapters" aria-labelledby="place-chapters">
          <h2 id="place-chapters">Chapters and scenes</h2>
          <PlaceAppearances chapters={chapters} />
        </section>
      </div>
    </div>
  );
}
