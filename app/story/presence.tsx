"use client";

import Link from "next/link";
import { useState } from "react";
import type { Look } from "../../lib/character-colors";
import { at, ChapterAxis, Track } from "../ui/axis";
import { Avatar } from "../ui/avatar";

export type PresenceRow = {
  id: string;
  name: string;
  /** The name without the title, for initials. */
  given: string;
  look: Look;
  chapters: { number: number; title: string; here?: boolean }[];
  appearances: number;
  longest: number;
  away: string;
};

const sorts = { gap: "Longest gap", appearances: "Most appearances" };

export function Presence({ chapters, rows, orders }: {
  chapters: { title: string }[];
  rows: PresenceRow[];
  orders: Record<keyof typeof sorts, string[]>;
}) {
  const [sort, setSort] = useState<keyof typeof sorts>("gap");
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (
    <>
      <div className="story-controls">
        <div className="story-switch" role="group" aria-label="Sort characters by">
          {(Object.keys(sorts) as (keyof typeof sorts)[]).map((key) => (
            <button key={key} type="button" aria-pressed={sort === key} onClick={() => setSort(key)}>{sorts[key]}</button>
          ))}
        </div>
        <ul className="story-key" aria-label="Key">
          <li><i className="cell" data-here="yes" />On the page</li>
          <li><i className="cell" data-here="no" />Away</li>
          <li><i className="cell" data-here="unknown" />Chapter not analyzed</li>
        </ul>
      </div>
      <div className="rows presence">
        <div className="row-head">
          <span>Character</span>
          <ChapterAxis chapters={chapters} />
          <span>Chapters · longest gap</span>
        </div>
        <ul>
          {orders[sort].map((id) => {
            const row = byId.get(id)!;
            return (
              <li key={id} className="row-line">
                <Link className="row-label" href={`/characters/${id}`} prefetch={false}>
                  <Avatar look={row.look} name={row.given} /> {row.name}
                </Link>
                <Track count={chapters.length}
                  label={`${row.name} appears in ${row.chapters.filter(({ here }) => here).map(({ number }) => `chapter ${number}`).join(", ")}`}>
                  {row.chapters.map((chapter) => {
                    const here = chapter.here === undefined ? "unknown" : chapter.here ? "yes" : "no";
                    return <i key={chapter.number} className="cell" data-here={here} style={at(chapter.number)}
                      data-tip={`${row.name}\nChapter ${chapter.number}: ${chapter.title}\n${{ yes: "On the page", no: "Not on the page", unknown: "Not analyzed" }[here]}`} />;
                  })}
                </Track>
                <span className="row-meta">
                  <b>{row.appearances} · {row.longest}</b> {row.away}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
