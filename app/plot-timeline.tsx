"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { ChapterAppearancesPanel } from "./chapter-appearances";
import type { FileEditor } from "./map-data";
import { PlotOrganizer } from "./plot-organizer";
import { ReadingAxis, ReadingChart, readingMetrics, ReadingSummary, type ReadingMetric } from "./reading-experience";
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
      <ReadingSummary chapter={chapter} />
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
      <p className="small"><Link href={`/plots/${lane.id}`}>Open plotline</Link></p>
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

const groupHeight = 38;

type PlotRow =
  | { kind: "group"; key: string; title: string; count: number; expanded: boolean; y: number }
  | { kind: "lane"; lane: Lane; y: number };

function organizeRows(lanes: Lane[], laneHeight: number, characters: string[], open: Record<string, boolean>) {
  const matching = lanes.filter((lane) => characters.every((id) => lane.characterIds.includes(id)));
  if (!lanes.some(({ category }) => category)) {
    const rows: PlotRow[] = matching.map((lane, index) => ({ kind: "lane", lane, y: (index + 0.5) * laneHeight }));
    return { rows, height: rows.length * laneHeight, grouped: false };
  }

  const groups = new Map<string, { title: string; lanes: Lane[] }>();
  for (const lane of matching) {
    const key = lane.category ? `category:${lane.category.toLowerCase()}` : "uncategorized";
    const group = groups.get(key) ?? { title: lane.category ?? "Uncategorized", lanes: [] };
    group.lanes.push(lane);
    groups.set(key, group);
  }
  const uncategorized = groups.get("uncategorized");
  if (uncategorized) {
    groups.delete("uncategorized");
    groups.set("uncategorized", uncategorized);
  }

  const rows: PlotRow[] = [];
  let height = 0;
  let index = 0;
  for (const [key, group] of groups) {
    const expansionKey = characters.length ? `filtered:${key}` : key;
    const expanded = open[expansionKey] ?? (characters.length > 0 || index === 0);
    rows.push({ kind: "group", key: expansionKey, title: group.title, count: group.lanes.length, expanded, y: height });
    height += groupHeight;
    if (expanded) {
      for (const lane of group.lanes) {
        rows.push({ kind: "lane", lane, y: height + laneHeight / 2 });
        height += laneHeight;
      }
    }
    index++;
  }

  return { rows, height, grouped: true };
}

