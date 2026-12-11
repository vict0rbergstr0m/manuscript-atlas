import type { Metadata } from "next";
import Link from "next/link";
import { characterLooks } from "../../lib/character-colors";
import { editing as editingFor } from "../../lib/editing";
import { requireManuscript, sceneLocation } from "../../lib/manuscript";
import { plotRows } from "../../lib/plot-rows";
import { fullName } from "../../lib/schema/titles";
import { textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";
import { ChapterAxis } from "../ui/axis";
import { Listing, type ListingItem } from "../ui/listing";
import { Tips } from "../ui/tips";
import { PlotKey, PlotTrack } from "./track";

export const metadata: Metadata = { title: "Plotlines" };
export const dynamic = "force-dynamic";

export default async function PlotsPage() {
  const manuscript = await requireManuscript();
  const { data, filename } = manuscript;
  const editing = editingFor(manuscript);
  const looks = characterLooks(data, filename);
  const scenes = data.chapters.flatMap(({ id }) => data.scenes.filter((scene) => scene.chapterId === id))
    .map((scene) => ({ value: scene.id, label: `${sceneLocation(data, scene.id)} · ${scene.title}` }));
  const categories = [...new Set(data.plotlines.map(({ category }) => category ?? "Uncategorized"))].sort((a, b) => a.localeCompare(b));

  const items: ListingItem[] = plotRows(data).map((row) => {
    const { plot } = row;
    const category = plot.category ?? "Uncategorized";
    const characters = data.characters.filter(({ id }) => plot.characterIds?.includes(id));
    return {
      key: plot.id,
      words: [plot.title, category, ...characters.map(fullName)],
      facets: { category },
      order: { title: plot.title, category, start: row.from, beats: plot.beats.length },
      node: (
        <>
          <span className="row-label">
            <Link href={`/plots/${plot.id}`} prefetch={false}>{plot.title}</Link>
            <span className="row-meta">
              {" "}{plot.beats.length} {plot.beats.length === 1 ? "beat" : "beats"} · {row.state}
            </span>
            <Added editing={editing} record={`plot:${plot.id}`} />
            <Mine editing={editing} record={`plot:${plot.id}`} />
          </span>
          <span className="row-meta plot-category">{category}</span>
          <PlotTrack row={row} chapters={data.chapters} />
          <span className="row-meta name-list">
            {characters.map((character) => (
              <Link key={character.id} href={`/characters/${character.id}`} prefetch={false}>
                <i className="dot" style={{ background: looks[character.id].color }} />{fullName(character)}
              </Link>
            ))}
          </span>
        </>
      ),
    };
  });

  return (
    <div className="wide">
      <Link className="back" href="/">← Manuscript</Link>
      <header className="page-heading"><h1>Plotlines</h1></header>
      <Tips />
      <section className="panel">
        <Listing items={items} search="Search plotlines" empty="No plotlines yet." noMatch="No matching plotlines."
          facets={[{ name: "category", label: "Category", all: "All categories", options: categories.map((name) => ({ value: name, label: name })) }]}
          orders={[{ key: "", label: "Book order" }, { key: "start", label: "Start" }, { key: "title", label: "Title" },
            { key: "category", label: "Category" }, { key: "beats", label: "Most beats", descending: true }]}
          aside={<PlotKey />} className="rows plot-table" itemClassName="row-line"
          head={<div className="row-head"><span>Plotline</span><span>Category</span><ChapterAxis chapters={data.chapters} /><span>Characters</span></div>} />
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
    </div>
  );
}
