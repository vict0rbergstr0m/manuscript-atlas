import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { glossaryHref, glossaryThrough } from "../../lib/glossary";
import { requireManuscript } from "../../lib/manuscript";
import { chapterOptions, textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";

export default async function GlossaryPage({ searchParams }: PageProps<"/glossary">) {
  const [manuscript, query] = await Promise.all([requireManuscript(), searchParams]);
  const { data } = manuscript;
  const editing = editingFor(manuscript);
  const chapter = typeof query.chapter === "string" ? query.chapter : undefined;
  const search = typeof query.q === "string" ? query.q : "";
  const normalize = (value: string) => value.normalize("NFC").toLowerCase();
  const entries = glossaryThrough(data, chapter)
    .filter(({ term, aliases }) => [term, ...aliases ?? []].some((name) => normalize(name).includes(normalize(search.trim()))))
    .sort((a, b) => a.term.localeCompare(b.term));
  return (
    <>
      <header className="page-heading"><h1>Glossary</h1></header>
      <section className="panel">
        <form className="glossary-search" action="/glossary">
          {chapter && <input type="hidden" name="chapter" value={chapter} />}
          <label>Search terms<input type="search" name="q" defaultValue={search} /></label>
          <button type="submit">Search</button>
        </form>
        {entries.length === 0 ? <p className="muted">{search.trim() ? "No matching terms." : "No glossary entries available."}</p> :
          <ul className="entry-list" role="list">
            {entries.map(({ id, term, definition }) => <li key={id}>
              <h2><Link href={glossaryHref(id, chapter)}>{term}</Link></h2>
              <p>{definition}</p>
              <Added editing={editing} record={`glossary:${id}`} />
              <Mine editing={editing} record={`glossary:${id}`} />
            </li>)}
          </ul>}
      </section>
      <section className="panel add-record" aria-label="Add a term">
        {editing.editor ? (
          <RecordForm editor={editing.editor} target={{ add: "glossary" }} summary="Add a term" submit="Add term" then="/glossary/"
            fields={[
              ...textFields(editing, "", [["term", "Term", "text", ""], ["definition", "Definition", "area", ""],
                ["aliases", "Also written as", "list", []], ["details", "Details", "area", ""]]),
              { type: "select", name: "visibleFromChapterId", label: "Show from chapter", value: "",
                options: chapterOptions(editing, "From the start") },
            ]} />
        ) : <ReadOnlyHint editing={editing} />}
      </section>
    </>
  );
}
