/** The bible on screen. It shows what `bibleModel` hands it and nothing else from the project. */
import Link from "next/link";
import type { Bible } from "../../lib/bible";
import { glossaryHref } from "../../lib/glossary";
import { placeHref } from "../../lib/places";

type Where = Bible["plots"][number]["beats"][number]["at"];

const SceneRef = ({ at }: { at: Where }) => <Link href={`/scenes/${at.sceneId}`}>{at.label}</Link>;

function Section({ id, title, count, children }: { id: string; title: string; count: number; children: React.ReactNode }) {
  return count > 0 && (
    <section className="panel bible-section" id={id} aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{title}</h2>
      {children}
    </section>
  );
}

/** Dated lines: the place in the book, then what happens there. Long lists are folded after the first few. */
function Dated({ items, noun }: { items: { at: Where; text: string }[]; noun: string }) {
  if (!items.length) return null;
  const list = (entries: typeof items) => (
    <ul className="bible-dated">
      {entries.map(({ at, text }, index) => <li key={`${at.sceneId}:${index}`}><SceneRef at={at} /><span>{text}</span></li>)}
    </ul>
  );
  if (items.length <= 4) return list(items);
  return (
    <>
      {list(items.slice(0, 3))}
      <details className="bible-more">
        <summary>{items.length - 3} more {noun}</summary>
        {list(items.slice(3))}
      </details>
    </>
  );
}

