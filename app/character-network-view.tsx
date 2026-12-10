"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { CharacterNetworkData } from "../lib/character-network";
import { chapterConnections, graphHeight, graphWidth, networkLayout, weight, type NetworkEdge, type Point } from "./character-network-layout";

type Person = CharacterNetworkData["characters"][number];
type Selection = { kind: "character" | "pair"; id: string };
const home = { x: 0, y: 0, zoom: 1 };

function NetworkCanvas({ characters, edges, selection, select }: {
  characters: Person[];
  edges: NetworkEdge[];
  selection?: Selection;
  select: (selection: Selection) => void;
}) {
  const layout = useMemo(() => networkLayout(characters, edges), [characters, edges]);
  const [offsets, setOffsets] = useState<Record<string, Point>>({});
  const [camera, setCamera] = useState(home);
  const drag = useRef<{ pointer: number; id?: string; start: Point; initial: Point; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const names = new Map(characters.map(({ id, name }) => [id, name]));
  const selectedPair = selection?.kind === "pair" ? edges.find(({ id }) => id === selection.id) : undefined;
  const focused = selection?.kind === "character" ? selection.id : undefined;
  const neighbors = new Set(selectedPair ? [selectedPair.a, selectedPair.b] : focused ? [focused] : []);
  if (focused) {
    for (const { a, b } of edges) {
      if (a === focused) neighbors.add(b);
      if (b === focused) neighbors.add(a);
    }
  }

  function position(id: string) {
    const { x, y } = layout.get(id)!;
    const offset = Object.hasOwn(offsets, id) ? offsets[id] : undefined;
    return { x: x + (offset?.x ?? 0), y: y + (offset?.y ?? 0) };
  }

  function pointerPoint(event: PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    return matrix ? point.matrixTransform(matrix.inverse()) : point;
  }

  function startDrag(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || drag.current) return;
    swallowClick.current = false;
    const target = event.target as SVGElement;
    if (target.closest("[data-network-edge]")) return;
    const id = target.closest<SVGGElement>("[data-network-node]")?.dataset.networkNode;
    const initial = id ? (Object.hasOwn(offsets, id) ? offsets[id] : { x: 0, y: 0 }) : camera;
    drag.current = { pointer: event.pointerId, id, start: pointerPoint(event), initial, moved: false };
    target.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const current = pointerPoint(event);
    const dx = current.x - gesture.start.x;
    const dy = current.y - gesture.start.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 6) return;
    gesture.moved = true;
    if (gesture.id) {
      setOffsets({ ...offsets, [gesture.id]: { x: gesture.initial.x + dx / camera.zoom, y: gesture.initial.y + dy / camera.zoom } });
    } else {
      setCamera({ ...camera, x: gesture.initial.x + dx, y: gesture.initial.y + dy });
    }
  }

  function finishDrag(event: PointerEvent<SVGSVGElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    swallowClick.current = drag.current.moved;
    drag.current = null;
  }

  function zoomBy(amount: number) {
    setCamera((previous) => ({ ...previous, zoom: Math.min(3, Math.max(0.75, previous.zoom + amount)) }));
  }

  return (
    <div className="network-canvas">
      <div className="map-board-tools" role="group" aria-label="Character graph controls">
        <button type="button" className="map-control" aria-label="Zoom out" disabled={camera.zoom <= 0.75} onClick={() => zoomBy(-0.25)}>−</button>
        <button type="button" className="map-control" aria-label="Zoom in" disabled={camera.zoom >= 3} onClick={() => zoomBy(0.25)}>+</button>
        <button type="button" className="map-control" onClick={() => { setCamera(home); setOffsets({}); }}>Reset graph</button>
      </div>
      <svg className="network-svg" viewBox={`0 0 ${graphWidth} ${graphHeight}`} role="group"
        aria-label="Character graph. Drag the background to pan or drag a character to move it. Use the arrow keys to pan." tabIndex={0}
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}
        onClickCapture={(event) => {
          if (swallowClick.current && event.detail > 0) event.stopPropagation();
          swallowClick.current = false;
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const direction = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key];
          if (!direction) return;
          event.preventDefault();
          setCamera(({ x, y, zoom }) => ({ x: x + direction[0], y: y + direction[1], zoom }));
        }}>
        <g transform={`translate(${graphWidth / 2 + camera.x} ${graphHeight / 2 + camera.y}) scale(${camera.zoom}) translate(${-graphWidth / 2} ${-graphHeight / 2})`}>
          {edges.map((edge) => {
            const { a, b, id, chapters } = edge;
            const from = position(a);
            const to = position(b);
            const active = selectedPair?.id === id || focused === a || focused === b;
            const count = chapters.length;
            const points = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
            return (
              <g key={id} className="network-edge" data-network-edge="" data-muted={Boolean(selection && !active)}
                data-active={active} onClick={() => select({ id, kind: "pair" })}>
                <title>{names.get(a)} and {names.get(b)} · {count} shared {count === 1 ? "chapter" : "chapters"}</title>
                <line {...points} strokeWidth={1.4 + 5.6 * weight(count)} />
                <line {...points} className="network-edge-target" strokeWidth={18} />
                {(active || (!selection && edges.length <= 9)) && (
                  <text x={(from.x + to.x) / 2} y={(from.y + to.y) / 2} dy=".35em" textAnchor="middle">{count}</text>
                )}
              </g>
            );
          })}
          {characters.map(({ id, name }) => {
            const { x, y } = position(id);
            const active = focused === id || selectedPair?.a === id || selectedPair?.b === id;
            return <g key={id} className="network-node" data-network-node={id} transform={`translate(${x} ${y})`}
              role="button" aria-label={name} aria-pressed={active} tabIndex={0}
              data-muted={Boolean(selection && !neighbors.has(id))}
              onClick={() => select({ kind: "character", id })}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                select({ kind: "character", id });
              }}>
              <title>{name}</title>
              <circle r={32} className="network-node-target" />
              <circle r={22} className="network-node-dot" />
              <text className="network-initials" textAnchor="middle" dy=".35em">{name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("")}</text>
              <text className="network-node-name" y={41} textAnchor="middle">{name.length > 26 ? `${name.slice(0, 24)}…` : name}</text>
            </g>;
          })}
        </g>
      </svg>
    </div>
  );
}

