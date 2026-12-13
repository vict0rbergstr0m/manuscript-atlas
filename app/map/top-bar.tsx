"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import type { MapModel } from "../map-data";
import { PanelIcon, RedoIcon, UndoIcon } from "./icons";
import { Shortcuts } from "./shortcuts";

/** One slim row above the map: the chapter, the chapters to go to, the level of the map and how saving goes. */
export function TopBar({ frames, index, onChapter, city, worldHref, openCity, panelOpen, onPanel, editing, undo, redo, onUndo, onRedo, busy, helpOpen, onHelp, children }: {
  frames: MapModel["frames"]; index: number; onChapter: (id: string) => void;
  /** The city being shown, with the address of the world map to go back to. */
  city?: string; worldHref: string;
  /** On the world map: the city around the selection, with the address that opens it. */
  openCity?: { name: string; href: string };
  panelOpen: boolean; onPanel: () => void;
  /** The map can be edited: undo and redo, naming what they would take back or do again. */
  editing: boolean; undo?: string; redo?: string; onUndo: () => void; onRedo: () => void; busy: boolean;
  helpOpen: boolean; onHelp: (open: boolean) => void;
  /** The save status. */
  children?: ReactNode;
}) {
  const frame = frames[index];
  const strip = useRef<HTMLElement>(null);
  // The strip scrolls by itself, so the page keeps still.
  useEffect(() => {
    const element = strip.current, current = element?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (element && current) element.scrollLeft = current.offsetLeft - (element.clientWidth - current.offsetWidth) / 2;
  }, [index]);

  return (
    <div className="map-topbar">
      {frame && <>
        <div className="map-topbar-title">
          <h2>Chapter {frame.number} · {frame.title}</h2>
          {frame.settings.length > 0 && <span className="muted">{frame.settings.join(" · ")}</span>}
        </div>
        <div className="map-chapters">
          <button type="button" className="map-control" aria-label="Previous chapter" disabled={index === 0} onClick={() => onChapter(frames[index - 1].id)}>◀</button>
          <nav className="map-chapter-strip" aria-label="Map chapters" ref={strip}>
            {frames.map((chapter) => (
              <button type="button" key={chapter.id} className="map-control" aria-pressed={chapter.id === frame.id}
                aria-label={`Chapter ${chapter.number}`} onClick={() => onChapter(chapter.id)}>{chapter.number}</button>
            ))}
          </nav>
          <button type="button" className="map-control" aria-label="Next chapter" disabled={index === frames.length - 1} onClick={() => onChapter(frames[index + 1].id)}>▶</button>
        </div>
      </>}
      {city && (
        <nav className="map-crumbs" aria-label="Map level">
          <Link className="map-control" href={worldHref}>← World map</Link> <b>{city}</b>
        </nav>
      )}
      {!city && openCity && (
        <nav className="map-crumbs" aria-label="Map level">
          <Link className="map-control map-open-city" href={openCity.href} title={`Open the map of ${openCity.name} (O)`}>Open {openCity.name} ›</Link>
        </nav>
      )}
      <div className="map-topbar-end">
        {children}
        {editing && (
          <div className="map-undo" role="group" aria-label="Undo and redo">
            <button type="button" className="map-control" disabled={busy || !undo} title={undo ? `Undo ${undo} (Ctrl+Z)` : "Nothing to undo"} aria-label={undo ? `Undo ${undo}` : "Undo"} onClick={onUndo}><UndoIcon /></button>
            <button type="button" className="map-control" disabled={busy || !redo} title={redo ? `Redo ${redo} (Ctrl+Shift+Z)` : "Nothing to redo"} aria-label={redo ? `Redo ${redo}` : "Redo"} onClick={onRedo}><RedoIcon /></button>
          </div>
        )}
        <Shortcuts editing={editing} open={helpOpen} onOpen={onHelp} />
        <button type="button" className="map-control map-panel-toggle" title={panelOpen ? "Hide panel" : "Show panel"} aria-label={panelOpen ? "Hide panel" : "Show panel"} aria-expanded={panelOpen} aria-controls="map-panel" onClick={onPanel}><PanelIcon /></button>
      </div>
    </div>
  );
}
