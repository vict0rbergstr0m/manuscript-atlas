"use client";

import { useState, type ReactNode } from "react";
import { CharacterMap } from "./character-map";
import { CharacterNetwork } from "./character-network-view";
import type { FileEditor, MapEditor, MapModel } from "./map-data";
import { PlotTimeline } from "./plot-timeline";
import type { TimelineModel } from "./timeline-data";

export function OverviewViews({ timeline, map, mapEditor, plotEditor, noteError, initialView, initialChapter, highlightedPlace, children }: {
  timeline: TimelineModel;
  map: MapModel;
  mapEditor?: MapEditor;
  plotEditor?: FileEditor;
  noteError?: string;
  initialView: "timeline" | "map" | "network";
  initialChapter?: string;
  highlightedPlace?: string;
  children: ReactNode;
}) {
  const [chapterId, setChapter] = useState(initialChapter ?? timeline.chapters[0]?.id);
  const [view, setView] = useState(initialView);

  return (
    <>
      <div className="overview-view-controls" role="group" aria-label="Manuscript overview">
        <button type="button" className="map-control" aria-pressed={view === "timeline"} onClick={() => setView("timeline")}>Timeline</button>
        <button type="button" className="map-control" aria-pressed={view === "map"} onClick={() => setView("map")}>Map</button>
        <button type="button" className="map-control" aria-pressed={view === "network"} onClick={() => setView("network")}>Character Network</button>
      </div>
      {view === "timeline" && (
        <>
          <section className="timeline-section" aria-labelledby="chapters-heading">
            <h2 className="timeline-heading" id="chapters-heading">{timeline.lanes.length ? "Plotline timeline" : "Chapter timeline"}</h2>
            {noteError && <p className="error">{noteError}</p>}
            <PlotTimeline model={timeline} editor={plotEditor} showNotes={!noteError} chapterId={chapterId} onChapterChange={setChapter} />
          </section>
          {children}
        </>
      )}
      {view === "network" && <CharacterNetwork chapterId={chapterId} onChapterChange={setChapter} />}
      <div hidden={view !== "map"}>
        <CharacterMap model={map} editor={mapEditor} chapterId={chapterId} highlightedPlace={highlightedPlace} onChapterChange={setChapter} />
      </div>
    </>
  );
}