export function CharacterNetwork({ chapterId, onChapterChange }: {
  chapterId?: string;
  onChapterChange: (id: string) => void;
}) {
  const [data, setData] = useState<CharacterNetworkData>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [wholeBook, setWholeBook] = useState(false);
  const [minimum, setMinimum] = useState(1);
  const [selection, select] = useState<Selection>();

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/character-network", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Cannot load character network");
      const network: CharacterNetworkData = await response.json();
      if (!controller.signal.aborted) setData(network);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [retry]);

  const current = data?.chapters.find(({ id }) => id === chapterId) ?? data?.chapters[0];
  const cutoff = wholeBook ? data?.chapters.length ?? 0 : current?.number ?? 0;
  const chapters = useMemo(() => data?.chapters.slice(0, cutoff) ?? [], [data, cutoff]);
  const graph = useMemo(() => chapterConnections(chapters), [chapters]);
  const edges = useMemo(() => graph.edges.filter(({ chapters }) => chapters.length >= minimum), [graph, minimum]);
  const characters = useMemo(() => {
    const visible = minimum === 1 ? graph.mentioned : new Set(edges.flatMap(({ a, b }) => [a, b]));
    return data?.characters.filter(({ id }) => visible.has(id)) ?? [];
  }, [data, edges, graph, minimum]);

  const missing = chapters.filter(({ characterIds }) => characterIds === undefined);
  const person = selection?.kind === "character" ? characters.find(({ id }) => id === selection.id) : undefined;
  const pair = selection?.kind === "pair" ? edges.find(({ id }) => id === selection.id) : undefined;
  const active = person || pair ? selection : undefined;
  const names = new Map(characters.map(({ id, name }) => [id, name]));
  const pairName = ({ a, b }: NetworkEdge) => `${names.get(a)} and ${names.get(b)}`;
  const nearby = person ? edges.filter(({ a, b }) => a === person.id || b === person.id) : edges;

  return (
    <section className="character-network" aria-labelledby="character-network-heading">
      <div>
        <h2 id="character-network-heading">Character network</h2>
        <p className="muted">Thicker lines mean more chapters where both characters are named, including off-page mentions.</p>
      </div>
      {!data && (error ? <p role="alert">Couldn’t load the character network.{" "}
        <button type="button" className="map-control" onClick={() => { setError(false); setRetry(retry + 1); }}>Retry</button>
      </p> : <p role="status">Reading chapter files…</p>)}
      {data && <>
        <div className="network-filters">
          <label>Scope<select value={wholeBook ? "book" : "chapter"} onChange={(event) => { setWholeBook(event.target.value === "book"); select(undefined); }}>
            <option value="chapter">Through selected chapter</option><option value="book">Whole book</option>
          </select></label>
          {current && <label>Chapter<select value={current.id} disabled={wholeBook}
            onChange={(event) => { select(undefined); onChapterChange(event.target.value); }}>
            {data.chapters.map(({ id, number, title }) => <option key={id} value={id}>{number} · {title}</option>)}
          </select></label>}
          <label>Minimum shared chapters<input type="number" min={1} max={Math.max(1, data.chapters.length)} value={minimum}
            onChange={(event) => {
              const next = event.target.valueAsNumber;
              if (Number.isFinite(next)) setMinimum(Math.max(1, Math.min(data.chapters.length, Math.trunc(next))));
            }} /></label>
        </div>
        <div className="network-coverage">
          <p className="muted">{chapters.length - missing.length} of {chapters.length} chapter texts scanned</p>
          {missing.length > 0 && <details>
            <summary>{missing.length} {missing.length === 1 ? "chapter has" : "chapters have"} unavailable prose</summary>
            <ul>{missing.map(({ id, title, number, missing }) => (
              <li key={id}><Link href={`/chapters/${id}`}>Chapter {number} · {title}</Link> <span className="muted">{missing}</span></li>
            ))}</ul>
          </details>}
        </div>
        {characters.length === 0 ? <p className="panel muted">{minimum > 1
          ? "No connections meet this threshold. Try a lower minimum."
          : "No character names matched within this chapter range."}</p> : (
          <div className="network-layout">
            <NetworkCanvas characters={characters} edges={edges} selection={active} select={select} />
            <aside className="panel network-detail">
              <label>Find a character<select value={person?.id ?? ""} onChange={(event) => select(event.target.value
                ? { kind: "character", id: event.target.value } : undefined)}>
                <option value="">All characters</option>
                {characters.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select></label>
              <div aria-live="polite">
                {pair ? <>
                  <h3>{pairName(pair)}</h3>
                  <p>{pair.chapters.length} shared {pair.chapters.length === 1 ? "chapter" : "chapters"}</p>
                  <ul>{pair.chapters.map(({ id, number, title }) => <li key={id}>
                    <Link href={`/chapters/${id}`}>Chapter {number} · {title}</Link>
                  </li>)}</ul>
                </> : person ? <>
                  <h3>{person.name}</h3>
                  <Link href={`/characters/${person.id}`}>Open character sheet</Link>
                </> : <p className="muted">Select a character or connection to see its evidence.</p>}
              </div>
              {nearby.length > 0 ? <details open={active ? true : undefined}>
                <summary>Connections ({nearby.length})</summary>
                <ul className="network-pairs" role="list">{nearby.map((edge) => <li key={edge.id}>
                  <button type="button" className="map-list-button" aria-pressed={pair?.id === edge.id}
                    onClick={() => select({ kind: "pair", id: edge.id })}>
                    <span>{pairName(edge)}</span><small>{edge.chapters.length} shared {edge.chapters.length === 1 ? "chapter" : "chapters"}</small>
                  </button>
                </li>)}</ul>
              </details> : <p className="muted">No shared chapters for this selection.</p>}
            </aside>
          </div>
        )}
      </>}
    </section>
  );
}
