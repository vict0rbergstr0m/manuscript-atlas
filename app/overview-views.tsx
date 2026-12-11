"use client";

import { useState, type ReactNode } from "react";
import { CharacterNetwork } from "./character-network-view";
import type { FileEditor } from "./map-data";
import { PlotTimeline } from "./plot-timeline";
import type { TimelineModel } from "./timeline-data";

export function OverviewViews({ timeline, plotEditor, noteError, initialChapter, children }: {
  timeline: TimelineModel;
  plotEditor?: FileEditor;
  noteError?: string;
  initialChapter?: string;
  children: ReactNode;
}) {
  const [chapterId, setChapter] = useState(initialChapter ?? timeline.chapters[0]?.id);

  return (
    <>
      <section className="timeline-section" aria-labelledby="chapters-heading">
        <h2 className="timeline-heading" id="chapters-heading">{timeline.lanes.length ? "Plotline timeline" : "Chapter timeline"}</h2>
        {noteError && <p className="error">{noteError}</p>}
        <PlotTimeline model={timeline} editor={plotEditor} showNotes={!noteError} chapterId={chapterId} onChapterChange={setChapter} />
      </section>
      <CharacterNetwork chapterId={chapterId} onChapterChange={setChapter} />
      {children}
    </>
  );
}
