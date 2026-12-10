import Link from "next/link";
import { glossaryHref, glossaryThrough } from "../../lib/glossary";
import { requireManuscript } from "../../lib/manuscript";

export default async function GlossaryPage({ searchParams }: PageProps<"/glossary">) {
  const [{ data }, query] = await Promise.all([requireManuscript(), searchParams]);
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
            </li>)}
          </ul>}
      </section>
    </>
  );
}
