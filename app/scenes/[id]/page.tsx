import Link from "next/link";
import { notFound } from "next/navigation";
import { editing as editingFor } from "../../../lib/editing";
import { requireManuscript, sceneLocation } from "../../../lib/manuscript";
import { buildPlaces, placeHref } from "../../../lib/places";
import { placeKey } from "../../../lib/schema/place-names";
import { textFields } from "../../editing/fields";
import { before, Mine, ReadOnlyHint, Suggestions } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";
import { SceneDayTools } from "../../editing/timeline-tools";
import { NotesPanel } from "../../notes-panel";
import { fullName } from "../../../lib/schema/titles";
import { timeOfDayLabels, timesOfDay } from "../../../lib/schema/story";
import { dayLabel, orderPeriods } from "../../../lib/schema/story-time";

export const dynamic = "force-dynamic";

export default async function ScenePage({ params }: PageProps<"/scenes/[id]">) {
  const { id } = await params;
  const manuscript = await requireManuscript();
  const { data, filename, notes } = manuscript;
  const editing = editingFor(manuscript);
  const record = `scene:${id}`;
  const mine = (field: string) => <Mine editing={editing} record={record} field={field} />;
  const { chapters, characters, scenes } = data;
  const scene = scenes.find((entry) => entry.id === id);
  const chapter = chapters.find((entry) => entry.id === scene?.chapterId);
  if (!scene || !chapter) notFound();
  const place = buildPlaces(data).scenes.get(id);
  const pov = characters.find((entry) => entry.id === scene.povId);
  // A label written with a place's earlier name shows as its name now.
  const location = data.map?.locations.find((entry) => entry.id === place?.mapLocationId);
  const renamed = location?.formerNames?.some((name) => placeKey(name) === placeKey(scene.place ?? ""));
  const label = renamed ? place!.name : scene.place;
  const storyDetails = ([
    ["purpose", "Purpose", scene.purpose],
    ["conflict", "Conflict", scene.conflict],
    ["outcome", "Outcome", scene.outcome],
    ["openingHook", "Opening hook", scene.openingHook],
    ["closingHook", "Closing hook", scene.closingHook],
    ["storyDay", "Story day", scene.storyDay === undefined ? undefined : dayLabel(scene.storyDay)],
    ["timeOfDay", "Time of day", scene.timeOfDay && timeOfDayLabels[scene.timeOfDay]],
    ["storyPeriod", "Period before the story", scene.storyPeriod],
    ["approximate", "How exact", scene.approximate === undefined ? undefined : scene.approximate ? "About" : "Exact"],
    ["storyOrder", "Story order", scene.storyOrder === undefined ? undefined : String(scene.storyOrder)],
    ["storyTime", "Story time", scene.storyTime],
    ["storyCertainty", "How sure the time is", scene.storyCertainty],
  ] as const).filter(([, , value]) => value);

  return (
    <>
      <Link className="back" href={`/chapters/${chapter.id}`}>← {chapter.title}</Link>
      <header className="page-heading">
        <p className="eyebrow">{sceneLocation(data, id)}</p>
        <h1>{scene.title}</h1>
        {mine("title")}
        {(place || scene.place || scene.time) && (
          <p className="lede">
            {place ? <Link href={placeHref(place.id, chapter.id)}>{label || place.name}</Link> : label}
            {mine("place")}{mine("locationId")}
            {(place || scene.place) && scene.time && " · "}{scene.time}{mine("time")}
          </p>
        )}
      </header>
      <Suggestions editing={editing} record={record} />
      <div className="columns">
        <div className="stack">
          <section className="panel" aria-labelledby="scene-heading">
            <h2 id="scene-heading">Scene record</h2>
            <dl className="fields fields-two">
              <div><dt>POV{mine("povId")}</dt><dd>{pov ? <Link href={`/characters/${pov.id}`}>{fullName(pov)}</Link> : "Unspecified"}</dd></div>
              <div><dt>Goal{mine("goal")}</dt><dd>{scene.goal}</dd></div>
              <div><dt>What changes{mine("change")}</dt><dd>{scene.change}</dd></div>
              <div><dt>First-read observation{mine("readerNote")}</dt><dd>{scene.readerNote}</dd></div>
            </dl>
            {storyDetails.length > 0 && (
              <dl className="fields fields-two">
                {storyDetails.map(([field, label, value]) => <div key={field}><dt>{label}{mine(field)}</dt><dd>{value}</dd></div>)}
              </dl>
            )}
            {scene.excerpt && <blockquote>{scene.excerpt}{mine("excerpt")}</blockquote>}
            {editing.editor ? (
              <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit scene"
                fields={[
                  ...textFields(editing, record, [["title", "Title", "text", scene.title]]),
                  { type: "select", name: "povId", label: "Point of view", value: scene.povId ?? "",
                    options: editing.options(editing.names.characters, "Unspecified"), ...before(editing, record, "povId") },
                  { type: "checks", name: "characterIds", label: "Characters in this scene", value: scene.characterIds,
                    options: editing.options(editing.names.characters), ...before(editing, record, "characterIds") },
                  ...textFields(editing, record, [["time", "Time", "text", scene.time]]),
                  { type: "text", name: "place", label: "Place", value: scene.place ?? "", suggestions: editing.placeNames(),
                    ...before(editing, record, "place") },
                  { type: "select", name: "locationId", label: "Map location (wins over the place above)", value: scene.locationId ?? "",
                    options: editing.options(editing.names.locations, "None"), ...before(editing, record, "locationId") },
                  ...textFields(editing, record, [["goal", "Goal", "area", scene.goal], ["change", "What changes", "area", scene.change],
                    ["readerNote", "First-read observation", "area", scene.readerNote], ["excerpt", "Excerpt", "area", scene.excerpt],
                    ["purpose", "Purpose", "area", scene.purpose], ["conflict", "Conflict", "area", scene.conflict],
                    ["outcome", "Outcome", "area", scene.outcome], ["openingHook", "Opening hook", "area", scene.openingHook],
                    ["closingHook", "Closing hook", "area", scene.closingHook],
                    ["storyDay", "Story day (a number; Day 1 starts the main story)", "text",
                      scene.storyDay === undefined ? "" : String(scene.storyDay)]]),
                  { type: "select", name: "timeOfDay", label: "Time of day", value: scene.timeOfDay ?? "",
                    options: [{ value: "", label: "Not said" }, ...timesOfDay.map((value) => ({ value, label: timeOfDayLabels[value] }))],
                    ...before(editing, record, "timeOfDay") },
                  { type: "text", name: "storyPeriod", label: "Period before the story (instead of a day)", value: scene.storyPeriod ?? "",
                    suggestions: orderPeriods(scenes, data.periodOrder), ...before(editing, record, "storyPeriod") },
                  { type: "select", name: "approximate", label: "How exact the day or period is",
                    value: scene.approximate === undefined ? "" : scene.approximate ? "yes" : "no",
                    options: [{ value: "", label: "Not said" }, { value: "yes", label: "About" }, { value: "no", label: "Exact" }],
                    ...before(editing, record, "approximate") },
                  ...textFields(editing, record, [
                    ["storyOrder", "Story order within the day (a number; smaller happens earlier)", "text",
                      scene.storyOrder === undefined ? "" : String(scene.storyOrder)],
                    ["storyTime", "Story time note", "text", scene.storyTime]]),
                  { type: "select", name: "storyCertainty", label: "How sure the time is", value: scene.storyCertainty ?? "",
                    options: [{ value: "", label: "Not said" }, { value: "stated", label: "Stated in the text" },
                      { value: "inferred", label: "Inferred" }, { value: "unclear", label: "Unclear" }],
                    ...before(editing, record, "storyCertainty") },
                ]} />
            ) : <ReadOnlyHint editing={editing} />}
            <SceneDayTools editing={editing} data={data} timeline={manuscript.layers?.timeline} sceneId={id} />
          </section>
          <section className="panel" aria-labelledby="cast-heading">
            <h2 id="cast-heading">Characters in this scene{mine("characterIds")}</h2>
            <ul className="scene-shortcuts">
              {characters.filter((character) => scene.characterIds.includes(character.id)).map((character) => (
                <li key={character.id}><Link href={`/characters/${character.id}`}>{fullName(character)}</Link></li>
              ))}
            </ul>
          </section>
        </div>
        <NotesPanel key={filename} filename={filename} store={notes} targetType="scene" targetId={id} />
      </div>
    </>
  );
}
