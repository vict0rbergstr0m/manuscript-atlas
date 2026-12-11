"use client";

import { useState } from "react";

export type ContentsSection = { id: string; label: string; count: number; entries?: { id: string; label: string }[] };

/** Beside the text on a wide screen; on a narrow one, a button that opens the list above it. */
export function Contents({ sections }: { sections: ContentsSection[] }) {
  const [open, setOpen] = useState(false);
  return (
    <nav className="bible-contents" aria-label="Contents" data-open={open || undefined}>
      <button type="button" className="manuscript-secondary" aria-expanded={open} onClick={() => setOpen(!open)}>Contents</button>
      <ol onClick={(event) => { if ((event.target as Element).closest("a")) setOpen(false); }}>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>{section.label}<span className="tab-count">{section.count}</span></a>
            {section.entries && (
              <details>
                <summary>List them</summary>
                <ul>{section.entries.map(({ id, label }) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}</ul>
              </details>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
