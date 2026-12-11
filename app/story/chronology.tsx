import type { chronology } from "../../lib/story";
import { SceneLink } from "./parts";

/** Reading order across, story order up: a line that drops is the story going back in time. */
function Chart({ read }: { read: ReturnType<typeof chronology>["read"] }) {
  const ranks = [...new Set(read.map(({ order }) => order))].sort((a, b) => a - b);
  const x = (index: number) => 24 + (read.length === 1 ? 0.5 : index / (read.length - 1)) * 560;
  const y = (order: number) => 150 - (ranks.length === 1 ? 0.5 : ranks.indexOf(order) / (ranks.length - 1)) * 135;
  return (
    <svg className="story-chart" viewBox="0 0 600 180" role="img"
      aria-label={`Story order against reading order. ${read.filter(({ back }) => back).length} of ${read.length} scenes go back in time.`}>
      <line x1="12" y1="8" x2="12" y2="162" />
      <line x1="12" y1="162" x2="592" y2="162" />
      <polyline points={read.map((entry, index) => `${x(index)},${y(entry.order)}`).join(" ")} />
      {read.map((entry, index) => (
        <circle key={entry.scene.id} cx={x(index)} cy={y(entry.order)} r="4" data-back={entry.back || undefined}>
          <title>{`${entry.label} · ${entry.scene.title}`}</title>
        </circle>
      ))}
      <text x="592" y="176" textAnchor="end">reading order →</text>
      <text x="16" y="12">later in the story ↑</text>
    </svg>
  );
}

export function Chronology({ read, told, unplaced }: ReturnType<typeof chronology>) {
  return (
    <>
      {read.length > 1 && <Chart read={read} />}
      <p className="muted small">Listed in story order. “Goes back” marks a scene that happens before something you have already read.</p>
      <ol className="story-order">
        {told.map((entry) => (
          <li key={entry.scene.id}>
            <SceneLink at={entry} />
            {entry.back && <> <span className="status">Goes back</span></>}
            {(entry.scene.storyTime || entry.scene.storyCertainty) && (
              <p className="muted small">
                {entry.scene.storyTime}{entry.scene.storyTime && entry.scene.storyCertainty && " · "}
                {entry.scene.storyCertainty === "stated" ? "stated in the text" : entry.scene.storyCertainty}
              </p>
            )}
          </li>
        ))}
      </ol>
      {unplaced.length > 0 && (
        <details className="prose-group">
          <summary>Not placed in story time ({unplaced.length})</summary>
          <ul>{unplaced.map((entry) => <li key={entry.scene.id}><SceneLink at={entry} /></li>)}</ul>
        </details>
      )}
    </>
  );
}
