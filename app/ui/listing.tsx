"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

export type ListingItem = {
  key: string;
  /** What the search box looks through. */
  words: string[];
  /** The value of each filter, by its parameter name. */
  facets?: Record<string, string>;
  /** What each order sorts by, by its key. */
  order: Record<string, string | number>;
  node: React.ReactNode;
};
export type Facet = { name: string; label: string; all: string; options: { value: string; label: string }[] };
/** The first order has an empty key and keeps the items as given. */
export type Order = { key: string; label: string; descending?: boolean };

const normal = (value: string) => value.normalize("NFC").trim().toLowerCase();

/**
 * A list that is searched, filtered and sorted as you choose. The choices live in the URL, so a link,
 * a reload or an edit keeps them; other parameters are left as they are.
 */
export function Listing({ items, search, facets = [], orders, empty, noMatch, head, aside, className, itemClassName }: {
  items: ListingItem[];
  search: string;
  facets?: Facet[];
  orders: Order[];
  empty: string;
  noMatch: string;
  /** Shown above the list, such as column titles. */
  head?: React.ReactNode;
  /** Shown at the end of the controls, such as a key. */
  aside?: React.ReactNode;
  className?: string;
  itemClassName?: string;
}) {
  const params = useSearchParams();
  const form = useRef<HTMLFormElement>(null);
  const chosen = (facet: Facet) => {
    const value = params.get(facet.name);
    return facet.options.some((option) => option.value === value) ? value! : "";
  };
  const query = normal(params.get("q") ?? "");
  const order = orders.find(({ key }) => key === params.get("sort")) ?? orders[0];

  const shown = items.filter((item) => (!query || item.words.some((word) => normal(word).includes(query)))
    && facets.every((facet) => !chosen(facet) || item.facets?.[facet.name] === chosen(facet)));
  if (order.key) {
    shown.sort((a, b) => {
      const [x, y] = [a.order[order.key], b.order[order.key]];
      const result = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return order.descending ? -result : result;
    });
  }

  function choose(name: string, value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    window.history.replaceState(null, "", `${window.location.pathname}${next.size ? `?${next}` : ""}${window.location.hash}`);
  }

  // The fields keep what you type; this follows a link or the back button to other choices.
  const address = params.toString();
  useEffect(() => {
    for (const field of Array.from(form.current?.elements ?? [])) {
      if ((field instanceof HTMLInputElement || field instanceof HTMLSelectElement) && field.name && field !== document.activeElement) {
        field.value = new URLSearchParams(address).get(field.name) ?? "";
      }
    }
  }, [address]);

  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <>
      <form ref={form} className="listing-tools" role="search" onSubmit={(event) => event.preventDefault()}>
        <label>{search}
          <input type="search" name="q" defaultValue={params.get("q") ?? ""} autoComplete="off"
            onChange={(event) => choose("q", event.currentTarget.value)} />
        </label>
        {facets.map((facet) => (
          <label key={facet.name}>{facet.label}
            <select name={facet.name} defaultValue={chosen(facet)} onChange={(event) => choose(facet.name, event.currentTarget.value)}>
              <option value="">{facet.all}</option>
              {facet.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        ))}
        <div className="story-switch" role="group" aria-label="Sort by">
          {orders.map((entry) => (
            <button key={entry.key} type="button" aria-pressed={entry === order} onClick={() => choose("sort", entry.key)}>{entry.label}</button>
          ))}
        </div>
        <p className="muted small" role="status">{shown.length === items.length ? `${items.length} in all` : `${shown.length} of ${items.length}`}</p>
        {aside}
      </form>
      {!shown.length ? <p className="muted">{noMatch}</p> : (
        <div className={className}>
          {head}
          <ul role="list">{shown.map((item) => <li key={item.key} className={itemClassName}>{item.node}</li>)}</ul>
        </div>
      )}
    </>
  );
}
