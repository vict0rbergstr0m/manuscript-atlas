import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { editing as editingFor } from "../../../lib/editing";
import { requireManuscript } from "../../../lib/manuscript";
import { placeTree } from "../../../lib/place-tree";
import { buildPlaces, describePlace, placeHref } from "../../../lib/places";
import { describeCondition } from "../../../lib/schema/conditions";
import { mappedPlaceId } from "../../../lib/schema/place-names";
import { placeTypeGroups, placeTypeLabels } from "../../../lib/schema/place-types";
import { isSizedSettlement } from "../../../lib/schema/settlement";
import { chapterOptions, textFields } from "../../editing/fields";
import { Added, before, ManageRecord, ReadOnlyHint } from "../../editing/parts";
import { ActionButton, RecordForm } from "../../editing/record-form";
import { PlaceConditions } from "./conditions";
import { PlaceAppearances, placeDescription, type Appearance } from "../../place-details";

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
  const tree = placeTree(places, data.map?.locations);
  const inside = tree.descendants(place.id);
  // Scenes of the places inside count here too, each marked with its own place.
  const rolled = new Map<string, Appearance>(chapters.map((chapter) => [chapter.id, chapter]));
  for (const innerId of inside) {
    const inner = places.get(innerId)!;
    for (const chapter of describePlace(data, inner).chapters) {
      if (through !== undefined && chapter.number > through) continue;
      const known = rolled.get(chapter.id) ?? { ...chapter, scenes: [] };
      known.scenes = [...known.scenes, ...chapter.scenes.map((scene) => ({ ...scene, place: inner.name }))];
      rolled.set(chapter.id, known);
    }
  }
  const withInside = [...rolled.values()].sort((a, b) => a.number - b.number);
  // In a reading position a place shows once it or a place inside it has appeared.
  if (through !== undefined && !withInside.length) notFound();
  const sceneCount = (list: Appearance[]) => list.reduce((total, chapter) => total + chapter.scenes.length, 0);
  const counts = (list: Appearance[]) => `${list.length} ${list.length === 1 ? "chapter" : "chapters"} · ${sceneCount(list)} ${sceneCount(list) === 1 ? "scene" : "scenes"}`;
  const trail = tree.ancestors(place.id);
  const parent = tree.parent(place.id);
  const type = tree.type(place.id);
  const released = placeDescription(details, through ?? data.chapters.length);
  // Outside a reading position this is your own page, so a private description shows too.
  const description = released ?? (through === undefined && !originId ? details.note?.description : undefined);
  const editing = editingFor(manuscript);
  const { editor } = editing;
  const absorbed = (manuscript.layers?.aiPlaces.merged ?? []).filter(({ into }) => into === place.mapLocationId);
  const key = `place:${place.id}`;
  const record = `location:${place.mapLocationId}`;
  const mapChapter = throughId ?? place.mapChapterId;
  const pinOf = (id: string) => data.map?.locations.find((location) => location.id === places.get(id)?.mapLocationId);
  const opens = (id: string) => ["city", "town", "port"].includes(tree.type(id) ?? "") && pinOf(id)?.x !== undefined;
  // A placed city, town or port opens its own map, and so does a place inside one, which is highlighted there.
  const city = [place.id, ...[...trail].reverse()].find(opens);
  const pin = pinOf(place.id);
  const mapHref = (city || place.mapLocationId && pin?.x !== undefined)
    ? `/map?${new URLSearchParams({ ...(mapChapter ? { chapter: mapChapter } : {}), ...(city ? { city } : {}), place: city ? place.id : place.mapLocationId! })}`
    : undefined;

  // The conditions are stored against locations; the page works in place IDs.
  const conditions = (pin?.conditions ?? []).flatMap((condition) => {
    const target = places.get(mappedPlaceId(condition.to));
    return target ? [{ condition: { ...condition, to: target.id }, text: describeCondition(condition, target.name) }] : [];
  });
  const conditionTargets = [...places.values()].filter((other) => other.id !== place.id)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map((other) => ({ value: other.id, label: other.name }));

  return (
    <div className="wide">
      <Link className="back" href={origin ? `/chapters/${origin.id}` : throughId && mapHref ? mapHref : "/places"}>
        ← {origin?.title ?? (throughId && mapHref ? "Map" : "Locations")}
      </Link>
      <header className="page-heading">
        {trail.length > 0 && (
          <nav className="muted small" aria-label="Where this place lies">
            {trail.map((id) => <span key={id}><Link href={placeHref(id, originId, throughId)}>{places.get(id)!.name}</Link> › </span>)}
          </nav>
        )}
        <p className="eyebrow">Place</p>
        <h1>{place.name}</h1>
        <Added editing={editing} record={record} />
        {description && <p className="lede place-description">{description}</p>}
        {description && !released && <p className="muted small">Only you see this description.</p>}
      </header>
      <div className="detail-columns">
        <aside className="panel detail-side" aria-label="About this place">
          <dl className="fields">
            {place.aliases.length > 0 && <div><dt>Also called</dt><dd>{place.aliases.join(", ")}</dd></div>}
            {type && <div><dt>Type</dt><dd>{placeTypeLabels[type]}</dd></div>}
            {isSizedSettlement(type) && <div><dt>Estimated population</dt><dd>
              {pin?.population == null ? "Not estimated yet" : pin.population.toLocaleString("en-US")}
              <p className="muted small">Analysis can estimate this from the manuscript. Manual changes here or on the map take precedence.</p>
            </dd></div>}
            {parent && <div><dt>Inside</dt><dd><Link href={placeHref(parent, originId, throughId)}>{places.get(parent)!.name}</Link></dd></div>}
            {tree.children(place.id).length > 0 && (
              <div>
                <dt>Places inside</dt>
                <dd>{tree.children(place.id).map((id, index) => (
                  <span key={id}>{index > 0 && ", "}<Link href={placeHref(id, originId, throughId)}>{places.get(id)!.name}</Link></span>
                ))}</dd>
              </div>
            )}
            <div>
              <dt>Appears in</dt>
              <dd>
                {counts(chapters)}
                {inside.length > 0 && <><br />With places inside: {counts(withInside)}</>}
              </dd>
            </div>
          </dl>
          {mapHref && <p><Link className="find-on-map" href={mapHref}><FoldedMap />Find on map</Link></p>}
          {editing.editor ? (
            <>
              <RecordForm editor={editing.editor} target={{ key }} summary="Edit location"
                fields={[
                  ...textFields(editing, record, [["name", "Name", "text", place.name], ["aliases", "Also called", "list", place.aliases]]),
                  ...textFields(editing, record, [["description", "Description", "area", details.note?.description]]),
                  { type: "select", name: "type", label: "Type", value: type ?? "", ...before(editing, record, "type"),
                    options: [{ value: "", label: "Not set" }, ...placeTypeGroups.flatMap(([, list]) => list)
                      .map((value) => ({ value, label: placeTypeLabels[value] }))] },
                  ...(isSizedSettlement(type) ? [{
                    type: "number" as const, name: "population", label: "Estimated population", value: String(pin?.population ?? ""),
                    min: 50, max: 1000000, step: 1, ...before(editing, record, "population"),
                  }] : []),
                  // Not itself or anything inside it, which would make a loop.
                  { type: "select", name: "parentId", label: "Inside", value: parent ?? "", ...before(editing, record, "parentId"),
                    options: [{ value: "", label: "Nowhere" }, ...[...places.values()]
                      .filter((other) => other.id !== place.id && !inside.includes(other.id))
                      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
                      .map((other) => ({ value: other.id, label: other.name }))] },
                  { type: "select", name: "visibleFromChapterId", label: "Show description from chapter",
                    value: details.note?.visibleFromChapterId ?? "", options: chapterOptions(editing, "Only you") },
                ]} />
              <ManageRecord editing={editing} record={key} name={place.name} list="/places" page="/places/"
                mergeOptions={[...places.values()].filter((other) => other.id !== place.id)
                  .sort((a, b) => a.name.localeCompare(b.name)).map((other) => ({ value: `place:${other.id}`, label: other.name }))} />
              {editor && absorbed.length > 0 && (
                <div>
                  <h3>Merged here by the AI</h3>
                  <ul className="setup-state-list">
                    {absorbed.map(({ id, name }) => (
                      <li key={id}>
                        <span>{name}</span>
                        <ActionButton editor={editor} action={{ type: "unmerge", key: `location:${id}` }} label="Not the same place"
                          describe={`${name} is not the same place as ${place.name}`} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : <ReadOnlyHint editing={editing} />}
        </aside>
        <div className="stack">
        {(conditions.length > 0 || editing.editor) && <PlaceConditions editor={editing.editor} placeKey={key} items={conditions} places={conditionTargets} />}
        <section className="panel place-chapters" aria-labelledby="place-chapters">
          <h2 id="place-chapters">Chapters and scenes</h2>
          <PlaceAppearances chapters={withInside} />
        </section>
        </div>
      </div>
    </div>
  );
}

/** A folded parchment map with a dotted route to a red pin, for the "Find on map" button. */
function FoldedMap() {
  return (
    <svg className="find-on-map-icon" viewBox="0 0 26 22" width="26" height="22" aria-hidden="true">
      <path d="M2 6L8.5 3.5L15 6L22 3.5V17L15 19.5L8.5 17L2 19.5Z" fill="#efe6d2" stroke="#3b2f23" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M8.5 3.5V17M15 6V19.5" stroke="#3b2f23" strokeWidth=".8" opacity=".55" />
      <path d="M4.5 16Q7 11 10.5 13.5T15.5 10" fill="none" stroke="#3b2f23" strokeWidth="1" strokeDasharray="1.4 1.6" strokeLinecap="round" />
      <g className="find-on-map-pin">
        <path d="M18 13.5C17 10.5 14.5 9 14.5 6.5A3.5 3.5 0 0 1 21.5 6.5C21.5 9 19 10.5 18 13.5Z" fill="#b3261e" stroke="#3b2f23" strokeWidth="1" strokeLinejoin="round" />
        <circle cx="18" cy="6.5" r="1.3" fill="#efe6d2" />
      </g>
    </svg>
  );
}
