import type { Author, Setup } from "./layers";
import type { Manuscript } from "./manuscript";
import { bookKey, connectionId, merge, sameValue, splitTitles } from "./merge";
import type { BookOutput } from "./run";
import { authorPlaceFields, placeFields } from "./run-apply";
import { fullName } from "./titles";

export type FieldChange = { field: string; before: unknown; after: unknown };
export type Section = {
  title: string;
  added: { id: string; label: string }[];
  changed: { id: string; label: string; fields: FieldChange[] }[];
  removed: { id: string; label: string; reason?: string; replacedBy?: string }[];
};
export type Conflict = { key: string; field: string; label: string; mine: unknown; ai: unknown; raw?: unknown };
type Record_ = Record<string, unknown>;

function section(title: string, before: object[], after: object[], label: (record: Record_) => unknown,
  retired: Map<string, BookOutput["retired"][number]>, key: (record: Record_) => string = (record) => String(record.id)): Section {
  const old = new Map((before as Record_[]).map((record) => [key(record), record]));
  const next = new Map((after as Record_[]).map((record) => [key(record), record]));
  const name = (record: Record_) => String(label(record) ?? record.id);
  return {
    title,
    added: [...next].filter(([id]) => !old.has(id)).map(([id, record]) => ({ id, label: name(record) })),
    changed: [...next].flatMap(([id, record]) => {
      const earlier = old.get(id);
      if (!earlier) return [];
      const fields = [...new Set([...Object.keys(earlier), ...Object.keys(record)])]
        .filter((field) => !sameValue(canonical(earlier[field]), canonical(record[field])))
        .map((field) => ({ field, before: earlier[field], after: record[field] }));
      return fields.length ? [{ id, label: name(record), fields }] : [];
    }),
    removed: [...old].filter(([id]) => !next.has(id)).map(([id, record]) => {
      const entry = retired.get(id);
      return { id, label: name(record), reason: entry?.reason, replacedBy: entry?.replacedBy };
    }),
  };
}

/** Key order does not make two records differ. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)]));
}

/** What applying a run changes in the AI's records, and where that meets the author's edits. */
export function reviewRun(setup: Setup, author: Author, previous: Partial<Manuscript>, next: Partial<Manuscript>, retired: BookOutput["retired"],
  proposals: BookOutput["locations"] = []) {
  // Both sides with titles apart, so that writing them apart is not shown as a change.
  const [old, fresh] = [splitTitles(previous), splitTitles(next)];
  const called = (record: Record_) => fullName(record as { name: string; title?: string });
  const gone = new Map(retired.map((entry) => [entry.id, entry]));
  const titles = new Map(setup.chapters.map(({ id, title }) => [id, title]));
  const facts = (data: Partial<Manuscript>) => data.book ? [{ id: "book", ...data.book }] : [];
  const aliases = (data: Partial<Manuscript>) => Object.entries(data.placeAliases ?? {}).map(([id, names]) => ({ id, names }));
  const title = (record: Record_) => record.title;
  const connection = (record: Record_) => JSON.stringify(canonical(record));
  const sections = [
    section("Book", facts(previous), facts(next), () => "The book", gone),
    section("Chapters", previous.chapters ?? [], next.chapters ?? [], (record) => titles.get(String(record.id)) ?? record.title, gone),
    section("Scenes", previous.scenes ?? [], next.scenes ?? [], title, gone),
    section("Characters", old.characters ?? [], fresh.characters ?? [], called, gone),
    section("Plotlines", previous.plotlines ?? [], next.plotlines ?? [], title, gone),
    section("Plot connections", previous.plotConnections ?? [], next.plotConnections ?? [], (record) => record.summary, gone, connection),
    section("Acts", previous.acts ?? [], next.acts ?? [], title, gone),
    section("Glossary", previous.glossary ?? [], next.glossary ?? [], (record) => record.term, gone),
    section("Setups and payoffs", previous.threads ?? [], next.threads ?? [], title, gone),
    section("Who knows what", previous.facts ?? [], next.facts ?? [], (record) => record.fact, gone),
    section("Objects", previous.objects ?? [], next.objects ?? [], (record) => record.name, gone),
    section("Place types, parents, conditions and population", previous.map?.locations ?? [], next.map?.locations ?? [], (record) => record.name, gone),
    section("Place aliases", aliases(previous), aliases(next), (record) => record.id, gone),
  ].filter(({ added, changed, removed }) => added.length || changed.length || removed.length);

  const empty = { title: setup.title, chapters: [], scenes: [], characters: [], plotlines: [], plotConnections: [], acts: [] };
  const { data, provenance } = merge(setup, { ...empty, ...structuredClone(next) } as Manuscript, author);
  const names = new Map<string, string>([
    ...data.chapters.map((record) => [`chapter:${record.id}`, record.title] as const),
    ...data.scenes.map((record) => [`scene:${record.id}`, record.title] as const),
    ...data.characters.map((record) => [`character:${record.id}`, fullName(record)] as const),
    ...data.plotlines.map((record) => [`plot:${record.id}`, record.title] as const),
    ...(data.glossary ?? []).map((record) => [`glossary:${record.id}`, record.term] as const),
    ...data.acts.map((record) => [`act:${record.id}`, record.title] as const),
    ...(data.threads ?? []).map((record) => [`thread:${record.id}`, record.title] as const),
    ...(data.facts ?? []).map((record) => [`fact:${record.id}`, record.fact] as const),
    ...(data.objects ?? []).map((record) => [`object:${record.id}`, record.name] as const),
    ...data.plotConnections.map((record) => [`connection:${connectionId(record)}`, record.summary] as const),
    ...(data.map?.locations ?? []).map((record) => [`location:${record.id}`, record.name] as const),
    [bookKey, "The book"],
  ]);
  const conflicts: Conflict[] = Object.entries(provenance.records).flatMap(([key, { fields }]) =>
    Object.entries(fields).filter(([, { conflict }]) => conflict).map(([field, { aiValue, raw }]) => ({
      key, field, label: names.get(key) ?? key, mine: author.overrides[key]?.[field]?.value, ai: aiValue,
      ...(raw === undefined ? {} : { raw }),
    })));
  // Proposed types and parents the author already chose are not applied; their own value stays.
  const own = authorPlaceFields(author);
  const kept = (proposals ?? []).flatMap(({ id, ...proposed }) => {
    const mine = data.map?.locations.find((location) => location.id === id);
    const fields = placeFields.filter((field) => proposed[field] !== undefined && own.get(id)?.has(field) && mine && !sameValue(proposed[field], mine[field]))
      .map((field) => ({ field, mine: mine![field], proposed: proposed[field] }));
    return mine && fields.length ? [{ id, label: mine.name, fields }] : [];
  });
  return { sections, conflicts, orphans: provenance.orphans, kept };
}

/**
 * Settles shown conflicts in the author file's own JSON. Keeping yours remembers the AI's new value, so
 * it is not asked again; using the AI's removes your edit.
 */
export function settleConflicts(author: { overrides?: Author["overrides"] }, conflicts: Conflict[], useAi: Set<string>) {
  for (const { key, field, ai, raw } of conflicts) {
    const fields = author.overrides?.[key];
    if (!fields?.[field]) continue;
    if (useAi.has(conflictId({ key, field }))) {
      delete fields[field];
      if (!Object.keys(fields).length) delete author.overrides![key];
    } else {
      fields[field] = { ...fields[field], aiWas: raw ?? ai ?? null };
    }
  }
}

export function conflictId({ key, field }: { key: string; field: string }) {
  return `${key}|${field}`;
}
