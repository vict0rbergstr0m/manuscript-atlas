"use client";

import Link from "next/link";
import type { TimelineModel } from "./timeline-data";

type Chapter = TimelineModel["chapters"][number];
export const readingMetrics = [
  { key: "tension", label: "Tension" },
  { key: "pace", label: "Pace" },
] as const;
export type ReadingMetric = typeof readingMetrics[number]["key"];
const levels = [5, 4, 3, 2, 1];
const height = 150;
const y = (score: number) => 16 + (5 - score) * (height - 32) / 4;

export function ReadingAxis() {
  return <div className="reading-axis" aria-hidden="true" style={{ height }}>
    <span>Score</span>
    {levels.map((score) => <span key={score} style={{ top: y(score) }}>{score}</span>)}
  </div>;
}

export function ReadingChart({ chapters, width, chapterId, hidden, select }: {
  chapters: Chapter[];
  width: number;
  chapterId?: string;
  hidden: ReadingMetric[];
  select: (id: string) => void;
}) {
  let start = 0;
  const positions = chapters.map((chapter) => {
    const x = start + chapter.width / 2;
    start += chapter.width;
    return { chapter, x };
  });
  const metrics = readingMetrics.filter(({ key }) => !hidden.includes(key));
  const selected = positions.find(({ chapter }) => chapter.id === chapterId);

  return (
    <div className="reading-chart" role="group" aria-label="Estimated tension and pace by chapter" style={{ height }}>
      <svg width={width} height={height} aria-hidden="true">
        {levels.map((score) => <line key={score} className="reading-guide" x1={0} x2={width} y1={y(score)} y2={y(score)} />)}
        {selected && <line className="reading-selected" x1={selected.x} x2={selected.x} y1={0} y2={height} />}
        {metrics.map(({ key }) => {
          let open = false;
          const path = positions.map(({ chapter, x }) => {
            const score = chapter.readingExperience?.[key]?.score;
            const command = open ? "L" : "M";
            open = score !== undefined;
            return score === undefined ? "" : `${command}${x},${y(score)}`;
          }).join(" ");
          return <path key={key} className="reading-line" data-metric={key} d={path} />;
        })}
      </svg>
      {positions.flatMap(({ chapter, x }) => levels.flatMap((score) => {
        const points = metrics.filter(({ key }) => chapter.readingExperience?.[key]?.score === score);
        if (!points.length) return [];
        const label = `Chapter ${chapter.number} · ${chapter.title} · ${points.map(({ label }) => `${label} ${score} of 5`).join(", ")}`;
        return <button key={`${chapter.id}:${score}`} className="reading-point" type="button" style={{ left: x, top: y(score) }}
          data-metric={points.length > 1 ? "both" : points[0].key} aria-controls="timeline-selection"
          title={label} aria-label={label} aria-pressed={chapter.id === chapterId} onClick={() => select(chapter.id)} />;
      }))}
    </div>
  );
}

export function ReadingSummary({ chapter }: { chapter: Chapter }) {
  if (!chapter.readingExperience?.tension && !chapter.readingExperience?.pace) return null;
  return (
    <section className="reading-summary" aria-label="Chapter tension and pace estimates">
      {readingMetrics.map(({ key, label }) => {
        const value = chapter.readingExperience?.[key];
        if (!value) return null;
        const scenes = chapter.scenes.filter(({ id }) => value.sceneIds?.includes(id));
        return (
          <div key={key} data-metric={key}>
            <h4>{label} · {value.score}/5</h4>
            <p>{value.reason}</p>
            {scenes.length > 0 && <ul>
              {scenes.map(({ id, title }) => <li key={id}><Link href={`/scenes/${id}`}>{title}</Link></li>)}
            </ul>}
          </div>
        );
      })}
    </section>
  );
}
