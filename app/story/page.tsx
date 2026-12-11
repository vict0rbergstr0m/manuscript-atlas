import type { Metadata } from "next";
import Link from "next/link";
import { editing as editingFor } from "../../lib/editing";
import { characterLooks } from "../../lib/character-colors";
import { requireManuscript } from "../../lib/manuscript";
import { loadStoryFindings } from "../../lib/prose/story-findings";
import {
  absenceOrders, absences, chapterRange, knowledge, knowledgeColumns, objectStretches, objectTracking, openFindings,
  readingOrder, cutoffIndex, threads, threadSpan, timeline,
} from "../../lib/story";
import { ReadOnlyHint } from "../editing/parts";
import { TimelineTools } from "../editing/timeline-tools";
import { at, ChapterAxis, Track } from "../ui/axis";
import { Row } from "../ui/rows";
import { Tabs } from "../ui/tabs";
import { Tips } from "../ui/tips";
import { Chronology } from "./chronology";
import { Contradictions } from "./contradictions";
import { Empty, SceneLink, ThroughSelect } from "./parts";
import { PlotLogic } from "./plot-logic";
import { Presence } from "./presence";
import { AddFact, AddObject, AddThread, FactTools, Marks, ObjectTools, ThreadTools, type StoryEditing } from "./records";

export const metadata: Metadata = { title: "Story" };
export const dynamic = "force-dynamic";

