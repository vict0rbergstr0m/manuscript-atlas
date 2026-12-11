import type { Metadata } from "next";
import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { requireManuscript } from "../../lib/manuscript";
import { placeTree } from "../../lib/place-tree";
import { buildPlaces, placeHref } from "../../lib/places";
import { placeTypeGroups, placeTypeLabels } from "../../lib/schema/place-types";
import { chapterOptions, textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";
import { Listing, type ListingItem } from "../ui/listing";
import { Strip } from "../ui/strip";
import { Tips } from "../ui/tips";

export const metadata: Metadata = { title: "Locations" };

export default async function LocationsPage() {
  const manuscript = await requireManuscript();
  const { data } = manuscript;
  const editing = editingFor(manuscript);
  const analysed = new Set(data.scenes.map(({ chapterId }) => chapterId));
  const entries = [...buildPlaces(data).places.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const tree = placeTree(new Map(entries.map((place) => [place.id, place])), data.map?.locations);
  const nested = new Map(tree.order().map((id, index) => [id, index]));
  const names = new Map(entries.map(({ id, name }) => [id, name]));

  const items: ListingItem[] = entries.map(({ id, name, aliases, mapLocationId, scenes, chapterIds }) => {
    const description = data.placeDetails?.[id]?.description;
    const on = new Map<string, number>();
    for (const { chapterId } of scenes) on.set(chapterId, (on.get(chapterId) ?? 0) + 1);
    const first = data.chapters.findIndex((chapter) => chapterIds.has(chapter.id));
    const type = tree.type(id);
    const inside = tree.children(id).length;
    const meta = [type && placeTypeLabels[type], tree.parent(id) && `in ${tree.ancestors(id).map((up) => names.get(up)).join(" › ")}`,
      inside > 0 && `${inside} ${inside === 1 ? "place" : "places"} inside`].filter(Boolean).join(" · ");
    return {
      key: id,
      words: [name, ...aliases],
      order: { scenes: scenes.length, chapters: chapterIds.size, first: first < 0 ? data.chapters.length : first,
        tree: nested.get(id) ?? 0 },
      node: (
        <>
          <div className="card-head">
            <div>
              <h2><Link href={placeHref(id)} prefetch={false}>{name}</Link></h2>
              {meta && <p className="row-meta">{meta}</p>}
              {aliases.length > 0 && <p className="row-meta">Also {aliases.join(", ")}</p>}
            </div>
            <p className="card-count"><b>{scenes.length}</b> {scenes.length === 1 ? "scene" : "scenes"}</p>
          </div>
          <Strip name={name} chapters={data.chapters} analysed={analysed} on={on} mentioned={chapterIds} />
          {description && <p className="card-text clamp">{description}</p>}
          {mapLocationId && <><Added editing={editing} record={`location:${mapLocationId}`} />
            <Mine editing={editing} record={`location:${mapLocationId}`} /></>}
        </>
      ),
    };
  });

  return (
    <div className="wide">
      <header className="page-heading"><h1>Locations</h1></header>
      <Tips />
      <section className="panel">
        <Listing items={items} search="Search locations" empty="No locations available." noMatch="No matching locations."
          orders={[{ key: "", label: "Name" }, { key: "scenes", label: "Most scenes", descending: true },
            { key: "chapters", label: "Most chapters", descending: true }, { key: "first", label: "First seen" },
            { key: "tree", label: "Nested" }]}
          aside={<ul className="story-key" aria-label="Key">
            <li><i className="cell" data-here="yes" />Scene there</li>
            <li><i className="cell" data-here="mention" />Mentioned</li>
          </ul>}
          className="cards" />
      </section>
      <section className="panel add-record" aria-label="Add a location">
        {editing.editor ? (
          <RecordForm editor={editing.editor} target={{ add: "location" }} summary="Add a location" submit="Add location" then="/places/"
            fields={[
              ...textFields(editing, "", [["name", "Name", "text", ""], ["aliases", "Also called", "list", []],
                ["description", "Description", "area", ""]]),
              { type: "select", name: "visibleFromChapterId", label: "Show description from chapter", value: "",
                options: chapterOptions(editing, "Only you") },
              { type: "select", name: "type", label: "Type", value: "",
                options: [{ value: "", label: "Not set" }, ...placeTypeGroups.flatMap(([, list]) => list)
                  .map((value) => ({ value, label: placeTypeLabels[value] }))] },
              { type: "select", name: "parentId", label: "Inside", value: "",
                options: [{ value: "", label: "Nowhere" }, ...entries.map(({ id, name }) => ({ value: id, label: name }))] },
            ]} />
        ) : <ReadOnlyHint editing={editing} />}
      </section>
    </div>
  );
}
