import Link from "next/link";
import type { Editing } from "../../lib/editing";
import type { Manuscript } from "../../lib/schema/manuscript";
import type { AuthorTimeline } from "../../lib/schema/story";
import { dayLabel, inDayOrder, orderPeriods } from "../../lib/schema/story-time";
import { readingOrder } from "../../lib/story";
import { ActionButton, ValueForm } from "./record-form";

/** Moving Day 1 to a scene, and changing how long after the one before it comes. */
export function SceneDayTools({ editing, data, timeline, sceneId }: {
  editing: Editing; data: Manuscript; timeline?: AuthorTimeline; sceneId: string;
}) {
  const { editor } = editing;
  const days = inDayOrder(readingOrder(data).map(({ scene }) => scene));
  const at = days.findIndex(({ id }) => id === sceneId);
  if (!editor || at < 0) return null;
  const scene = days[at];
  const before = days[at - 1];
  return (
    <div className="timeline-tools">
      {scene.storyDay !== 1 && (
        <ActionButton editor={editor} action={{ type: "dayOne", sceneId }} label="Move Day 1 here"
          confirm={`Make ${dayLabel(scene.storyDay!)} Day 1? Every day number moves with it.`} />
      )}
      {before && (
        <ValueForm editor={editor} change={{ type: "gap", sceneId }} submit="Change gap"
          label={`Days after “${before.title}” (${dayLabel(before.storyDay!)}). Later scenes move too.`}
          value={String(scene.storyDay! - before.storyDay!)} />
      )}
      {timeline && Object.hasOwn(timeline.gaps, sceneId) && (
        <ActionButton editor={editor} action={{ type: "gap", sceneId, days: null }} label="Use the AI’s gap" />
      )}
    </div>
  );
}

/** The periods before the story, and what you changed about the timeline as a whole. */
export function TimelineTools({ editing, data, timeline }: { editing: Editing; data: Manuscript; timeline?: AuthorTimeline }) {
  const { editor, names } = editing;
  if (!editor) return null;
  const periods = orderPeriods(data.scenes, data.periodOrder);
  const gaps = Object.keys(timeline?.gaps ?? {});
  const scene = (id: string) => <Link href={`/scenes/${id}`}>{names.scenes[id] ?? id}</Link>;
  return (
    <>
      {periods.length > 0 && (
        <details className="prose-group">
          <summary>Rename or reorder periods ({periods.length})</summary>
          <p className="muted small">Oldest first.</p>
          <ol className="period-list">
            {periods.map((name, index) => (
              <li key={name}>
                <ValueForm editor={editor} change={{ type: "renamePeriod", from: name }} label={`Period ${index + 1}`}
                  submit="Rename" value={name} />
                {index > 0 && <ActionButton editor={editor} action={{ type: "movePeriod", name, earlier: true }}
                  label="Earlier" describe={`Move ${name} earlier`} />}
                {index < periods.length - 1 && <ActionButton editor={editor} action={{ type: "movePeriod", name, earlier: false }}
                  label="Later" describe={`Move ${name} later`} />}
              </li>
            ))}
          </ol>
        </details>
      )}
      {(timeline?.dayOne || gaps.length > 0) && (
        <ul className="setup-state-list" aria-label="Your timeline changes">
          {timeline?.dayOne && (
            <li>
              <span>You moved Day 1 to {scene(timeline.dayOne.sceneId)}</span>
              <ActionButton editor={editor} action={{ type: "dayOne", sceneId: null }} label="Use the AI’s numbering" />
            </li>
          )}
          {gaps.map((id) => (
            <li key={id}>
              <span>You changed the gap before {scene(id)}</span>
              <ActionButton editor={editor} action={{ type: "gap", sceneId: id, days: null }} label="Use the AI’s gap"
                describe={`Use the AI’s gap before ${names.scenes[id] ?? id}`} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
