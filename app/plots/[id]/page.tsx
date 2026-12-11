import Link from "next/link";
import { notFound } from "next/navigation";
import { editing as editingFor } from "../../../lib/editing";
import { requireManuscript, sceneLocation } from "../../../lib/manuscript";
import { connectionId } from "../../../lib/schema/merge";
import { connectionPlots } from "../../../lib/schema/plotlines";
import { textFields } from "../../editing/fields";
import { Added, before, ManageRecord, Mine, ReadOnlyHint, Suggestions } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";

export const dynamic = "force-dynamic";
const kinds = { start: "Start", development: "Development", turn: "Turn", resolution: "Resolution" };

export default async function PlotPage({ params }: PageProps<"/plots/[id]">) {
  const { id } = await params;
  const manuscript = await requireManuscript();
  const { data, layers } = manuscript;
  const plot = data.plotlines.find((entry) => entry.id === id);
  if (!plot) notFound();
  const editing = editingFor(manuscript);
  const record = `plot:${id}`;
  const mine = (field: string) => <Mine editing={editing} record={record} field={field} />;
  const order = data.chapters.flatMap((chapter) => data.scenes.filter((scene) => scene.chapterId === chapter.id));
  const rank = new Map(order.map((scene, index) => [scene.id, index]));
  const beats = [...plot.beats].sort((a, b) => rank.get(a.sceneId)! - rank.get(b.sceneId)!);
  const sceneName = (sceneId: string) => `${sceneLocation(data, sceneId)} · ${editing.names.scenes[sceneId]}`;
  const used = new Set(plot.beats.map(({ sceneId }) => sceneId));
  const category = layers?.categories.find(({ name }) => name === plot.category)?.id ?? "";
  const connections = data.plotConnections.filter((connection) => connectionPlots(connection).includes(id));
  const characters = data.characters.filter((character) => plot.characterIds?.includes(character.id));

  return (
    <>
      <Link className="back" href="/plots">← Plotlines</Link>
      <header className="page-heading">
        <p className="eyebrow">{plot.category ?? "Uncategorized"}{mine("category")}</p>
        <h1>{plot.title}</h1>
        {mine("title")}<Added editing={editing} record={record} />
        {characters.length > 0 && (
          <p className="muted">
            {characters.map((character, index) => (
              <span key={character.id}>{index > 0 && ", "}<Link href={`/characters/${character.id}`}>{character.name}</Link></span>
            ))}
            {mine("characterIds")}
          </p>
        )}
      </header>
      <Suggestions editing={editing} record={record} />
      <section className="panel" aria-labelledby="beats-heading">
        <h2 id="beats-heading">Beats</h2>
        <ol className="entry-list">
          {beats.map((beat) => (
            <li key={beat.sceneId}>
              <p className="eyebrow">{kinds[beat.kind]}</p>
              <Link href={`/scenes/${beat.sceneId}`}>{sceneName(beat.sceneId)}</Link>{mine(`beats.${beat.sceneId}`)}
              <p>{beat.summary}</p>
            </li>
          ))}
        </ol>
        {editing.editor ? (
          <>
            <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit plotline"
              fields={[
                ...textFields(editing, record, [["title", "Title", "text", plot.title]]),
                { type: "select", name: "category", label: "Category", value: category,
                  options: editing.options(editing.names.categories, "Uncategorized"), ...before(editing, record, "category") },
                { type: "checks", name: "characterIds", label: "Characters", value: plot.characterIds ?? [],
                  options: editing.options(editing.names.characters), ...before(editing, record, "characterIds") },
                ...beats.map((beat) => ({
                  type: "beat" as const, name: `beats.${beat.sceneId}`, label: sceneName(beat.sceneId),
                  value: { kind: beat.kind, summary: beat.summary }, ...before(editing, record, `beats.${beat.sceneId}`),
                })),
              ]}
              newItem={{ prefix: "beats", label: "Add a beat",
                scenes: order.filter((scene) => !used.has(scene.id)).map((scene) => ({ value: scene.id, label: sceneName(scene.id) })) }} />
            <ManageRecord editing={editing} record={record} name={plot.title} list="/plots" />
          </>
        ) : <ReadOnlyHint editing={editing} />}
      </section>
      {connections.length > 0 && (
        <section className="panel add-record" aria-labelledby="connections-heading">
          <h2 id="connections-heading">Connections</h2>
          <ul className="entry-list">
            {connections.map((connection) => {
              const key = `connection:${connectionId(connection)}`;
              return (
                <li key={key}>
                  <p className="eyebrow">{connection.kind === "merge" ? "Merge" : "Crossover"}</p>
                  <Link href={`/scenes/${connection.sceneId}`}>{sceneName(connection.sceneId)}</Link>
                  <Mine editing={editing} record={key} />
                  <p>{connection.summary}</p>
                  <Suggestions editing={editing} record={key} />
                  {editing.editor && (
                    <RecordForm editor={editing.editor} target={{ key }} summary="Edit summary"
                      fields={textFields(editing, key, [["summary", "Summary", "area", connection.summary]])} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
