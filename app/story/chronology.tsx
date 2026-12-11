"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Timeline } from "../../lib/story";

type Point = Timeline["points"][number];
type Group = Timeline["reading"][number];
/** The scene under the pointer or focus, and the dot to hang its card on (none when it comes from the list). */
type Active = { ids: string[]; dot?: HTMLElement; point?: Point; touch?: boolean };

const certainty = { stated: "stated in the text", inferred: "inferred", unclear: "unclear" };
const open = (point: Point) => point.certainty === "inferred" || point.certainty === "unclear" || undefined;
const facts = (point: Point) => [point.when ?? "No day yet", point.time, point.certainty && certainty[point.certainty],
  point.back && "goes back"].filter(Boolean).join(" · ");

/** Reading order across, story time up: a line that drops is the story going back in time. */
function Chart({ timeline, active, onActive }: { timeline: Timeline; active?: Active; onActive: (next?: Active) => void }) {
  const { points, columns, acts, rows, height, width, undated } = timeline;
  const card = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pointer = useRef("");
  const tapped = useRef("");

  // The card sits outside the scrolling box so that it is never cut off by it.
  useLayoutEffect(() => {
    if (!card.current || !active?.dot || !frame.current) return;
    const box = frame.current.getBoundingClientRect();
    const dot = active.dot.getBoundingClientRect();
    const { offsetWidth, offsetHeight } = card.current;
    const left = Math.max(0, Math.min(dot.left + dot.width / 2 - box.left - offsetWidth / 2, box.width - offsetWidth));
    const above = dot.top > offsetHeight + 8;
    const top = above ? dot.top - box.top - offsetHeight - 6 : dot.bottom - box.top + 6;
    card.current.style.transform = `translate(${left}px, ${top}px)`;
  }, [active]);

  // A tall chart names its chapters above as well, so they are in view from either end.
  const tall = height > 480;
  const numbers = (
    <div className="story-numbers" aria-hidden="true">
      {columns.map((column) => (
        <span key={column.number} style={{ left: `${column.x}%`, width: `${column.width}%` }}
          title={`Chapter ${column.number}: ${column.title}`}>{column.number}</span>
      ))}
    </div>
  );

  const show = (dot: HTMLElement, point: Point, touch = false) => onActive({ ids: [point.id], dot, point, touch });
  const hide = () => { tapped.current = ""; onActive(); };

  return (
    <div className="story-chart" ref={frame} onKeyDown={(event) => event.key === "Escape" && hide()}>
      <ul className="story-key" aria-label="Key">
        <li><i className="story-dot" />Stated in the text</li>
        <li><i className="story-dot" data-open />Inferred or unclear</li>
        <li><i className="story-dot" data-back />Goes back</li>
        <li><i className="story-line" />Reading order</li>
      </ul>
      <p className="muted small story-caption">
        {undated === points.length ? "Later in the story is higher. Rows are evenly spaced: spacing does not show how much time passes."
          : "Later in the story is higher. One row per day; within it, later in the day is higher."}
      </p>
      <div className="story-frame" data-acts={acts.length ? true : undefined} data-tall={tall || undefined}>
        {rows.some(({ label }) => label) && (
          <div className="story-times" style={{ height }} aria-hidden="true">
            {rows.map((row) => row.label && (
              <span key={row.top} data-kind={row.kind} style={{ top: row.top, height: row.height }} data-tip={row.label}>
                <b>{row.label}</b>
              </span>
            ))}
          </div>
        )}
        <div className="story-scroll" onScroll={hide}>
          <div className="story-plot" style={{ minWidth: width }}>
            {acts.length > 0 && (
              <div className="story-acts">
                {acts.map((act) => <span key={act.id} style={{ left: `${act.x}%`, width: `${act.width}%` }} title={act.title}>{act.title}</span>)}
              </div>
            )}
            {tall && numbers}
            <div className="story-area" style={{ height }} role="group"
              aria-label={`Story time against reading order. ${points.filter(({ back }) => back).length} of ${points.length} scenes go back in time.`}>
              {columns.map((column) => <div key={column.number} className="story-band" style={{ left: `${column.x}%`, width: `${column.width}%` }} />)}
              {acts.map((act) => <div key={act.id} className="story-act-edge" style={{ left: `${act.x}%` }} />)}
              {rows.map((row) => <div key={row.top} className="story-row" data-kind={row.kind} style={{ top: row.top, height: row.height }} />)}
              <svg aria-hidden="true">
                {points.slice(1).map((point, index) => (
                  <line key={point.id} className="story-path" x1={`${points[index].x}%`} y1={points[index].y} x2={`${point.x}%`} y2={point.y} />
                ))}
              </svg>
              {points.map((point) => (
                <Link key={point.id} href={`/scenes/${point.id}`} prefetch={false} className="story-point"
                  style={{ left: `${point.x}%`, top: point.y }} data-scene={point.id} data-back={point.back || undefined}
                  data-open={open(point)} data-lit={active?.ids.includes(point.id) || undefined}
                  aria-label={`Chapter ${point.number}, ${point.chapterTitle}. ${point.title}. ${facts(point)}`}
                  onPointerEnter={(event) => event.pointerType !== "touch" && show(event.currentTarget, point)}
                  onPointerLeave={(event) => event.pointerType !== "touch" && hide()}
                  onPointerDown={(event) => { pointer.current = event.pointerType; }}
                  onFocus={(event) => show(event.currentTarget, point, pointer.current === "touch")}
                  onBlur={hide}
                  onClick={(event) => {
                    // A finger cannot hover: the first tap shows the card, the second opens the scene.
                    if (event.detail === 0 || pointer.current !== "touch" || tapped.current === point.id) return;
                    event.preventDefault();
                    tapped.current = point.id;
                    show(event.currentTarget, point, true);
                  }}>
                  <i className="story-dot" />
                </Link>
              ))}
            </div>
            {numbers}
          </div>
        </div>
      </div>
      <p className="muted small story-caption">Chapters in reading order, left to right.</p>
      {active?.dot && active.point && (
        <div className="story-tip" ref={card} aria-hidden="true">
          <span>Chapter {active.point.number} · {active.point.chapterTitle}</span>
          <strong>{active.point.title}</strong>
          <span>{facts(active.point)}</span>
          {active.touch && <span>Tap the dot again to open.</span>}
        </div>
      )}
    </div>
  );
}

