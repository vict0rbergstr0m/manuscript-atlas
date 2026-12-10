"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import type { TimelineModel } from "./timeline-data";

const beatLabels = { start: "Start", development: "Development", turn: "Turn", resolution: "Resolution" };
const wordCountFormat = new Intl.NumberFormat("en");
const laneColors = ["#285447", "#76513e", "#425a83", "#755077", "#775c27", "#37626c"];

type Selection =
  | { kind: "chapter"; id: string }
  | { kind: "beat"; plotId: string; sceneId: string }
  | { kind: "connection"; index: number }
  | { kind: "plot"; id: string };

type Chapter = TimelineModel["chapters"][number];
type Lane = TimelineModel["lanes"][number];
type Connection = TimelineModel["connections"][number];

function laneColor(index: number) {
  return { "--track-color": laneColors[index % laneColors.length] } as CSSProperties;
}

function readLocation(scene: { chapter: number; number: number }) {
  return `Ch. ${scene.chapter}, Sc. ${scene.number}`;
}

function connectionTitle(connection: Connection) {
  const title = (id: string) => connection.participants.find((lane) => lane.id === id)!.title;
  return connection.kind === "merge"
    ? `${title(connection.sourcePlotId)} merges into ${title(connection.targetPlotId)}`
    : `Crossover · ${connection.participants.map((lane) => lane.title).join(" + ")}`;
}

function SceneLink({ scene }: { scene: { id: string; title: string; chapter: number; number: number } }) {
  return <Link href={`/scenes/${scene.id}`}>{readLocation(scene)} · {scene.title}</Link>;
}

