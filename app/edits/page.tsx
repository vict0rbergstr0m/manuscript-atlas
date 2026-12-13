import type { Metadata } from "next";
import Link from "next/link";
import { fieldLabel, showValue } from "../../lib/edit-labels";
import { editing as editingFor, type Editing } from "../../lib/editing";
import { requireManuscript } from "../../lib/manuscript";
import { buildPlaces } from "../../lib/places";
import { readProject } from "../../lib/project-setup";
import { orphanedDescriptions } from "../../lib/record-edits";
import { findRecord, parseKey } from "../../lib/schema/merge";
import { mappedPlaceId } from "../../lib/schema/place-names";
import type { Manuscript } from "../../lib/schema/manuscript";
import { ReadOnlyHint, Suggestions } from "../editing/parts";
import { ActionButton, PickForm } from "../editing/record-form";
import { fullName } from "../../lib/schema/titles";

export const metadata: Metadata = { title: "Your changes" };
export const dynamic = "force-dynamic";

const kindNames: Record<string, string> = {
  book: "Book", chapter: "Chapter", scene: "Scene", character: "Character", location: "Location", glossary: "Term",
  plot: "Plotline", act: "Act", connection: "Plot connection", thread: "Setup and payoff", fact: "Fact", object: "Object",
};
const lists = { character: "characters", location: "locations", glossary: "glossary", plot: "plotlines",
  thread: "threads", fact: "facts", object: "objects" } as const;

/** Names records the view no longer shows, from wherever they are still stored. */
function namer(view: Manuscript, { analysis, author }: Awaited<ReturnType<typeof readProject>>) {
  return (key: string) => {
    if (key === "book:book") return "The book";
    const target = parseKey(key);
    if (!target) return key;
    const added = Object.hasOwn(lists, target.kind) ? author.added[lists[target.kind as keyof typeof lists]] : [];
    const record = findRecord(view, key) ?? added.find(({ id }) => id === target.id) ?? findRecord(analysis, key)
      ?? author.map?.locations.find(({ id }) => id === target.id);
    const renamed = author.overrides[key]?.name?.value ?? author.overrides[key]?.title?.value ?? author.overrides[key]?.term?.value;
    const entry = record as Record<string, unknown> | undefined;
    if (target.kind === "character") {
      const shown = view.characters.find(({ id }) => id === target.id);
      return shown ? fullName(shown) : String(author.overrides[key]?.name?.value ?? entry?.name ?? target.id);
    }
    return String(renamed ?? author.overrides[key]?.fact?.value ?? entry?.name ?? entry?.title ?? entry?.term ?? entry?.fact ?? target.id);
  };
}

/** Records an edit of this kind could be moved to. */
function candidates(editing: Editing, data: Manuscript, kind: string) {
  const names: Record<string, Record<string, string> | undefined> = {
    chapter: editing.names.chapters, scene: editing.names.scenes, character: editing.names.characters, location: editing.names.locations,
    glossary: Object.fromEntries((data.glossary ?? []).map(({ id, term }) => [id, term])),
    plot: Object.fromEntries(data.plotlines.map(({ id, title }) => [id, title])),
    act: Object.fromEntries(data.acts.map(({ id, title }) => [id, title])),
    thread: Object.fromEntries((data.threads ?? []).map(({ id, title }) => [id, title])),
    fact: Object.fromEntries((data.facts ?? []).map(({ id, fact }) => [id, fact])),
    object: Object.fromEntries((data.objects ?? []).map(({ id, name }) => [id, name])),
  };
  return Object.entries(names[kind] ?? {}).map(([id, label]) => ({ value: `${kind}:${id}`, label }));
}

