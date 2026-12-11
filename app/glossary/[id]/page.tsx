import Link from "next/link";
import { notFound } from "next/navigation";
import { editing as editingFor } from "../../../lib/editing";
import { glossaryHref, glossaryThrough } from "../../../lib/glossary";
import { requireManuscript } from "../../../lib/manuscript";
import { chapterOptions, textFields } from "../../editing/fields";
import { Added, before, ManageRecord, Mine, ReadOnlyHint, Suggestions } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";

export default async function GlossaryEntry({ params, searchParams }: PageProps<"/glossary/[id]">) {
  const [manuscript, { id }, query] = await Promise.all([requireManuscript(), params, searchParams]);
  const { data } = manuscript;
  const chapter = typeof query.chapter === "string" ? query.chapter : undefined;
  const entry = glossaryThrough(data, chapter).find((term) => term.id === id);
  if (!entry) notFound();
  const origin = data.chapters.find(({ id }) => id === chapter);
  const editing = editingFor(manuscript);
  const record = `glossary:${id}`;
  const mine = (field: string) => <Mine editing={editing} record={record} field={field} />;
  const from = data.chapters.findIndex(({ id }) => id === entry.visibleFromChapterId) + 1;
  return (
    <div className="wide">
      <Link className="back" href={glossaryHref(undefined, chapter)}>← Glossary</Link>
      <header className="page-heading">
        <h1>{entry.term}</h1>
        {mine("term")}<Added editing={editing} record={record} />
        <p className="lede">{entry.definition}{mine("definition")}</p>
      </header>
      <Suggestions editing={editing} record={record} />
      <div className="detail-columns">
        <aside className="panel detail-side" aria-label="About this term">
          <dl className="fields">
            {entry.aliases?.length ? <div><dt>Also written as{mine("aliases")}</dt><dd>{entry.aliases.join(", ")}</dd></div> : null}
            <div><dt>Shown from{mine("visibleFromChapterId")}</dt><dd>{from ? `Chapter ${from}` : "The start"}</dd></div>
          </dl>
          {origin && <p><Link href={`/chapters/${origin.id}`}>Return to {origin.title}</Link></p>}
        </aside>
        <div className="stack">
          {entry.details && <section className="panel"><p className="glossary-notes">{entry.details}{mine("details")}</p></section>}
          <section className="panel" aria-label="Edit this term">
            {editing.editor ? (
              <>
                <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit entry"
                  fields={[
                    ...textFields(editing, record, [["term", "Term", "text", entry.term], ["definition", "Definition", "area", entry.definition],
                      ["aliases", "Also written as", "list", entry.aliases], ["details", "Details", "area", entry.details]]),
                    { type: "select", name: "visibleFromChapterId", label: "Show from chapter", value: entry.visibleFromChapterId ?? "",
                      options: chapterOptions(editing, "From the start"), ...before(editing, record, "visibleFromChapterId") },
                  ]} />
                <ManageRecord editing={editing} record={record} name={entry.term} list="/glossary" page="/glossary/"
                  mergeOptions={(data.glossary ?? []).filter((other) => other.id !== id)
                    .map((other) => ({ value: `glossary:${other.id}`, label: other.term }))} />
              </>
            ) : <ReadOnlyHint editing={editing} />}
          </section>
        </div>
      </div>
    </div>
  );
}