function ChapterDetail({ chapter, showNotes }: { chapter: Chapter; showNotes: boolean }) {
  return (
    <>
      <p className="eyebrow">Chapter {chapter.number}</p>
      <h3>{chapter.title}</h3>
      <p className="timeline-summary">{chapter.summary}</p>
      <dl className="timeline-meta">
        {chapter.actTitle && <div><dt>Act</dt><dd>{chapter.actTitle}</dd></div>}
        {chapter.pov.length > 0 && <div><dt>POV</dt><dd>{chapter.pov.join(", ")}</dd></div>}
        <div><dt>Scenes</dt><dd>{chapter.scenes.length}</dd></div>
        {chapter.wordCount != null && <div><dt>Words</dt><dd>{wordCountFormat.format(chapter.wordCount)}</dd></div>}
        {showNotes && <div><dt>Unresolved notes</dt><dd>{chapter.totalNotes}</dd></div>}
      </dl>
      {chapter.scenes.length > 0 && (
        <ol className="timeline-scenes" role="list" aria-label={`Scenes in ${chapter.title}`}>
          {chapter.scenes.map((scene) => (
            <li key={scene.id}>
              <span className="timeline-scene-number" aria-hidden="true">{scene.number}.</span>
              <Link href={`/scenes/${scene.id}`}>{scene.title}</Link>
              {scene.notes > 0 && (
                <Link className="timeline-note-link" href={`/scenes/${scene.id}#notes-heading`} aria-label={`${scene.notes} unresolved ${scene.notes === 1 ? "note" : "notes"} for ${scene.title}`}>
                  {scene.notes} {scene.notes === 1 ? "note" : "notes"}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="timeline-links">
        <Link className="timeline-chapter-link" href={`/chapters/${chapter.id}`}>Open chapter <span aria-hidden="true">→</span></Link>
        <Link href={`/chapters/${chapter.id}#notes-heading`}>Chapter notes{chapter.chapterNotes > 0 && ` (${chapter.chapterNotes})`}</Link>
      </div>
    </>
  );
}

function PlotDetail({ lane, connections }: { lane: Lane; connections: Connection[] }) {
  const related = connections.filter((connection) => connection.participants.some(({ id }) => id === lane.id))
    .sort((a, b) => a.x - b.x);
  const merger = related.find((connection) => connection.kind === "merge" && connection.sourcePlotId === lane.id);
  const status = merger?.kind === "merge"
    ? `Merged into ${merger.participants.find((plot) => plot.id === merger.targetPlotId)!.title}`
    : lane.beats.at(-1)?.kind === "resolution" ? "Resolved" : "Open";

  return (
    <>
      <p className="eyebrow">Plotline · {status}</p>
      <h3>{lane.title}</h3>
      <ol className="entry-list timeline-beat-list">
        {lane.beats.map((beat) => (
          <li key={beat.sceneId}>
            <p className="eyebrow">{beatLabels[beat.kind]}</p>
            <SceneLink scene={beat.scene} />
            <p>{beat.summary}</p>
          </li>
        ))}
      </ol>
      {related.length > 0 && (
        <>
          <h4>Connections</h4>
          <ul className="entry-list">
            {related.map((connection) => (
              <li key={connection.index}>
                <p>{connectionTitle(connection)}</p>
                <SceneLink scene={connection.scene} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function SelectionDetail({ model, selection, showNotes }: { model: TimelineModel; selection: Selection | undefined; showNotes: boolean }) {
  if (selection?.kind === "connection") {
    const connection = model.connections[selection.index];
    if (connection) {
      return <>
        <p className="eyebrow">{connection.kind === "merge" ? "Merge" : "Crossover"}</p>
        <h3>{connectionTitle(connection)}</h3>
        <p className="timeline-summary">{connection.summary}</p>
        <p className="timeline-links"><SceneLink scene={connection.scene} /></p>
      </>;
    }
  }
  if (selection?.kind === "plot" || selection?.kind === "beat") {
    const lane = model.lanes.find(({ id }) => id === (selection.kind === "plot" ? selection.id : selection.plotId));
    if (lane && selection.kind === "plot") return <PlotDetail lane={lane} connections={model.connections} />;
    if (lane && selection.kind === "beat") {
      const beat = lane.beats.find(({ sceneId }) => sceneId === selection.sceneId);
      if (beat) return <>
        <p className="eyebrow">{beatLabels[beat.kind]} · {lane.title}</p>
        <h3>{beat.scene.title}</h3>
        <p className="timeline-summary">{beat.summary}</p>
        <p className="timeline-links"><SceneLink scene={beat.scene} /></p>
      </>;
    }
  }
  const chapter = model.chapters.find(({ id }) => selection?.kind === "chapter" && selection.id === id) ?? model.chapters[0];
  return <ChapterDetail chapter={chapter} showNotes={showNotes} />;
}

export function PlotTimeline({ model, showNotes, chapterId, onChapterChange }: {
  model: TimelineModel;
  showNotes: boolean;
  chapterId?: string;
  onChapterChange: (id: string) => void;
}) {
  const [selection, select] = useState<Selection | undefined>(chapterId ? { kind: "chapter", id: chapterId } : undefined);
  const [focusedPlot, focusPlot] = useState<string>();
  const { chapters, acts, lanes, connections, laneHeight, width } = model;
  if (chapters.length === 0) return <p className="muted">No chapters yet.</p>;

  const actStarts = new Set(acts.map(({ firstChapter }) => firstChapter));
  const columns = chapters.map((chapter) => `${chapter.width}px`).join(" ");
  const boardStyle = { "--lane-height": `${laneHeight}px` } as CSSProperties;

  return (
    <>
      <div className="plot-board" style={boardStyle}>
        <div className="plot-scroll" role="region" aria-label="Scrollable chapter and plotline timeline" tabIndex={0}>
          <div className="plot-labels">
            {acts.length > 0 && <div className="plot-acts-label">Acts</div>}
            <div className="plot-order">Reading order <span aria-hidden="true">→</span></div>
            {lanes.map((lane) => (
              <div className="plot-label-row" key={lane.id}>
                <button type="button" className="plot-lane-label" style={laneColor(lane.index)}
                  aria-pressed={focusedPlot === lane.id} aria-controls="timeline-selection"
                  onClick={() => {
                    focusPlot(focusedPlot === lane.id ? undefined : lane.id);
                    select({ kind: "plot", id: lane.id });
                  }}>
                  <span className="plot-swatch" aria-hidden="true" />
                  <span>{lane.title}</span>
                </button>
              </div>
            ))}
          </div>
          <div className="plot-canvas" style={{ width }}>
            {acts.length > 0 && (
              <div className="plot-acts" style={{ gridTemplateColumns: columns }} role="group" aria-label="Acts in reading order">
                {acts.map((act) => (
                  <div className="plot-act" key={act.id} style={{ gridColumn: `${act.firstChapter} / ${act.lastChapter + 1}` }}>
                    <span className="plot-act-title" title={act.title}>{act.title}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="plot-chapters" style={{ gridTemplateColumns: columns }}>
              {chapters.map((chapter) => (
                <button type="button" className="plot-chapter" key={chapter.id} aria-controls="timeline-selection"
                  data-act-start={actStarts.has(chapter.number) || undefined}
                  aria-pressed={chapterId === chapter.id}
                  onClick={() => {
                    select({ kind: "chapter", id: chapter.id });
                    onChapterChange(chapter.id);
                  }}>
                  <span className="plot-chapter-number">Chapter {chapter.number}</span>
                  <span className="plot-chapter-title">{chapter.title}</span>
                </button>
              ))}
            </div>
            {lanes.length > 0 && (
              <div className="plot-tracks" style={{ height: lanes.length * laneHeight }}>
                <div className="plot-guides" style={{ gridTemplateColumns: columns }} aria-hidden="true">
                  {chapters.map((chapter) => <span key={chapter.id} data-act-start={actStarts.has(chapter.number) || undefined} />)}
                </div>
                {lanes.map((lane) => (
                  <div key={lane.id} className="plot-track" style={laneColor(lane.index)} data-muted={Boolean(focusedPlot && focusedPlot !== lane.id)}>
                    {lane.beats.slice(1).map((beat, index) => {
                      const previous = lane.beats[index];
                      return <span key={beat.sceneId} aria-hidden="true" className="plot-segment"
                        data-gap={beat.scene.chapter - previous.scene.chapter > 1}
                        style={{ left: previous.scene.x, top: lane.y, width: beat.scene.x - previous.scene.x }} />;
                    })}
                    {lane.openEnd !== undefined && <span className="plot-continuation" aria-hidden="true" style={{ left: lane.openEnd, top: lane.y }} />}
                    {lane.beats.map((beat) => (
                      <button type="button" className="plot-beat" data-kind={beat.kind} key={beat.sceneId}
                        style={{ left: beat.scene.x, top: lane.y }} aria-controls="timeline-selection"
                        aria-label={`${beatLabels[beat.kind]} · ${lane.title} · ${readLocation(beat.scene)} · ${beat.scene.title}`}
                        title={`${beatLabels[beat.kind]} · ${beat.scene.title}`}
                        aria-pressed={selection?.kind === "beat" && selection.plotId === lane.id && selection.sceneId === beat.sceneId}
                        onClick={() => {
                          select({ kind: "beat", plotId: lane.id, sceneId: beat.sceneId });
                          onChapterChange(chapters[beat.scene.chapter - 1].id);
                        }}>
                        <span aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                ))}
                {connections.map((connection) => (
                  <div key={connection.index} className="plot-connection" data-kind={connection.kind}
                    data-muted={Boolean(focusedPlot && !connection.participants.some((lane) => lane.id === focusedPlot))}>
                    <span className="plot-join" aria-hidden="true"
                      style={{ left: connection.x, top: connection.top, height: connection.bottom - connection.top }} />
                    {connection.participants.map((lane) => (
                      <span key={lane.id} className="plot-join-leg" aria-hidden="true"
                        data-target={lane.y === connection.targetY}
                        data-direction={lane.y === connection.bottom ? "down" : "up"}
                        style={{ ...laneColor(lane.index), left: connection.scene.x, top: lane.y, width: connection.x - connection.scene.x }} />
                    ))}
                    <button type="button" className="plot-junction" style={{ left: connection.x, top: connection.top + laneHeight / 2 }}
                      aria-controls="timeline-selection" aria-pressed={selection?.kind === "connection" && selection.index === connection.index}
                      aria-label={`${connectionTitle(connection)} · ${readLocation(connection.scene)}`}
                      title={connectionTitle(connection)}
                      onClick={() => {
                        select({ kind: "connection", index: connection.index });
                        onChapterChange(chapters[connection.scene.chapter - 1].id);
                      }}>
                      <span aria-hidden="true">{connection.kind === "merge" ? "↳" : "+"}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {lanes.length > 0 && (
          <ul className="plot-key" role="list" aria-label="Timeline legend">
            <li><span className="plot-key-start" aria-hidden="true" /> Start</li>
            <li><span className="plot-key-gap" aria-hidden="true" /> Gap between beats</li>
            {lanes.some(({ openEnd }) => openEnd !== undefined) && <li><span aria-hidden="true">→</span> Open plot</li>}
            {connections.some(({ kind }) => kind === "crossover") && <li><span aria-hidden="true">+</span> Crossover</li>}
            {connections.some(({ kind }) => kind === "merge") && <li><span aria-hidden="true">↳</span> Merge</li>}
          </ul>
        )}
      </div>
      <section id="timeline-selection" className="panel timeline-detail" aria-label="Timeline details" aria-live="polite">
        <SelectionDetail model={model} selection={selection} showNotes={showNotes} />
      </section>
    </>
  );
}