export default async function EditsPage() {
  const manuscript = await requireManuscript();
  const editing = editingFor(manuscript);
  const { data, layers, sourcePath } = manuscript;
  const { editor } = editing;
  const heading = (
    <>
      <Link className="back" href="/">← Manuscript</Link>
      <header className="page-heading">
        <h1>Your changes</h1>
        <p className="lede">Your edits always win over the AI’s analysis. Decide here what needs a look, or undo what you hid.</p>
      </header>
    </>
  );
  if (!editor || !layers || !sourcePath) return <>{heading}<ReadOnlyHint editing={editing} /></>;

  const project = await readProject(sourcePath);
  const { author } = project;
  const name = namer(data, project);
  const conflicts = Object.entries(layers.provenance.records)
    .filter(([, { fields }]) => Object.values(fields).some(({ conflict }) => conflict));
  const orphans = layers.provenance.orphans;
  const descriptions = orphanedDescriptions(data, author);
  const places = [...buildPlaces(data).places.values()].sort((a, b) => a.name.localeCompare(b.name))
    .map((place) => ({ value: `place:${place.id}`, label: place.name }));
  const added = (Object.keys(lists) as (keyof typeof lists)[])
    .flatMap((kind) => author.added[lists[kind]].filter(({ id }) => id.startsWith("a-")).map(({ id }) => ({ kind, id, key: `${kind}:${id}` })))
    .filter(({ key }) => findRecord(data, key));
  const pages = { character: "/characters/", location: "/places/", glossary: "/glossary/", plot: "/plots/",
    thread: "/story#thread-", fact: "/story#fact-", object: "/story#object-" };
  const merged = Object.entries(author.merged);
  const { aiPlaces } = layers;
  const nothing = ![conflicts, orphans, descriptions, added, merged, author.removed, aiPlaces.merged, aiPlaces.removed].some((list) => list.length);

  return (
    <>
      {heading}
      {nothing && <p className="panel muted">Nothing to decide, and nothing added, removed, or merged.</p>}
      <div className="stack">
        {conflicts.length > 0 && (
          <section aria-labelledby="conflicts-heading">
            <h2 id="conflicts-heading" className="timeline-heading">The AI suggests something else</h2>
            {conflicts.map(([key]) => <Suggestions key={key} editing={editing} record={key} title={name(key)} />)}
          </section>
        )}
        {(orphans.length > 0 || descriptions.length > 0) && (
          <section className="panel" aria-labelledby="orphans-heading">
            <h2 id="orphans-heading">Edits without a record</h2>
            <p className="muted">What these belonged to is gone from the analysis. Move them to another record, or discard them.</p>
            <ul className="entry-list">
              {orphans.map(({ key, fields }) => {
                const kind = parseKey(key)?.kind ?? "book";
                const values = author.overrides[key] ?? {};
                const options = author.overrides[key] ? candidates(editing, data, kind) : [];
                return (
                  <li key={`${key}:${fields.join()}`}>
                    <h3>{kindNames[kind]} · {name(key)}</h3>
                    {fields.map((field) => (
                      <p key={field}>{field === "characterLocations" ? "Where characters are in this chapter"
                        : `${fieldLabel(field, editing.names)}: ${showValue(values[field]?.value, field, editing.names)}`}</p>
                    ))}
                    {options.length > 0 && (
                      <PickForm editor={editor} type="reassign" source={key} label="Move to" submit="Move" options={options} />
                    )}
                    <ActionButton editor={editor} action={{ type: "discard", key }} label="Discard" quiet
                      describe={`Discard the edits of ${name(key)}`} confirm="Discard this edit? It cannot be undone." />
                  </li>
                );
              })}
              {descriptions.map(({ id, description }) => (
                <li key={id}>
                  <h3>Description without a place</h3>
                  <p className="place-description">{description}</p>
                  {places.length > 0 && (
                    <PickForm editor={editor} type="reassign" source={`description:${id}`} label="Move to" submit="Move" options={places} />
                  )}
                  <ActionButton editor={editor} action={{ type: "discard", key: `description:${id}` }} label="Discard" quiet
                    confirm="Discard this description? It cannot be undone." />
                </li>
              ))}
            </ul>
          </section>
        )}
        {author.removed.length > 0 && (
          <section className="panel" aria-labelledby="removed-heading">
            <h2 id="removed-heading">Removed</h2>
            <ul className="setup-state-list">
              {author.removed.map((key) => (
                <li key={key}>
                  <span>{name(key)}</span>
                  <span className="muted">{kindNames[parseKey(key)?.kind ?? "book"]}</span>
                  <ActionButton editor={editor} action={{ type: "restore", key }} label="Restore" describe={`Restore ${name(key)}`} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {merged.length > 0 && (
          <section className="panel" aria-labelledby="merged-heading">
            <h2 id="merged-heading">Merged</h2>
            <ul className="setup-state-list">
              {merged.map(([from, into]) => (
                <li key={from}>
                  <span>{name(from)} is shown as part of {name(into)}</span>
                  <ActionButton editor={editor} action={{ type: "unmerge", key: from }} label="Undo merge"
                    describe={`Undo merging ${name(from)}`} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {(aiPlaces.merged.length > 0 || aiPlaces.removed.length > 0) && (
          <section className="panel" aria-labelledby="ai-places-heading">
            <h2 id="ai-places-heading">Places the AI merged or removed</h2>
            <p className="muted">A places run decided these. They are not your edits; undo any you disagree with.</p>
            <ul className="setup-state-list">
              {aiPlaces.merged.map(({ id, name, intoName }) => (
                <li key={`m-${id}`}>
                  <span>{name} is shown as part of {intoName}</span>
                  <ActionButton editor={editor} action={{ type: "unmerge", key: `location:${id}` }} label="Not the same place"
                    describe={`${name} is not the same place as ${intoName}`} />
                </li>
              ))}
              {aiPlaces.removed.map(({ id, name }) => (
                <li key={`r-${id}`}>
                  <span>{name} is hidden</span>
                  <ActionButton editor={editor} action={{ type: "restore", key: `location:${id}` }} label="Bring back"
                    describe={`Bring back ${name}`} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {added.length > 0 && (
          <section className="panel" aria-labelledby="added-heading">
            <h2 id="added-heading">Added by you</h2>
            <ul className="setup-state-list">
              {added.map(({ kind, id, key }) => (
                <li key={key}>
                  <Link href={`${pages[kind]}${kind === "location" ? mappedPlaceId(id) : id}`}>{name(key)}</Link>
                  <span className="muted">{kindNames[kind]}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
