import type { Metadata } from "next";
import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { requireManuscript } from "../../lib/manuscript";
import { absences, chronology, knowledge, objectTracking, readingOrder, threads } from "../../lib/story";
import { ReadOnlyHint } from "../editing/parts";
import { Chronology } from "./chronology";
import { Contradictions } from "./contradictions";
import { Empty, SceneLink, ThroughSelect } from "./parts";
import { PlotLogic } from "./plot-logic";
import { AddFact, AddObject, AddThread, FactTools, Marks, ObjectTools, ThreadTools, type StoryEditing } from "./records";

export const metadata: Metadata = { title: "Story" };
export const dynamic = "force-dynamic";

const sections = [["timeline", "Timeline"], ["threads", "Setups and payoffs"], ["knowledge", "Who knows what"],
  ["objects", "Objects"], ["absences", "Absences"], ["contradictions", "Contradictions"], ["plot-logic", "Plot logic"]];

export default async function StoryPage({ searchParams }: PageProps<"/story">) {
  const [manuscript, query] = await Promise.all([requireManuscript(), searchParams]);
  const { data } = manuscript;
  const base = editingFor(manuscript);
  const editing: StoryEditing = {
    ...base,
    scenes: readingOrder(data).map(({ scene, label }) => ({ value: scene.id, label: `${label} · ${scene.title}` })),
  };
  const through = typeof query.through === "string" && data.chapters.some(({ id }) => id === query.through) ? query.through : undefined;
  const character = typeof query.character === "string" && data.characters.some(({ id }) => id === query.character) ? query.character : undefined;
  const names = base.names.characters;
  const who = (id: string) => <Link href={`/characters/${id}`}>{names[id] ?? id}</Link>;

  const time = chronology(data);
  const { open, abandoned, paid } = threads(data);
  const known = knowledge(data, { through, character });
  const tracked = objectTracking(data, through);
  const away = absences(data);
  const records = {
    thread: new Map((data.threads ?? []).map((entry) => [entry.id, entry])),
    fact: new Map((data.facts ?? []).map((entry) => [entry.id, entry])),
    object: new Map((data.objects ?? []).map((entry) => [entry.id, entry])),
  };
  const mine = character ? known.facts.filter((fact) => fact.own) : known.facts;
  const unaware = character ? known.facts.filter((fact) => !fact.own) : [];

  const fact = (entry: (typeof known.facts)[number]) => (
    <li key={entry.id} id={`fact-${entry.id}`} className="story-record">
      <h3>{entry.fact}</h3>
      <Marks editing={editing} record={`fact:${entry.id}`} />
      <p>Reader: {entry.reader ? <>learns it in <SceneLink at={entry.reader} /></>
        : records.fact.get(entry.id)?.readerSceneId ? "does not know yet" : "is never told"}</p>
      {entry.knows.filter((known) => !character || known.characterId === character).map((known) => (
        <p key={known.characterId}>
          {who(known.characterId)}: {known.at ? <SceneLink at={known.at} /> : "knew from the start"}{known.how && ` · ${known.how}`}
        </p>
      ))}
      <FactTools editing={editing} fact={records.fact.get(entry.id)!} />
    </li>
  );

  const threadGroup = (title: string, list: typeof open) => list.length > 0 && (
    <>
      <h3 className="story-group">{title} ({list.length})</h3>
      <ul className="entry-list">
        {list.map((thread) => (
          <li key={thread.id} id={`thread-${thread.id}`} className="story-record">
            <h4>{thread.title}</h4>
            <Marks editing={editing} record={`thread:${thread.id}`} />
            {thread.setup && <p>{thread.setup}</p>}
            <p className="small">Set up in <SceneLink at={thread.opened} /></p>
            {thread.closed && (
              <p className="small">Paid off in <SceneLink at={thread.closed} />
                {thread.chaptersBetween ? ` · ${thread.chaptersBetween} chapter(s) later` : ""}</p>
            )}
            {thread.payoff && <p>{thread.payoff}</p>}
            <ThreadTools editing={editing} thread={records.thread.get(thread.id)!} />
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <>
      <header className="page-heading">
        <h1>Story</h1>
        <p className="lede">When things happen, what is set up and paid off, who knows what, and where things and people go. The AI’s reading until you change it.</p>
      </header>
      <ul className="story-sections" aria-label="On this page">
        {sections.map(([id, label]) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}
      </ul>
      <ReadOnlyHint editing={editing} />
      <div className="stack">
        <section className="panel" id="timeline" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading">Story time and reading order</h2>
          {time.told.length ? <Chronology {...time} /> : <Empty what="No scene is placed in story time yet." />}
        </section>

        <section className="panel" id="threads" aria-labelledby="threads-heading">
          <h2 id="threads-heading">Setups and payoffs</h2>
          {!(open.length + abandoned.length + paid.length) && <Empty what="No setups are listed yet." />}
          {threadGroup("Still open", open)}
          {threadGroup("Abandoned", abandoned)}
          {threadGroup("Paid off", paid)}
          <AddThread editing={editing} />
        </section>

        <section className="panel" id="knowledge" aria-labelledby="knowledge-heading">
          <h2 id="knowledge-heading">Who knows what</h2>
          {(data.facts?.length ?? 0) > 0 ? (
            <>
              <form className="story-filter" action="/story#knowledge">
                <label>Character
                  <select name="character" defaultValue={character ?? ""} key={character ?? ""}>
                    <option value="">Everyone</option>
                    {data.characters.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <ThroughSelect chapters={data.chapters} value={through} />
                <button type="submit">Show</button>
              </form>
              {character && <h3 className="story-group">{names[character]} knows ({mine.length})</h3>}
              <ul className="entry-list">{mine.map(fact)}</ul>
              {unaware.length > 0 && (
                <>
                  <h3 className="story-group">{names[character!]} does not know ({unaware.length})</h3>
                  <ul className="entry-list">{unaware.map(fact)}</ul>
                </>
              )}
              {known.later > 0 && <p className="muted small">{known.later} fact(s) nobody has learned by this chapter are hidden.</p>}
            </>
          ) : <Empty what="Nothing is recorded about who learns what." />}
          <AddFact editing={editing} />
        </section>

        <section className="panel" id="objects" aria-labelledby="objects-heading">
          <h2 id="objects-heading">Objects</h2>
          {through && <p className="muted small">Through the chapter chosen under Who knows what. <Link href="/story#objects">Show the whole book</Link></p>}
          {tracked.length ? (
            <ul className="entry-list">
              {tracked.map((object) => (
                <li key={object.id} id={`object-${object.id}`} className="story-record">
                  <h3>{object.name}</h3>
                  <Marks editing={editing} record={`object:${object.id}`} />
                  {object.description && <p>{object.description}</p>}
                  {object.events.length ? (
                    <ol>
                      {object.events.map((event) => (
                        <li key={event.sceneId}>
                          <SceneLink at={event.at} />: {event.holderId && <>held by {who(event.holderId)}</>}
                          {event.holderId && event.state && ", "}{event.state}
                        </li>
                      ))}
                    </ol>
                  ) : <p className="muted small">Not seen{through ? " by then" : " in any scene yet"}.</p>}
                  <ObjectTools editing={editing} object={records.object.get(object.id)!} />
                </li>
              ))}
            </ul>
          ) : <Empty what="No objects are tracked yet." />}
          <AddObject editing={editing} />
        </section>

        <section className="panel" id="absences" aria-labelledby="absences-heading">
          <h2 id="absences-heading">Character absences</h2>
          {away.length ? (
            <>
              <p className="muted small">One square per chapter; filled means on the page, dashed means the chapter is not analyzed. Longest absences first.</p>
              <ul className="entry-list">
                {away.map((entry) => (
                  <li key={entry.id}>
                    <h3>{who(entry.id)}</h3>
                    <ul className="story-presence" role="img"
                      aria-label={`${entry.name} appears in ${entry.chapters.filter(({ here }) => here).map(({ number }) => `chapter ${number}`).join(", ")}`}>
                      {entry.chapters.map((chapter) => (
                        <li key={chapter.id} data-here={chapter.here === undefined ? "unknown" : chapter.here ? "yes" : "no"}
                          title={`Chapter ${chapter.number}`} />
                      ))}
                    </ul>
                    <p className="small">
                      {entry.gaps.length ? `Away for ${entry.gaps.map((gap) => gap.from === gap.to ? `chapter ${gap.from}` : `chapters ${gap.from}–${gap.to}`).join(", ")}.`
                        : "No gap between appearances."}
                      {entry.goneFor > 0 && ` Last seen in chapter ${entry.lastSeen}.`}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : <Empty what="No scene has a cast yet." run="A first analysis run" />}
        </section>

        <section className="panel" id="contradictions" aria-labelledby="contradictions-heading">
          <h2 id="contradictions-heading">Contradictions</h2>
          <Contradictions manuscript={manuscript} />
        </section>

        <section className="panel" id="plot-logic" aria-labelledby="plot-logic-heading">
          <h2 id="plot-logic-heading">Plot logic</h2>
          <PlotLogic manuscript={manuscript} />
        </section>
      </div>
    </>
  );
}
