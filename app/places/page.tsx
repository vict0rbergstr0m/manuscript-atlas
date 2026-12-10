import Link from "next/link";
import { requireManuscript } from "../../lib/manuscript";
import { buildPlaces, placeHref } from "../../lib/places";

export default async function LocationsPage({ searchParams }: PageProps<"/places">) {
  const [{ data }, query] = await Promise.all([requireManuscript(), searchParams]);
  const search = typeof query.q === "string" ? query.q : "";
  const normalize = (value: string) => value.normalize("NFC").trim().toLowerCase();
  const filter = normalize(search);
  const entries = [...buildPlaces(data).places.values()]
    .filter(({ name, aliases }) => [name, ...aliases].some((value) => normalize(value).includes(filter)))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  return (
    <>
      <header className="page-heading"><h1>Locations</h1></header>
      <section className="panel">
        <form className="glossary-search" action="/places">
          <label>Search locations<input type="search" name="q" defaultValue={search} /></label>
          <button type="submit">Search</button>
        </form>
        {entries.length === 0 ? <p className="muted">{filter ? "No matching locations." : "No locations available."}</p> :
          <ul className="entry-list" role="list">
            {entries.map(({ id, name }) => {
              const description = data.placeDetails?.[id]?.description;
              return (
                <li key={id}>
                  <h2><Link href={placeHref(id)}>{name}</Link></h2>
                  {description && <p>{description}</p>}
                </li>
              );
            })}
          </ul>}
      </section>
    </>
  );
}
