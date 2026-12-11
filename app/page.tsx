import Link from "next/link";
import { redirect } from "next/navigation";
import { withWordCounts } from "../lib/chapter-inventory";
import { editing as editingFor } from "../lib/editing";
import { bundledDemo, requireManuscript } from "../lib/manuscript";
import { manuscriptNotes, unresolvedNoteCounts } from "../lib/notes";
import { updateStatus } from "../lib/runs";
import { buildPlaces } from "../lib/places";
import { textFields } from "./editing/fields";
import { Mine } from "./editing/parts";
import { RecordForm } from "./editing/record-form";
import { buildMap, buildMapEditor } from "./map-data";
import { OverviewViews } from "./overview-views";
import { ProjectStatus } from "./project-status";
import { buildTimeline } from "./timeline-data";
import { fullName } from "../lib/schema/titles";

export const dynamic = "force-dynamic";

/** What the AI has not seen yet, in one line. */
async function staleNotice(masterPath: string) {
  const status = await updateStatus(masterPath).catch(() => undefined);
  if (!status) return;
  if (!status.analysed) return "This book has not been analyzed yet.";
  const changed = status.changed.length;
  return [
    changed ? `${changed} chapter${changed === 1 ? " has" : "s have"} changed or been added since the analysis.` : "",
    status.categoriesChanged ? "Your categories changed since the analysis." : "",
  ].filter(Boolean).join(" ") || undefined;
}

const facts = [["genre", "Genre"], ["tense", "Tense"], ["pov", "Point of view"]] as const;

export default async function Home({ searchParams }: PageProps<"/">) {
  const query = await searchParams;
  if (query.view === "network") {
    const chapter = typeof query.chapter === "string" ? `?chapter=${encodeURIComponent(query.chapter)}` : "";
    redirect(`/${chapter}#character-network`);
  }

  const manuscript = await requireManuscript();
  const { filename, notes, revision, sourcePath, layers } = manuscript;
  const data = layers && sourcePath ? await withWordCounts(manuscript.data, sourcePath) : manuscript.data;
  const { title, sample, characters } = data;
  const snapshot = await manuscriptNotes(notes);
  const catalog = buildPlaces(data);
  const model = buildTimeline(data, unresolvedNoteCounts(snapshot.notes), catalog);
  const map = buildMap(data, filename, catalog);
  const showMap = query.view === "map" || query.tab === "map";
  const initialChapter = data.chapters.find(({ id }) => id === query.chapter)?.id;
  const highlightedPlace = typeof query.place === "string" ? query.place : undefined;
  const file = revision ? { manuscript: filename, revision } : undefined;
  const stale = layers && sourcePath ? await staleNotice(sourcePath) : undefined;
  const yours = layers?.provenance.records["book:book"]?.fields ?? {};
  const mapEditor = file ? buildMapEditor(data, catalog, file) : undefined;
  const editing = editingFor(manuscript);
  const decisions = layers ? layers.provenance.orphans.length + Object.values(layers.provenance.records)
    .reduce((count, { fields }) => count + Object.values(fields).filter(({ conflict }) => conflict).length, 0) : 0;

  return (
    <div className="wide">
      <header className="page-heading overview-heading">
        {sample && <p className="eyebrow">{filename === bundledDemo.value ? "Bundled demo" : "Sample manuscript"}</p>}
        <h1>{title}</h1>
        {data.book && (
          <dl className="book-facts">
            {facts.map(([field, label]) => data.book![field] && (
              <div key={field}>
                <dt>{label}</dt>
                <dd>{data.book![field]} <span className="muted">{field in yours ? "(edited by you)" : "(read by the AI)"}</span></dd>
              </div>
            ))}
          </dl>
        )}
        {layers && (
          <p className="small timeline-links">
            <Link href="/setup?settings=1">Project settings and chapter changes</Link>
            <Link href="/edits">Your changes</Link>
          </p>
        )}
        {editing.editor && (
          <details className="manage-record">
            <summary>Edit book facts{data.acts.length > 0 && " and act titles"}</summary>
            <RecordForm editor={editing.editor} target={{ key: "book:book" }} summary="Genre, tense, and point of view"
              fields={textFields(editing, "book:book", facts.map(([field, label]) => [field, label, "text", data.book?.[field]]))} />
            {data.acts.map((act) => (
              <div key={act.id}>
                <RecordForm editor={editing.editor!} target={{ key: `act:${act.id}` }} summary={`Act · ${act.title}`}
                  fields={textFields(editing, `act:${act.id}`, [["title", "Title", "text", act.title]])} />
                <Mine editing={editing} record={`act:${act.id}`} />
              </div>
            ))}
          </details>
        )}
      </header>
      <ProjectStatus upgradable={Boolean(sourcePath && !layers && data.chapters.length)} warnings={layers?.warnings ?? []} stale={stale}
        decisions={decisions} />
      <OverviewViews key={JSON.stringify([filename, showMap, initialChapter, highlightedPlace])}
        timeline={model} map={map} mapEditor={mapEditor} plotEditor={file} noteError={snapshot.error}
        showMap={showMap} initialChapter={initialChapter} highlightedPlace={highlightedPlace}>
        {characters.length > 0 && (
          <section className="panel timeline-cast" aria-labelledby="characters-heading">
            <h2 id="characters-heading">Characters</h2>
            <ul className="timeline-cast-list" role="list">
              {characters.map((character) => (
                <li key={character.id}>
                  <h3><Link href={`/characters/${character.id}`}>{fullName(character)}</Link></h3>
                  <p>{character.role}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </OverviewViews>
    </div>
  );
}
