"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Comparison } from "../../lib/comparisons";
import type { StyleNumbers } from "../../lib/prose/style";
import { OpeningBar, OpeningKey } from "./openings";

const preference = "atlas-compare-hidden";

type Measure = Exclude<keyof StyleNumbers, "shape">;

const measures: { key: Measure; label: string; unit: string; digits: number; estimate?: boolean }[] = [
  { key: "words", label: "Length", unit: "words", digits: 0 },
  { key: "sentence", label: "Sentence length", unit: "words on average", digits: 1 },
  { key: "variety", label: "Sentence variety", unit: "how far lengths spread, in words", digits: 1 },
  { key: "paragraph", label: "Paragraph length", unit: "words on average", digits: 1 },
  { key: "dialogue", label: "Dialogue", unit: "% of words inside quotes", digits: 1, estimate: true },
  { key: "grade", label: "Reading grade", unit: "Flesch-Kincaid school grade", digits: 1, estimate: true },
  { key: "adverb", label: "Adverbs", unit: "per 1,000 words", digits: 1 },
  { key: "passive", label: "Passive voice", unit: "per 1,000 words", digits: 1, estimate: true },
  { key: "filler", label: "Filler words", unit: "per 1,000 words, in narration", digits: 1 },
  { key: "filter", label: "Filter words", unit: "per 1,000 words, in narration", digits: 1 },
  { key: "sticky", label: "Sticky sentences", unit: "% of sentences", digits: 1 },
];

/** Sentence construction, in percent of narration sentences. */
const shapes: { key: Exclude<keyof NonNullable<StyleNumbers["shape"]>, "openings">; label: string; unit: string }[] = [
  { key: "subjectFirst", label: "Subject first", unit: "% opening with a pronoun, name, or the, a, his…" },
  { key: "inRuns", label: "In runs of 4+", unit: "% in four or more subject-first sentences running" },
  { key: "sameWord", label: "Same first word", unit: "% starting like the sentence before" },
  { key: "ing", label: "“, -ing” clauses", unit: "% adding one" },
  { key: "joins", label: "“, and” / “, but”", unit: "% joined that way" },
  { key: "unbroken", label: "No pause inside", unit: "% with no comma, dash or colon" },
  { key: "short", label: "Short sentences", unit: "% of 7 words or fewer" },
  { key: "medium", label: "Medium sentences", unit: "% of 8 to 20 words" },
  { key: "long", label: "Long sentences", unit: "% of 21 words or more" },
];

