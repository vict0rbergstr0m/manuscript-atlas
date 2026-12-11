import Link from "next/link";
import type { PlaceDetails } from "./map-data";

export function placeDescription(place: PlaceDetails, through?: number) {
  return through === undefined || (place.visibleFrom !== undefined && place.visibleFrom <= through)
    ? place.note?.description
    : undefined;
}

/** `place` names the place a scene belongs to, for scenes shown under a place they only lie inside. */
export type Appearance = Omit<PlaceDetails["chapters"][number], "scenes"> & {
  scenes: (PlaceDetails["chapters"][number]["scenes"][number] & { place?: string })[];
};

export function PlaceAppearances({ chapters }: { chapters: Appearance[] }) {
  if (chapters.length === 0) return <p className="muted">No chapter or scene references yet.</p>;
  return (
    <ol className="place-appearances" role="list">
      {chapters.map(({ id, number, title, scenes }) => (
        <li key={id}>
          <Link href={`/chapters/${id}`}>Chapter {number} · {title}</Link>
          {scenes.length > 0 && (
            <details>
              <summary>{scenes.length} {scenes.length === 1 ? "scene" : "scenes"}</summary>
              <ul>
                {scenes.map((scene) => <li key={scene.id}><Link href={`/scenes/${scene.id}`}>{scene.title}</Link>{scene.place && <span className="muted"> · {scene.place}</span>}</li>)}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}
