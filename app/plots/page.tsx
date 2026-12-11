import type { Metadata } from "next";
import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { requireManuscript, sceneLocation } from "../../lib/manuscript";
import { textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";

export const metadata: Metadata = { title: "Plotlines" };
export const dynamic = "force-dynamic";

export default async function PlotsPage() {
  const manuscript = await requireManuscript();
  const { data } = manuscript;
  const editing = editingFor(manuscript);
  const scenes = data.chapters.flatMap(({ id }) => data.scenes.filter((scene) => scene.chapterId === id))
    .map((scene) => ({ value: scene.id, label: `${sceneLocation(data, scene.id)} · ${scene.title}` }));

  return (
    <>
      <Link className="back" href="/">← Manuscript</Link>
      <header className="page-heading"><h1>Plotlines</h1></header>
      <section className="panel">
        {data.plotlines.length === 0 ? <p className="muted">No plotlines yet.</p> : (
          <ul className="entry-list" role="list">
            {data.plotlines.map((plot) => (
              <li key={plot.id}>
                <p className="eyebrow">{plot.category ?? "Uncategorized"}</p>
                <h2><Link href={`/plots/${plot.id}`}>{plot.title}</Link></h2>
                <p>{plot.beats.length} {plot.beats.length === 1 ? "beat" : "beats"}</p>
                <Added editing={editing} record={`plot:${plot.id}`} />
                <Mine editing={editing} record={`plot:${plot.id}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel add-record" aria-label="Add a plotline">
        {!editing.editor ? <ReadOnlyHint editing={editing} />
          : !scenes.length ? <p className="muted">A plotline starts at a scene. Add one after the first AI run.</p> : (
            <RecordForm editor={editing.editor} target={{ add: "plot" }} summary="Add a plotline" submit="Add plotline" then="/plots/"
              fields={[
                ...textFields(editing, "", [["title", "Title", "text", ""]]),
                { type: "select", name: "category", label: "Category", value: "",
                  options: editing.options(editing.names.categories, "Uncategorized") },
                { type: "checks", name: "characterIds", label: "Characters", value: [], options: editing.options(editing.names.characters) },
                { type: "select", name: "sceneId", label: "Starts at scene", value: "",
                  options: [{ value: "", label: "Choose a scene" }, ...scenes] },
                ...textFields(editing, "", [["summary", "What happens there", "area", ""]]),
              ]} />
          )}
      </section>
    </>
  );
}
