import type { Metadata } from "next";
import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { glossaryHref, glossaryThrough } from "../../lib/glossary";
import { requireManuscript } from "../../lib/manuscript";
import { chapterOptions, textFields } from "../editing/fields";
import { Added, Mine, ReadOnlyHint } from "../editing/parts";
import { RecordForm } from "../editing/record-form";
import { Listing, type ListingItem } from "../ui/listing";

export const metadata: Metadata = { title: "Glossary" };

export default async function GlossaryPage({ searchParams }: PageProps<"/glossary">) {
  const [manuscript, query] = await Promise.all([requireManuscript(), searchParams]);
  const { data } = manuscript;
  const editing = editingFor(manuscript);
  const chapter = typeof query.chapter === "string" ? query.chapter : undefined;
  const reveal = new Map(data.chapters.map(({ id }, index) => [id, index + 1]));

  const items: ListingItem[] = glossaryThrough(data, chapter)
    .sort((a, b) => a.term.localeCompare(b.term))
    .map(({ id, term, aliases, definition, visibleFromChapterId }) => {
      const from = visibleFromChapterId ? reveal.get(visibleFromChapterId) : undefined;
      return {
        key: id,
        words: [term, ...aliases ?? []],
        order: { from: from ?? 0 },
        node: (
          <>
            <h2><Link href={glossaryHref(id, chapter)} prefetch={false}>{term}</Link></h2>
            {(aliases?.length || from) && (
              <p className="row-meta">{[aliases?.length ? `Also ${aliases.join(", ")}` : "", from ? `From chapter ${from}` : ""].filter(Boolean).join(" · ")}</p>
            )}
            <p>{definition}</p>
            <Added editing={editing} record={`glossary:${id}`} />
            <Mine editing={editing} record={`glossary:${id}`} />
          </>
        ),
      };
    });

  return (
    <div className="wide">
      <header className="page-heading"><h1>Glossary</h1></header>
      <section className="panel">
        <Listing items={items} search="Search terms" empty="No glossary entries available." noMatch="No matching terms."
          orders={[{ key: "", label: "A to Z" }, { key: "from", label: "First shown" }]} className="dictionary" />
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
    </div>
  );
}