export function BibleSections({ bible }: { bible: Bible }) {
  const facts = [["Genre", bible.book.genre], ["Tense", bible.book.tense], ["Point of view", bible.book.pov]]
    .filter(([, value]) => value?.trim());
  const query = bible.through ? `?through=${bible.through}` : "";
  return (
    <>
      <header className="bible-intro">
        <h2>{bible.title}</h2>
        <p>{bible.last ? `Story bible through chapter ${bible.last.number} of ${bible.last.of}, “${bible.last.title}”.`
          : "Story bible for the whole book. It contains spoilers."}</p>
        {facts.length > 0 && <dl className="book-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      </header>

      <Section id="chapters" title="Chapters" count={bible.chapters.length}>
        <ol className="bible-chapters">
          {bible.chapters.map((chapter) => (
            <li key={chapter.id} id={`chapter-${chapter.id}`}>
              <span className="story-number">{chapter.number}</span>
              <div>
                <Link href={`/chapters/${chapter.id}`}>{chapter.title}</Link>
                {chapter.when && <span className="muted small"> · {chapter.when}</span>}
                {chapter.summary && <p>{chapter.summary}</p>}
              </div>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="characters" title="Characters" count={bible.characters.length}>
        <ul className="bible-grid">
          {bible.characters.map((character) => {
            const fields = [["Role", character.role], ["Starting situation", character.startingSituation], ["Goal", character.goal],
              ["Pressure", character.pressure], ["Latest state", character.latestState]].filter(([, value]) => value?.trim());
            return (
              <li key={character.id} id={`character-${character.id}`}>
                <h3><Link href={`/characters/${character.id}`}>{character.name}</Link></h3>
                {character.aliases.length > 0 && <p className="muted small">Also called {character.aliases.join(", ")}</p>}
                {character.firstAppears && <p className="muted small">First appears <SceneRef at={character.firstAppears} /></p>}
                <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                <Dated noun="turning points" items={character.turns.map(({ at, description }) => ({ at, text: description }))} />
              </li>
            );
          })}
        </ul>
      </Section>

      <Section id="places" title="Places" count={bible.places.length}>
        <ul className="bible-grid">
          {bible.places.map((place) => (
            <li key={place.id} id={`place-${place.id}`}>
              <h3><Link href={placeHref(place.id, undefined, bible.through)}>{place.name}</Link></h3>
              {place.description && <p className="place-description">{place.description}</p>}
              {place.chapters.length > 0 && <p className="muted small">Chapters {place.chapters.join(", ")}</p>}
            </li>
          ))}
        </ul>
      </Section>

      <Section id="glossary" title="Glossary" count={bible.glossary.length}>
        <dl className="bible-glossary">
          {bible.glossary.map((entry) => (
            <div key={entry.id} id={`term-${entry.id}`}>
              <dt><Link href={glossaryHref(entry.id, bible.through)}>{entry.term}</Link></dt>
              <dd>{entry.definition}{entry.details && ` ${entry.details}`}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="plotlines" title="Plotlines" count={bible.plots.length}>
        <ul className="bible-grid bible-wide-grid">
          {bible.plots.map((plot) => (
            <li key={plot.id} id={`plot-${plot.id}`}>
              <h3><Link href={`/plots/${plot.id}`}>{plot.title}</Link></h3>
              <Dated noun="beats" items={plot.beats.map(({ at, summary }) => ({ at, text: summary }))} />
            </li>
          ))}
        </ul>
      </Section>

      <Section id="objects" title="Objects" count={bible.objects.length}>
        <ul className="bible-grid">
          {bible.objects.map((object) => (
            <li key={object.id} id={`object-${object.id}`}>
              <h3><Link href={`/story${query}#object-${object.id}`}>{object.name}</Link></h3>
              {object.description && <p>{object.description}</p>}
              <Dated noun="sightings" items={object.events.map(({ at, holder, state }) =>
                ({ at, text: [holder ? `held by ${holder}` : "", state ?? ""].filter(Boolean).join(", ") }))} />
            </li>
          ))}
        </ul>
      </Section>

      <Section id="knowledge" title="Who knows what" count={bible.facts.length}>
        <ul className="bible-records">
          {bible.facts.map((fact) => (
            <li key={fact.id} id={`fact-${fact.id}`}>
              <p><Link href={`/story${query}#fact-${fact.id}`}>{fact.fact}</Link></p>
              <p className="muted small">{fact.reader ? <>Reader: <SceneRef at={fact.reader} /></> : "The reader is never told"}</p>
              <p className="muted small">
                {fact.knows.length > 0 && "Known by "}
                {fact.knows.map((entry, index) => (
                  <span key={entry.characterId}>
                    {index > 0 && ", "}<Link href={`/characters/${entry.characterId}`}>{entry.name}</Link> ({entry.at?.label ?? "from the start"})
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="setups" title="Setups and payoffs" count={bible.threads.length}>
        <ul className="bible-records">
          {bible.threads.map((thread) => (
            <li key={thread.id} id={`thread-${thread.id}`}>
              <p>
                <Link href={`/story#thread-${thread.id}`}>{thread.title}</Link>
                {thread.setup && <> · {thread.setup}</>}
              </p>
              <p className="muted small">Set up in <SceneRef at={thread.opened} /></p>
              <p className="muted small">
                {thread.closed ? <>Paid off in <SceneRef at={thread.closed} />{thread.payoff && `: ${thread.payoff}`}</>
                  : thread.status === "open" ? "Open" : thread.status === "abandoned" ? "Abandoned" : "Paid off"}
              </p>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** What the contents list shows, from the same model. */
export function bibleContents(bible: Bible) {
  const section = (id: string, label: string, list: unknown[], entries?: { id: string; label: string }[]) =>
    ({ id, label, count: list.length, entries });
  return [
    section("chapters", "Chapters", bible.chapters),
    section("characters", "Characters", bible.characters, bible.characters.map((entry) => ({ id: `character-${entry.id}`, label: entry.name }))),
    section("places", "Places", bible.places, bible.places.map((entry) => ({ id: `place-${entry.id}`, label: entry.name }))),
    section("glossary", "Glossary", bible.glossary),
    section("plotlines", "Plotlines", bible.plots, bible.plots.map((entry) => ({ id: `plot-${entry.id}`, label: entry.title }))),
    section("objects", "Objects", bible.objects),
    section("knowledge", "Who knows what", bible.facts),
    section("setups", "Setups and payoffs", bible.threads),
  ].filter(({ count }) => count > 0);
}
