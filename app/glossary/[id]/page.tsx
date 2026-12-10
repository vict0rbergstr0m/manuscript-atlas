import Link from "next/link";
import { notFound } from "next/navigation";
import { glossaryHref, glossaryThrough } from "../../../lib/glossary";
import { requireManuscript } from "../../../lib/manuscript";

export default async function GlossaryEntry({ params, searchParams }: PageProps<"/glossary/[id]">) {
  const [{ data }, { id }, query] = await Promise.all([requireManuscript(), params, searchParams]);
  const chapter = typeof query.chapter === "string" ? query.chapter : undefined;
  const entry = glossaryThrough(data, chapter).find((term) => term.id === id);
  if (!entry) notFound();
  const origin = data.chapters.find(({ id }) => id === chapter);
  return (
    <>
      <Link className="back" href={glossaryHref(undefined, chapter)}>← Glossary</Link>
      <header className="page-heading">
        <h1>{entry.term}</h1>
        <p className="lede">{entry.definition}</p>
      </header>
      {((entry.aliases?.length ?? 0) > 0 || entry.details) && <section className="panel">
        {entry.aliases?.length ? <p className="muted">Also written as {entry.aliases.join(", ")}</p> : null}
        {entry.details && <p className="glossary-notes">{entry.details}</p>}
      </section>}
      {origin && <p><Link href={`/chapters/${origin.id}`}>Return to {origin.title}</Link></p>}
    </>
  );
}