export default async function StoryPage({ searchParams }: PageProps<"/story">) {
  const [manuscript, query] = await Promise.all([requireManuscript(), searchParams]);
  const { data, layers, sourcePath, revision } = manuscript;
  const base = editingFor(manuscript);
  const editing: StoryEditing = {
    ...base,
    scenes: readingOrder(data).map(({ scene, label }) => ({ value: scene.id, label: `${label} · ${scene.title}` })),
  };
  const through = typeof query.through === "string" && data.chapters.some(({ id }) => id === query.through) ? query.through : undefined;
  const character = typeof query.character === "string" && data.characters.some(({ id }) => id === query.character) ? query.character : undefined;
  const names = base.names.characters;
  const who = (id: string) => <Link href={`/characters/${id}`}>{names[id] ?? id}</Link>;
  const count = data.chapters.length;
  const cutoff = cutoffIndex(data, through) + 1;

  const time = timeline(data);
  const { open, abandoned, paid } = threads(data);
  const known = knowledge(data, { through, character });
  const columns = knowledgeColumns(data, character);
  const tracked = objectTracking(data, through);
  const away = absences(data);
  const [continuity, logic] = layers && sourcePath && revision
    ? await Promise.all([loadStoryFindings(manuscript, "continuity"), loadStoryFindings(manuscript, "plot-logic")]) : [];
  const records = {
    thread: new Map((data.threads ?? []).map((entry) => [entry.id, entry])),
    fact: new Map((data.facts ?? []).map((entry) => [entry.id, entry])),
    object: new Map((data.objects ?? []).map((entry) => [entry.id, entry])),
  };

  const threadGroup = (title: string, list: typeof open) => list.length > 0 && (
    <>
      <h3 className="story-group">{title} ({list.length})</h3>
      {list.map((thread) => {
        const span = threadSpan(thread, count);
        const status = thread.status === "open" ? "open" : thread.status === "abandoned" ? "abandoned" : "paid";
        const where = !span ? "Unknown scene"
          : status === "open" ? `Ch. ${span.from}, still open`
          : status === "abandoned" ? `Ch. ${chapterRange(span)}, abandoned`
          : span.from === span.to ? `Ch. ${span.from}` : `Ch. ${chapterRange(span)}`;
        return (
          <Row key={thread.id} id={`thread-${thread.id}`} kind={status} summary={(
            <>
              <span className="row-label">{thread.title}<Marks editing={editing} record={`thread:${thread.id}`} /></span>
              <Track count={count} label={where}>
                {span && <i className="bar" style={at(span.from, span.to)} data-kind={status}
                  data-tip={`${thread.title}\n${where}${thread.closed ? `\nPaid off in ${thread.closed.label}` : ""}`} />}
              </Track>
              <span className="row-meta">{where}</span>
            </>
          )}>
            {thread.setup && <p>{thread.setup}</p>}
            <p className="small">Set up in <SceneLink at={thread.opened} /></p>
            {thread.closed && (
              <p className="small">Paid off in <SceneLink at={thread.closed} />
                {thread.chaptersBetween ? ` · ${thread.chaptersBetween} chapter(s) later` : ""}</p>
            )}
            {thread.payoff && <p>{thread.payoff}</p>}
            <ThreadTools editing={editing} thread={records.thread.get(thread.id)!} />
          </Row>
        );
      })}
    </>
  );

  const mine = character ? known.facts.filter((fact) => fact.own) : known.facts;
  const unaware = character ? known.facts.filter((fact) => !fact.own) : [];
  const factRow = (entry: (typeof known.facts)[number]) => {
    const never = !records.fact.get(entry.id)?.readerSceneId;
    const reader = entry.reader ? `Learns it in ${entry.reader.label}` : never ? "Is never told" : "Does not know yet";
    return (
      <Row key={entry.id} id={`fact-${entry.id}`} summary={(
        <>
          <span className="row-label"><span className="clamp">{entry.fact}</span><Marks editing={editing} record={`fact:${entry.id}`} /></span>
          <span className="matrix-cell" data-reader data-known={entry.reader ? "yes" : undefined} data-tip={`Reader\n${reader}`}>
            <span aria-hidden="true">{entry.reader ? entry.reader.chapterIndex + 1 : never ? "never" : "·"}</span>
            <span className="visually-hidden">Reader: {reader}.</span>
          </span>
          {columns.map(({ id }) => {
            const name = names[id];
            const fact = entry.knows.find((knows) => knows.characterId === id);
            const when = fact ? fact.at ? `Learns it in ${fact.at.label}` : "Knew from the start" : "Does not know";
            return (
              <span key={id} className="matrix-cell" data-chosen={id === character || undefined}
                data-known={fact ? fact.at ? "yes" : "start" : undefined}
                data-tip={`${name}\n${when}${fact?.how ? `\n${fact.how}` : ""}`}>
                <span aria-hidden="true">{fact ? fact.at ? fact.at.chapterIndex + 1 : "start" : "·"}</span>
                {fact && <span className="visually-hidden">{name}: {when}.</span>}
              </span>
            );
          })}
        </>
      )}>
        <p>{entry.fact}</p>
        <ul className="row-facts">
          <li>Reader: {entry.reader ? <>learns it in <SceneLink at={entry.reader} /></> : never ? "is never told" : "does not know yet"}</li>
          {entry.knows.map((knows) => (
            <li key={knows.characterId}>
              {who(knows.characterId)}: {knows.at ? <SceneLink at={knows.at} /> : "knew from the start"}{knows.how && ` · ${knows.how}`}
            </li>
          ))}
        </ul>
        <FactTools editing={editing} fact={records.fact.get(entry.id)!} />
      </Row>
    );
  };

  const filter = (tab: "knowledge" | "objects") => (
    <form className="story-filter" action={`/story#${tab}`}>
      {tab === "knowledge" ? (
        <label>Character
          <select name="character" defaultValue={character ?? ""} key={character ?? ""}>
            <option value="">Everyone</option>
            {data.characters.map(({ id }) => <option key={id} value={id}>{names[id]}</option>)}
          </select>
        </label>
      ) : character && <input type="hidden" name="character" value={character} />}
      <ThroughSelect chapters={data.chapters} value={through} />
      <button type="submit">Show</button>
      {(through || (tab === "knowledge" && character)) && <a href={`/story#${tab}`}>Show everything</a>}
    </form>
  );

  const looks = characterLooks(data, manuscript.filename);
  const problems = continuity && logic ? openFindings(continuity.findings).length + openFindings(logic.findings).length : undefined;

  return (
    <div className="wide">
      <header className="page-heading">
        <h1>Story</h1>
        <p className="lede">When things happen, what is set up and paid off, who knows what, and where things and people go. The AI’s reading until you change it.</p>
      </header>
      <ReadOnlyHint editing={editing} />
      <Tips />
      <Tabs label="Story sections" tabs={[
        { id: "timeline", label: "Timeline", content: (
          <>
            <h2>Story time and reading order</h2>
            {time.points.length ? <Chronology {...time} /> : <Empty what="No scene is placed in story time yet." />}
            <TimelineTools editing={base} data={data} timeline={layers?.timeline} />
          </>
        ) },
        { id: "threads", label: "Setups", content: (
          <>
            <h2>Setups and payoffs</h2>
            {open.length + abandoned.length + paid.length ? (
              <>
                <p className="muted small">Each bar runs across the chapters from setup to payoff. A striped bar is still open.</p>
                <div className="rows threads">
                  <div className="row-head"><span>Setup</span><ChapterAxis chapters={data.chapters} /><span>Chapters</span></div>
                  {threadGroup("Still open", open)}
                  {threadGroup("Abandoned", abandoned)}
                  {threadGroup("Paid off", paid)}
                </div>
              </>
            ) : <Empty what="No setups are listed yet." />}
            <AddThread editing={editing} />
          </>
        ) },
        { id: "knowledge", label: "Knowledge", content: (
          <>
            <h2>Who knows what</h2>
            {(data.facts?.length ?? 0) > 0 ? (
              <>
                {filter("knowledge")}
                <p className="muted small">The number is the chapter where it is learned. Point at a cell for how; open a row for scenes and editing.</p>
                {known.facts.length > 0 && (
                  <div className="matrix-scroll">
                    <div className="rows matrix" style={{ "--columns": columns.length + 1 } as React.CSSProperties}>
                      <div className="row-head" aria-hidden="true">
                        <span>Fact</span>
                        <span data-reader>Reader</span>
                        {columns.map(({ id }) => (
                          <span key={id} data-chosen={id === character || undefined} data-tip={names[id]}><span className="clamp">{names[id]}</span></span>
                        ))}
                      </div>
                      {character && <h3 className="story-group"><span>{names[character]} knows ({mine.length})</span></h3>}
                      {mine.map(factRow)}
                      {unaware.length > 0 && <h3 className="story-group"><span>{names[character!]} does not know ({unaware.length})</span></h3>}
                      {unaware.map(factRow)}
                    </div>
                  </div>
                )}
                {known.later > 0 && <p className="muted small">{known.later} fact(s) nobody has learned by this chapter are hidden.</p>}
              </>
            ) : <Empty what="Nothing is recorded about who learns what." />}
            <AddFact editing={editing} />
          </>
        ) },
        { id: "objects", label: "Objects", content: (
          <>
            <h2>Objects</h2>
            {tracked.length ? (
              <>
                {filter("objects")}
                <p className="muted small">A stretch starts where the object turns up and shows who holds it, or its state, until it turns up again.</p>
                <div className="rows objects">
                  <div className="row-head"><span>Object</span><ChapterAxis chapters={data.chapters} /><span>Last seen</span></div>
                  {tracked.map((object) => {
                    const stretches = objectStretches(object.events, cutoff);
                    const shows = (event: { holderId?: string; state?: string }) =>
                      [event.holderId && `held by ${names[event.holderId] ?? event.holderId}`, event.state].filter(Boolean).join(", ");
                    const last = object.last ? `Ch. ${object.last.at.chapterIndex + 1}: ${shows(object.last)}` : through ? "Not seen by then" : "Not seen yet";
                    return (
                      <Row key={object.id} id={`object-${object.id}`} summary={(
                        <>
                          <span className="row-label">{object.name}<Marks editing={editing} record={`object:${object.id}`} /></span>
                          <Track count={count} label={stretches.map((stretch) => `chapter ${stretch.from}: ${shows(stretch)}`).join("; ") || last}>
                            {stretches.map((stretch) => (
                              <i key={stretch.from} className="stretch" style={at(stretch.from, stretch.to)} data-held={stretch.holderId ? "yes" : undefined}
                                data-tip={`${object.name}\n${stretch.events.map((event) => `${event.at.label}: ${shows(event)}`).join("\n")}`}>
                                {stretch.holderId ? names[stretch.holderId] ?? stretch.holderId : stretch.state}
                              </i>
                            ))}
                          </Track>
                          <span className="row-meta"><span className="clamp">{last}</span></span>
                        </>
                      )}>
                        {object.description && <p>{object.description}</p>}
                        {object.events.length ? (
                          <ol className="row-facts">
                            {object.events.map((event) => (
                              <li key={event.sceneId}>
                                <SceneLink at={event.at} />: {event.holderId && <>held by {who(event.holderId)}</>}
                                {event.holderId && event.state && ", "}{event.state}
                              </li>
                            ))}
                          </ol>
                        ) : <p className="muted small">Not seen{through ? " by then" : " in any scene yet"}.</p>}
                        <ObjectTools editing={editing} object={records.object.get(object.id)!} />
                      </Row>
                    );
                  })}
                </div>
              </>
            ) : <Empty what="No objects are tracked yet." />}
            <AddObject editing={editing} />
          </>
        ) },
        { id: "absences", label: "Characters", content: (
          <>
            <h2>Character absences</h2>
            {away.length ? (
              <Presence chapters={data.chapters.map(({ title }) => ({ title }))} orders={absenceOrders(away)}
                rows={away.map((entry) => ({
                  id: entry.id, name: entry.name, look: looks[entry.id],
                  given: data.characters.find(({ id }) => id === entry.id)!.name, appearances: entry.appearances, longest: entry.longest,
                  chapters: entry.chapters.map(({ number, here }) => ({ number, here, title: data.chapters[number - 1].title })),
                  away: [entry.gaps.length ? `Away ch. ${entry.gaps.map(chapterRange).join(", ")}` : "No gap",
                    entry.goneFor > 0 && `last seen ch. ${entry.lastSeen}`].filter(Boolean).join("; "),
                }))} />
            ) : <Empty what="No scene has a cast yet." run="A first analysis run" />}
          </>
        ) },
        { id: "problems", label: "Problems", count: problems, content: (
          <>
            <section id="contradictions" className="problem-section" aria-labelledby="contradictions-heading">
              <h2 id="contradictions-heading">Contradictions{continuity && ` (${openFindings(continuity.findings).length})`}</h2>
              <Contradictions manuscript={manuscript} loaded={continuity} />
            </section>
            <section id="plot-logic" className="problem-section" aria-labelledby="plot-logic-heading">
              <h2 id="plot-logic-heading">Plot logic{logic && ` (${openFindings(logic.findings).length})`}</h2>
              <PlotLogic manuscript={manuscript} loaded={logic} />
            </section>
          </>
        ) },
      ]} />
    </div>
  );
}
