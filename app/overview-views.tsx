"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CharacterMap } from "./character-map";
import { CharacterNetwork } from "./character-network-view";
import type { FileEditor, MapEditor, MapModel } from "./map-data";
import { PlotTimeline } from "./plot-timeline";
import type { TimelineModel } from "./timeline-data";

export function OverviewViews({ timeline, map, mapEditor, plotEditor, noteError, showMap, initialChapter, highlightedPlace, children }: {
  timeline: TimelineModel;
  map: MapModel;
  mapEditor?: MapEditor;
  plotEditor?: FileEditor;
  noteError?: string;
  /** The address asks for the map. */
  showMap: boolean;
  initialChapter?: string;
  highlightedPlace?: string;
  children: ReactNode;
}) {
  const [chapterId, setChapter] = useState(initialChapter ?? timeline.chapters[0]?.id);

  useEffect(() => {
    if (!showMap && window.location.hash !== "#map") return;
    const frame = requestAnimationFrame(() => document.getElementById("map")?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [showMap]);

  return (
    <>
      <section className="timeline-section" aria-labelledby="chapters-heading">
        <h2 className="timeline-heading" id="chapters-heading">{timeline.lanes.length ? "Plotline timeline" : "Chapter timeline"}</h2>
        {noteError && <p className="error">{noteError}</p>}
        <PlotTimeline model={timeline} editor={plotEditor} showNotes={!noteError} chapterId={chapterId} onChapterChange={setChapter} />
      </section>
      <section className="map-section" id="map" aria-labelledby="map-heading">
        <h2 id="map-heading">Map</h2>
        <CharacterMap model={map} editor={mapEditor} chapterId={chapterId} highlightedPlace={highlightedPlace} onChapterChange={setChapter} />
      </section>
      <CharacterNetwork chapterId={chapterId} onChapterChange={setChapter} />
      {children}
    </>
  );
}