function Row({ group, onlyBack, active, onActive }: {
  group: Group; onlyBack: boolean; active?: Active; onActive: (next?: Active) => void;
}) {
  const back = group.scenes.filter((scene) => scene.back).length;
  const scenes = onlyBack ? group.scenes.filter((scene) => scene.back) : group.scenes;
  const light = (ids: string[]) => ({
    onPointerEnter: () => onActive({ ids }), onPointerLeave: () => onActive(),
    onFocus: () => onActive({ ids }), onBlur: () => onActive(),
  });
  return (
    <li data-lit={group.scenes.some((scene) => scene.id === active?.point?.id) || undefined}>
      <details open={onlyBack || undefined}>
        <summary {...light(group.scenes.map(({ id }) => id))}>
          <span className="story-number" title={`Chapter ${group.number}`}>{group.number}</span>
          <span className="story-title">{group.title}</span>
          <span className="story-range" data-tip={group.when}>{group.when ?? "No day yet"}</span>
          <span className="story-count">
            {scenes.length < group.scenes.length && `${scenes.length} of `}{group.scenes.length} {group.scenes.length === 1 ? "scene" : "scenes"}
          </span>
          {back > 0 && <span className="status">{back > 1 ? `${back} go back` : "Goes back"}</span>}
        </summary>
        <ul className="story-scenes">
          {scenes.map((scene) => (
            <li key={scene.id} data-back={scene.back || undefined} data-open={open(scene)}
              data-lit={scene.id === active?.point?.id || undefined} {...light([scene.id])}>
              <i className="story-dot" />
              <div>
                <Link href={`/scenes/${scene.id}`} prefetch={false}>{scene.label} · {scene.title}</Link>
                <small>{facts(scene)}</small>
              </div>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

export function Chronology(timeline: Timeline) {
  const [active, setActive] = useState<Active>();
  const [byStory, setByStory] = useState(false);
  const [onlyBack, setOnlyBack] = useState(false);
  const groups = (byStory ? timeline.story : timeline.reading).filter((group) => !onlyBack || group.scenes.some(({ back }) => back));

  // A tap elsewhere puts the card away; not every touch browser moves focus.
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (!(event.target as Element).closest(".story-point")) setActive((now) => now?.touch ? undefined : now);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);

  return (
    <>
      {timeline.undated > 0 && (
        <p className="story-note">
          {timeline.undated === timeline.points.length ? "No scene has a story day yet, so the scenes are only put in order."
            : `${timeline.undated} scene(s) have no story day yet and are only put in order.`}
          {" "}An update run with story details adds days: prepare it on <Link href="/updates">Updates</Link>, or set a day on a scene’s page.
        </p>
      )}
      {timeline.points.length > 1 && <Chart timeline={timeline} active={active} onActive={setActive} />}
      <div className="story-controls">
        <div className="story-switch" role="group" aria-label="List order">
          <button type="button" aria-pressed={!byStory} onClick={() => setByStory(false)}>Reading order</button>
          <button type="button" aria-pressed={byStory} onClick={() => setByStory(true)}>Story order</button>
        </div>
        <label><input type="checkbox" checked={onlyBack} onChange={(event) => setOnlyBack(event.target.checked)} />Only jumps back</label>
      </div>
      <p className="muted small">
        {byStory ? "Earliest first. A chapter appears again when other scenes fall between its own. " : ""}
        “Goes back” marks a scene that happens before something you have already read.
      </p>
      {groups.length ? (
        <ol className="story-chapters">
          {groups.map((group) => (
            <Row key={`${byStory} ${onlyBack} ${group.id}`} group={group} onlyBack={onlyBack} active={active} onActive={setActive} />
          ))}
        </ol>
      ) : <p className="muted">Nothing goes back in time.</p>}
      {timeline.unplaced.length > 0 && (
        <details className="prose-group">
          <summary>Not placed in story time ({timeline.unplaced.length})</summary>
          <ul>{timeline.unplaced.map((scene) => <li key={scene.id}><Link href={`/scenes/${scene.id}`} prefetch={false}>{scene.label} · {scene.title}</Link></li>)}</ul>
        </details>
      )}
    </>
  );
}
