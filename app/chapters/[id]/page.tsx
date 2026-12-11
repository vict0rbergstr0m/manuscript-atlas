import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { readManuscriptChapter } from "../../../lib/chapter-source";
import { characterNames } from "../../../lib/character-names";
import { fullName } from "../../../lib/schema/titles";
import { chapterAppearances, chapterGlossary } from "../../../lib/chapter-appearances";
import { editing as editingFor } from "../../../lib/editing";
import { glossaryHref, glossaryThrough } from "../../../lib/glossary";
import { bundledDemo, requireManuscript, scenesInChapter, type Manuscript } from "../../../lib/manuscript";
import { buildPlaces, placeHref } from "../../../lib/places";
import { ChapterProse } from "../../chapter-prose";
import { ChapterAppearancesPanel } from "../../chapter-appearances";
import { textFields } from "../../editing/fields";
import { before, Mine, ReadOnlyHint, Suggestions } from "../../editing/parts";
import { RecordForm } from "../../editing/record-form";
import { NotesPanel } from "../../notes-panel";
import { readingMetrics } from "../../reading-metrics";
import { plainCookie } from "../../../lib/reading-place";
import { KeepPlace, ReadingView } from "../../reading";

export const dynamic = "force-dynamic";

function ChapterNavigation({ previous, next, label }: {
  previous?: Manuscript["chapters"][number];
  next?: Manuscript["chapters"][number];
  label: string;
}) {
  if (!previous && !next) return null;
  return (
    <nav className="chapter-navigation" aria-label={label}>
      {previous && (
        <Link href={`/chapters/${previous.id}`} rel="prev">
          <span className="eyebrow">← Previous chapter</span>
          <strong>{previous.title}</strong>
        </Link>
      )}
      {next && (
        <Link href={`/chapters/${next.id}`} rel="next">
          <span className="eyebrow">Next chapter →</span>
          <strong>{next.title}</strong>
        </Link>
      )}
    </nav>
  );
}

export default async function ChapterPage({ params }: PageProps<"/chapters/[id]">) {
  const { id } = await params;
  const manuscript = await requireManuscript();
  const { data, filename, notes, sourcePath } = manuscript;
  const { chapters, characters, scenes } = data;
  const index = chapters.findIndex((entry) => entry.id === id);
  const chapter = chapters[index];
  if (!chapter) notFound();

  const sources = await readManuscriptChapter(filename, sourcePath, chapter);
  const catalog = buildPlaces(data);
  const { places, scenes: scenePlaces } = catalog;
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const editing = editingFor(manuscript);
  const record = `chapter:${id}`;
  const mine = (field: string) => <Mine editing={editing} record={record} field={field} />;
  const plain = (await cookies()).get(plainCookie)?.value === "1";
  const scores = readingMetrics.map((metric) => ({ ...metric, value: chapter.readingExperience?.[metric.key] }));

  return (
    <ReadingView key={id} initiallyPlain={plain}>
      <KeepPlace project={filename} chapterId={id} />
      <Link className="back" href="/">← Manuscript</Link>
      <header className="page-heading">
        <p className="eyebrow">Chapter {index + 1}</p>
        <h1>{chapter.title}</h1>
        <div className="analysis">
          <p className="lede">{chapter.summary}{mine("summary")}</p>
          {scores.some(({ value }) => value) && (
            <dl className="book-facts">
              {scores.map(({ key, label, value }) => value && (
                <div key={key}><dt>{label}</dt><dd>{value.score}/5 <span className="muted">{value.reason}</span>{mine(`readingExperience.${key}`)}</dd></div>
              ))}
            </dl>
          )}
          {editing.editor ? (
            <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit chapter notes from the analysis"
              fields={[
                ...textFields(editing, record, [["summary", "Summary", "area", chapter.summary]]),
                ...scores.map(({ key, label, value }) => ({
                  type: "score" as const, name: `readingExperience.${key}`, label,
                  value: { score: value ? String(value.score) : "", reason: value?.reason ?? "" },
                  ...before(editing, record, `readingExperience.${key}`),
                })),
                { type: "select", name: "primaryLocationId", label: "Main setting", value: chapter.primaryLocationId ?? "",
                  options: editing.options(editing.names.locations, "None"), ...before(editing, record, "primaryLocationId") },
                ...textFields(editing, record, [["mentionedPlaces", "Places mentioned", "list", chapter.mentionedPlaces]]),
              ]} />
          ) : <ReadOnlyHint editing={editing} />}
        </div>
      </header>
      <div className="analysis">
        <Suggestions editing={editing} record={record} />
        <p className="small"><Link href="/prose/comments">All comments in the book</Link></p>
      </div>
      <ChapterNavigation previous={previous} next={next} label="Chapter navigation before text" />
      {sources.some(({ markdown }) => markdown !== undefined) ? (
        <>
          {filename === bundledDemo.value && <p className="muted">Demo chapter excerpt</p>}
          <ChapterProse sources={sources} mentions={[
            ...[...characterNames(data)].map(([character, names]) => ({ names, href: `/characters/${character}` })),
            ...[...places.values()].map((place) => ({
              names: place.names, href: placeHref(place.id, id),
            })),
            ...glossaryThrough(data, id).map((entry) => ({
              names: [entry.term, ...entry.aliases ?? []], href: glossaryHref(entry.id, id), definition: entry.definition,
            })),
          ]} />
        </>
      ) : <div className="panel chapter-source-status muted">
        {sources.map(({ label, message }, index) => <p key={index}>{label && `${label} · `}{message}</p>)}
      </div>}
      <ChapterNavigation previous={previous} next={next} label="Chapter navigation after text" />
      <div className="analysis">
        <ChapterAppearancesPanel chapterId={id} appearances={chapterAppearances(data, chapter, catalog)}
          glossary={chapterGlossary(data, id, sources)} />
        <div className="columns chapter-details">
          <section className="panel" aria-labelledby="scenes-heading">
            <h2 id="scenes-heading">Scenes</h2>
            <ol className="entry-list">
              {scenesInChapter(scenes, id).map((scene, sceneIndex) => {
                const pov = characters.find((entry) => entry.id === scene.povId);
                const place = scenePlaces.get(scene.id);
                return (
                  <li key={scene.id}>
                    <p className="eyebrow">Scene {sceneIndex + 1}</p>
                    <h3><Link href={`/scenes/${scene.id}`}>{scene.title}</Link></h3>
                    <p>{scene.change}</p>
                    {(pov || place) && (
                      <p className="small">
                        {pov && <>POV <Link href={`/characters/${pov.id}`}>{fullName(pov)}</Link></>}
                        {pov && place && " · "}
                        {place && <Link href={placeHref(place.id, id)}>{place.name}</Link>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
          <NotesPanel key={filename} filename={filename} store={notes} targetType="chapter" targetId={id} />
        </div>
      </div>
    </ReadingView>
  );
}