export function PlotTimeline({ model, editor, showNotes, chapterId, onChapterChange }: {
  model: TimelineModel;
  editor?: FileEditor;
  showNotes: boolean;
  chapterId?: string;
  onChapterChange: (id: string) => void;
}) {
  const [detail, setDetail] = useState<{ chapterId?: string; selection: Exclude<Selection, { kind: "chapter" }> }>();
  const [focusedPlot, focusPlot] = useState<string>();
  const [characterIds, setCharacterIds] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [hiddenMetrics, setHiddenMetrics] = useState<ReadingMetric[]>([]);
  if (detail && detail.chapterId !== chapterId) setDetail(undefined);
  const selection = detail?.chapterId === chapterId && detail ? detail.selection
    : chapterId ? { kind: "chapter" as const, id: chapterId } : undefined;
  const { chapters, acts, lanes, connections, laneHeight, width } = model;
  if (chapters.length === 0) return <p className="muted">No chapters yet.</p>;
  const selectedChapter = chapters.find(({ id }) => id === chapterId) ?? chapters[0];

  const actStarts = new Set(acts.map(({ firstChapter }) => firstChapter));
  const columns = chapters.map((chapter) => `${chapter.width}px`).join(" ");
  const boardStyle = { "--lane-height": `${laneHeight}px`, "--plot-group-height": `${groupHeight}px` } as CSSProperties;
  const { rows, height, grouped } = organizeRows(lanes, laneHeight, characterIds, open);
  const laneRows = rows.filter((row) => row.kind === "lane");
  const centers = new Map(laneRows.map(({ lane, y }) => [lane.id, y]));
  const focus = focusedPlot && centers.has(focusedPlot) ? focusedPlot : undefined;
  const visibleConnections = connections.filter(({ participants }) => participants.every(({ id }) => centers.has(id)));
  const tagged = new Set(lanes.flatMap((lane) => lane.characterIds));
  const filterCharacters = model.characters.filter(({ id }) => tagged.has(id));
  const hasScores = chapters.some(({ readingExperience }) => readingExperience?.tension || readingExperience?.pace);
  const showingScores = hasScores && hiddenMetrics.length < readingMetrics.length;

  function chooseChapter(id: string) {
    setDetail(undefined);
    onChapterChange(id);
  }

  return (
    <>
      {editor && <p className="small"><Link href="/plots">All plotlines, and add one</Link></p>}
      {(filterCharacters.length > 0 || (editor && lanes.length > 0)) && (
        <div className="plot-tools">
          {filterCharacters.length > 0 && (
            <details className="plot-filter">
              <summary>Filter by character{characterIds.length > 0 && ` (${characterIds.length})`}</summary>
              <div className="plot-character-options">
                {filterCharacters.map(({ id, name }) => (
                  <label key={id}><input type="checkbox" checked={characterIds.includes(id)}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setCharacterIds((previous) => checked ? [...previous, id] : previous.filter((entry) => entry !== id));
                    }} /> {name}</label>
                ))}
              </div>
              {characterIds.length > 0 && <button className="map-control" type="button" onClick={() => setCharacterIds([])}>Clear character filter</button>}
            </details>
          )}
          {editor && lanes.length > 0 && <PlotOrganizer lanes={lanes} characters={model.characters} editor={editor} />}
        </div>
      )}
      <div className="reading-chart-heading">
        <h3>Tension and pace</h3>
        {hasScores ? <div role="group" aria-label="Reading estimate lines">
          {readingMetrics.map(({ key, label }) => <label key={key} data-metric={key}>
            <input type="checkbox" checked={!hiddenMetrics.includes(key)} onChange={(event) => {
              const checked = event.currentTarget.checked;
              setHiddenMetrics((previous) => checked ? previous.filter((item) => item !== key) : [...previous, key]);
            }} />
            <span className="reading-swatch" aria-hidden="true" />{label}
          </label>)}
          <p className="muted">AI estimates · 1–5</p>
        </div> : <p className="muted">No chapter estimates yet.</p>}
      </div>
      <div className="plot-board" style={boardStyle}>
        <div className="plot-scroll" role="region" aria-label="Scrollable chapter and plotline timeline" tabIndex={0}>
          <div className="plot-labels">
            {showingScores && <ReadingAxis />}
            {acts.length > 0 && <div className="plot-acts-label">Acts</div>}
            <div className="plot-order">Reading order <span aria-hidden="true">→</span></div>
            {rows.map((row) => row.kind === "group" ? (
              <div className="plot-group-label" key={row.key}>
                <button type="button" className="plot-lane-label" aria-expanded={row.expanded}
                  onClick={() => setOpen({ ...open, [row.key]: !row.expanded })}>
                  <span aria-hidden="true">{row.expanded ? "▾" : "▸"}</span>
                  <span>{row.title} ({row.count})</span>
                </button>
              </div>
            ) : (
              <div className="plot-label-row" key={row.lane.id}>
                <button type="button" className="plot-lane-label" style={laneColor(row.lane.index)}
                  aria-pressed={focus === row.lane.id} aria-controls="timeline-selection"
                  onClick={() => {
                    focusPlot(focus === row.lane.id ? undefined : row.lane.id);
                    setDetail({ chapterId, selection: { kind: "plot", id: row.lane.id } });
                  }}>
                  <span className="plot-swatch" aria-hidden="true" />
                  <span>{row.lane.title}</span>
                </button>
              </div>
            ))}
          </div>
          <div className="plot-canvas" style={{ width }}>
            {showingScores && <ReadingChart chapters={chapters} width={width} chapterId={chapterId} hidden={hiddenMetrics} select={chooseChapter} />}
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
                  onClick={() => chooseChapter(chapter.id)}>
                  <span className="plot-chapter-number">Chapter {chapter.number}</span>
                  <span className="plot-chapter-title">{chapter.title}</span>
                </button>
              ))}
            </div>
            {rows.length > 0 && (
              <div className="plot-tracks" data-grouped={grouped} style={{ height }}>
                <div className="plot-guides" style={{ gridTemplateColumns: columns }} aria-hidden="true">
                  {chapters.map((chapter) => <span key={chapter.id} data-act-start={actStarts.has(chapter.number) || undefined} />)}
                </div>
                {rows.map((row) => row.kind === "group" ? (
                  <span key={row.key} className="plot-group-track" aria-hidden="true" style={{ top: row.y }} />
                ) : <span key={row.lane.id} className="plot-lane-divider" aria-hidden="true" style={{ top: row.y + laneHeight / 2 }} />)}
                {laneRows.map(({ lane, y }) => (
                  <div key={lane.id} className="plot-track" style={laneColor(lane.index)} data-muted={Boolean(focus && focus !== lane.id)}>
                    {lane.beats.slice(1).map((beat, index) => {
                      const previous = lane.beats[index];
                      return <span key={beat.sceneId} aria-hidden="true" className="plot-segment"
                        data-gap={beat.scene.chapter - previous.scene.chapter > 1}
                        style={{ left: previous.scene.x, top: y, width: beat.scene.x - previous.scene.x }} />;
                    })}
                    {lane.openEnd !== undefined && <span className="plot-continuation" aria-hidden="true" style={{ left: lane.openEnd, top: y }} />}
                    {lane.beats.map((beat) => (
                      <button type="button" className="plot-beat" data-kind={beat.kind} key={beat.sceneId}
                        style={{ left: beat.scene.x, top: y }} aria-controls="timeline-selection"
                        aria-label={`${beatLabels[beat.kind]} · ${lane.title} · ${readLocation(beat.scene)} · ${beat.scene.title}`}
                        title={`${beatLabels[beat.kind]} · ${beat.scene.title}`}
                        aria-pressed={selection?.kind === "beat" && selection.plotId === lane.id && selection.sceneId === beat.sceneId}
                        onClick={() => {
                          const id = chapters[beat.scene.chapter - 1].id;
                          setDetail({ chapterId: id, selection: { kind: "beat", plotId: lane.id, sceneId: beat.sceneId } });
                          onChapterChange(id);
                        }}>
                        <span aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                ))}
                {visibleConnections.map((connection) => {
                  const participants = connection.participants.map((lane) => ({ ...lane, y: centers.get(lane.id)! }));
                  const top = Math.min(...participants.map(({ y }) => y));
                  const bottom = Math.max(...participants.map(({ y }) => y));
                  return (
                    <div key={connection.index} className="plot-connection" data-kind={connection.kind}
                      data-muted={Boolean(focus && !participants.some((lane) => lane.id === focus))}>
                      <span className="plot-join" aria-hidden="true"
                        style={{ left: connection.x, top, height: bottom - top }} />
                      {participants.map((lane) => (
                        <span key={lane.id} className="plot-join-leg" aria-hidden="true"
                          data-target={connection.kind === "merge" && lane.id === connection.targetPlotId}
                          data-direction={lane.y === bottom ? "down" : "up"}
                          style={{ ...laneColor(lane.index), left: connection.scene.x, top: lane.y, width: connection.x - connection.scene.x }} />
                      ))}
                      <button type="button" className="plot-junction" style={{ left: connection.x, top: top + laneHeight / 2 }}
                        aria-controls="timeline-selection" aria-pressed={selection?.kind === "connection" && selection.index === connection.index}
                        aria-label={`${connectionTitle(connection)} · ${readLocation(connection.scene)}`}
                        title={connectionTitle(connection)}
                        onClick={() => {
                          const id = chapters[connection.scene.chapter - 1].id;
                          setDetail({ chapterId: id, selection: { kind: "connection", index: connection.index } });
                          onChapterChange(id);
                        }}>
                        <span aria-hidden="true">{connection.kind === "merge" ? "↳" : "+"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        {rows.length === 0 && characterIds.length > 0 && <p className="plot-empty muted">No plotlines match the selected characters.</p>}
        {laneRows.length > 0 && (
          <ul className="plot-key" role="list" aria-label="Timeline legend">
            <li><span className="plot-key-start" aria-hidden="true" /> Start</li>
            <li><span className="plot-key-gap" aria-hidden="true" /> Gap between beats</li>
            {laneRows.some(({ lane }) => lane.openEnd !== undefined) && <li><span aria-hidden="true">→</span> Open plot</li>}
            {visibleConnections.some(({ kind }) => kind === "crossover") && <li><span aria-hidden="true">+</span> Crossover</li>}
            {visibleConnections.some(({ kind }) => kind === "merge") && <li><span aria-hidden="true">↳</span> Merge</li>}
          </ul>
        )}
      </div>
      <section id="timeline-selection" className="panel timeline-detail" aria-label="Timeline details" aria-live="polite">
        <SelectionDetail model={model} selection={selection} showNotes={showNotes} />
        <ChapterAppearancesPanel chapterId={selectedChapter.id} appearances={selectedChapter.appearances} />
      </section>
    </>
  );
}