const format = (value: number, digits: number) =>
  value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function AddBook({ onAdded }: { onAdded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const form = useRef<HTMLFormElement>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage({ text: "Measuring…" });
    try {
      const response = await fetch("/prose-authors", { method: "POST", body: new FormData(form.current!) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) setMessage({ text: result.error ?? "The book could not be added.", error: true });
      else {
        form.current!.reset();
        setMessage({ text: "Added." });
        onAdded();
      }
    } catch {
      setMessage({ text: "The book could not be sent to the app.", error: true });
    }
    setBusy(false);
  }

  return (
    <details className="prose-group">
      <summary>Add a book you own</summary>
      <p className="muted small">
        The file is measured on this computer. Only the numbers and what you type here are kept, not the text. Covers,
        contents and similar pages are skipped where an EPUB marks them; check the word count afterwards.
        Protected (DRM) ebooks cannot be read.
      </p>
      <form ref={form} className="compare-add" onSubmit={add}>
        <label className="compare-file">Book file (.epub, .txt or .md)<input type="file" name="file" accept=".epub,.txt,.md" required /></label>
        <label>Title<input name="title" required maxLength={120} /></label>
        <label>Author<input name="author" required maxLength={120} /></label>
        <label>Author born (year)<input name="birthYear" inputMode="numeric" pattern="\d{1,4}" /></label>
        <label>Died (year), if so<input name="deathYear" inputMode="numeric" pattern="\d{1,4}" /></label>
        <label>Book published (year)<input name="publicationYear" inputMode="numeric" pattern="\d{1,4}" /></label>
        <button type="submit" disabled={busy}>{busy ? "Measuring…" : "Measure and add"}</button>
      </form>
      <p role="status" className={message?.error ? "error small" : "muted small"}>{message?.text}</p>
    </details>
  );
}

function MeasureBars({ label, unit, digits, estimate, rows }: {
  label: string; unit: string; digits: number; estimate?: boolean;
  rows: { id: string; short: string; title: string; value?: number }[];
}) {
  const most = Math.max(0, ...rows.map(({ value }) => value ?? 0));
  return (
    <section aria-label={label}>
      <h3>{label}{estimate && <> <abbr className="prose-estimate" title="An estimate found by pattern">est.</abbr></>}</h3>
      <p className="muted">{unit}</p>
      <dl>
        {rows.map((row) => (
          <div key={row.id} data-yours={row.id === "yours" || undefined} title={row.title}>
            <dt>{row.short}</dt>
            {row.value === undefined ? <dd className="muted compare-none">not measured</dd> : (
              <dd>
                <span aria-hidden="true"><i style={{ width: `${most ? row.value / most * 100 : 0}%` }} /></span>
                {format(row.value, digits)}
              </dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The book beside other books, measure by measure, in a fixed order with nothing ranked. */
export function AuthorComparison({ yours, authors, message }: { yours: StyleNumbers; authors: Comparison[]; message?: string }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preference) ?? "[]");
      if (Array.isArray(saved)) setHidden(saved);
    } catch {
      // Without storage the choice lasts until the page is left.
    }
  }, []);

  function choose(next: string[]) {
    setHidden(next);
    try {
      localStorage.setItem(preference, JSON.stringify(next));
    } catch {
      // As above.
    }
  }

  async function remove(id: string) {
    setError("");
    const response = await fetch("/prose-authors", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    }).catch(() => undefined);
    if (response?.ok) router.refresh();
    else setError("The book could not be removed.");
  }

  const shown = authors.filter(({ id }) => !hidden.includes(id));
  const people = [{ id: "yours", short: "Your book", title: "Your book", numbers: yours },
    ...shown.map((author) => ({ id: author.id, short: author.short, title: `${author.author}, ${author.book}`, numbers: author.numbers }))];

  return (
    <section className="panel compare" aria-labelledby="compare-heading">
      <h2 id="compare-heading">Beside other authors</h2>
      <p className="muted small">
        Counted the same way as your book. These are estimates, one book is not an author’s whole style, and different
        is not better or worse. Word lists are modern English, so older books are judged by today’s habits. Your numbers
        here include words you chose to ignore.
      </p>
      <details className="prose-group">
        <summary>Choose authors ({shown.length} of {authors.length} shown)</summary>
        <ul className="compare-choices" role="list">
          {authors.map((author) => (
            <li key={author.id}>
              <label>
                <input type="checkbox" checked={!hidden.includes(author.id)} onChange={(event) =>
                  choose(event.currentTarget.checked ? hidden.filter((id) => id !== author.id) : [...hidden, author.id])} />
                <span>{author.author}, <em>{author.book}</em></span>
              </label>
              {author.own && (
                <button type="button" className="prose-chip-button" aria-label={`Remove ${author.book} by ${author.author}`}
                  onClick={() => remove(author.id)}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      </details>
      <AddBook onAdded={() => router.refresh()} />
      {(error || message) && <p className="error small" role="alert">{error || message}</p>}

      <ul className="compare-people" role="list">
        {shown.map((author) => (
          <li key={author.id}>
            <h3>{author.author}</h3>
            <p><em>{author.book}</em></p>
            <p className="muted">{author.genre ?? "Added by you"}</p>
            {author.published && <p>{author.published}</p>}
            {author.life && <p>{author.life}</p>}
            {author.note && <p className="muted">{author.note}</p>}
          </li>
        ))}
      </ul>

      <div className="compare-measures">
        {measures.map(({ key, label, unit, digits, estimate }) => (
          <MeasureBars key={key} label={label} unit={unit} digits={digits} estimate={estimate}
            rows={people.map((person) => ({ ...person, value: person.numbers[key] }))} />
        ))}
      </div>

      <h3 className="subheading">Sentence construction <abbr className="prose-estimate" title="An estimate found by pattern">est.</abbr></h3>
      <p className="muted small">
        Narration only. Names are guessed from capitals in every book here, yours too, so your figures can differ a little
        from the report below, which uses your character list when there is one. Books you added before this was measured show “not
        measured”; add them again to fill it in.
      </p>
      <OpeningKey />
      <dl className="compare-openings small">
        {people.map(({ id, short, title, numbers }) => (
          <div key={id} data-yours={id === "yours" || undefined} title={title}>
            <dt>{short}</dt>
            <dd>{numbers.shape ? <OpeningBar values={numbers.shape.openings} label={title} /> : <span className="muted">not measured</span>}</dd>
          </div>
        ))}
      </dl>
      <div className="compare-measures">
        {shapes.map(({ key, label, unit }) => (
          <MeasureBars key={key} label={label} unit={unit} digits={1}
            rows={people.map((person) => ({ ...person, value: person.numbers.shape?.[key] }))} />
        ))}
      </div>
    </section>
  );
}
