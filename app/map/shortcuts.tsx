"use client";

import { useEffect, useRef } from "react";

const keys: { title: string; rows: [string, string][]; editing?: boolean }[] = [
  { title: "Tools", editing: true, rows: [["V", "Select"], ["B", "Box select"], ["R", "Road"], ["Esc", "Cancel placing or the road, then clear the selection"], ["Delete", "Remove the selected"]] },
  { title: "Undo", editing: true, rows: [["Ctrl/⌘ Z", "Undo"], ["Ctrl/⌘ Shift Z, Ctrl Y", "Redo"]] },
  { title: "View", rows: [["+ / −", "Zoom"], ["0", "Reset the view"], ["← ↑ ↓ →", "Pan"], ["/", "Search the places"], ["O", "Open the city around the selection"], ["Backspace", "From a city to the world map"]] },
];

/** A "?" button with the keys of the map, which work wherever the focus is except in a text field. */
export function Shortcuts({ editing, open, onOpen }: { editing: boolean; open: boolean; onOpen: (open: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) onOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onOpen(false); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [open, onOpen]);

  return (
    <div className="map-shortcuts" ref={box}>
      <button type="button" className="map-control map-help" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" aria-expanded={open} aria-controls="map-shortcuts" onClick={() => onOpen(!open)}>?</button>
      {open && (
        <div className="map-popover" id="map-shortcuts" role="group" aria-label="Keyboard shortcuts">
          {keys.filter((group) => editing || !group.editing).map(({ title, rows }) => (
            <section key={title}>
              <h3 className="eyebrow">{title}</h3>
              <dl>{rows.map(([key, what]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>)}</dl>
            </section>
          ))}
          <p className="muted small">Keys work wherever the focus is, except in a text field.</p>
        </div>
      )}
    </div>
  );
}
