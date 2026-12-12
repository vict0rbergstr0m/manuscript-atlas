"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import type { MapModel } from "../map-data";
import { PanelIcon } from "./icons";

/** One slim row above the map: the chapter, the chapters to go to, the level of the map and how saving goes. */
export function TopBar({ frames, index, onChapter, city, worldHref, openCityHref, panelOpen, onPanel, children }: {
  frames: MapModel["frames"]; index: number; onChapter: (id: string) => void;
  /** The city being shown, with the address of the world map to go back to. */
  city?: string; worldHref: string;
  /** The city map of the selected place, when it has one. */
  openCityHref?: string;
  panelOpen: boolean; onPanel: () => void;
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
          <Link href={worldHref}>World map</Link> <span aria-hidden="true">›</span> <b>{city}</b>
        </nav>
      )}
      {openCityHref && <Link className="map-control" data-primary href={openCityHref}>Open city map</Link>}
      <div className="map-topbar-end">
        {children}
        <button type="button" className="map-control map-panel-toggle" title={panelOpen ? "Hide panel" : "Show panel"} aria-label={panelOpen ? "Hide panel" : "Show panel"} aria-expanded={panelOpen} aria-controls="map-panel" onClick={onPanel}><PanelIcon /></button>
      </div>
    </div>
  );
}
