import type { Metadata } from "next";
import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { characterLooks } from "../../lib/character-colors";
import { requireManuscript } from "../../lib/manuscript";
import { fullName } from "../../lib/schema/titles";
import { textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";
import { Avatar } from "../ui/avatar";
import { Listing, type ListingItem } from "../ui/listing";
import { Strip } from "../ui/strip";
import { Tips } from "../ui/tips";

export const metadata: Metadata = { title: "Characters" };

export default async function CharactersPage() {
  const manuscript = await requireManuscript();
  const { data, filename } = manuscript;
  const editing = editingFor(manuscript);
  const all = data.characters;
  const looks = characterLooks(data, filename);
  const titles = [...new Set(all.flatMap(({ title }) => title ?? []))].sort((a, b) => a.localeCompare(b));
  const position = new Map(data.chapters.map(({ id }, index) => [id, index]));
  const analysed = new Set(data.scenes.map(({ chapterId }) => chapterId));

  const items: ListingItem[] = all.map((character) => {
    const scenes = data.scenes.filter((scene) => scene.povId === character.id || scene.characterIds.includes(character.id));
    const on = new Map<string, number>();
    for (const { chapterId } of scenes) on.set(chapterId, (on.get(chapterId) ?? 0) + 1);
    const name = fullName(character);
    return {
      key: character.id,
      words: [name, ...character.aliases ?? [], character.role],
      facets: { title: character.title ?? "none" },
      order: {
        name: character.name,
        scenes: scenes.length,
        first: Math.min(data.chapters.length, ...[...on.keys()].map((id) => position.get(id)!)),
      },
      node: (
        <>
          <div className="card-head">
            <Avatar look={looks[character.id]} name={character.name} />
            <div>
              <h2><Link href={`/characters/${character.id}`} prefetch={false}>{name}</Link></h2>
              <p className="row-meta">{character.role}</p>
            </div>
            <p className="card-count"><b>{scenes.length}</b> {scenes.length === 1 ? "scene" : "scenes"}</p>
          </div>
          <Strip name={name} chapters={data.chapters} analysed={analysed} on={on} />
          {character.startingSituation && <p className="card-text clamp">{character.startingSituation}</p>}
          <Added editing={editing} record={`character:${character.id}`} />
          <Mine editing={editing} record={`character:${character.id}`} />
        </>
      ),
    };
  });

  return (
    <div className="wide">
      <header className="page-heading"><h1>Characters</h1></header>
      <Tips />
      <section className="panel">
        <Listing items={items} search="Search characters" empty="No characters yet." noMatch="No matching characters."
          facets={titles.length ? [{ name: "title", label: "Title", all: "Everyone", options: [
            ...titles.map((title) => ({ value: title, label: `${title} (${all.filter((entry) => entry.title === title).length})` })),
            { value: "none", label: "No title" },
          ] }] : []}
          orders={[{ key: "", label: "Book order" }, { key: "name", label: "Name" }, { key: "scenes", label: "Most scenes", descending: true },
            { key: "first", label: "First seen" }]}
          className="cards" />
      </section>
      <section className="panel add-record" aria-label="Add a character">
        {editing.editor ? (
          <RecordForm editor={editing.editor} target={{ add: "character" }} summary="Add a character" submit="Add character"
            then="/characters/" fields={textFields(editing, "", [
              ["title", "Title (optional)", "text", ""], ["name", "Name", "text", ""], ["aliases", "Also called", "list", []], ["role", "Role", "text", ""],
              ["startingSituation", "Starting situation", "area", ""], ["goal", "Goal", "area", ""],
              ["pressure", "Pressure", "area", ""], ["latestState", "Latest state", "area", ""],
            ])} />
        ) : <ReadOnlyHint editing={editing} />}
      </section>
    </div>
  );
}
