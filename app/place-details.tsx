import Link from "next/link";
import type { PlaceDetails } from "./map-data";

export function placeDescription(place: PlaceDetails, through?: number) {
  return through === undefined || (place.visibleFrom !== undefined && place.visibleFrom <= through)
    ? place.note?.description
    : undefined;
}

export function PlaceAppearances({ chapters }: { chapters: PlaceDetails["chapters"] }) {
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
                {scenes.map((scene) => <li key={scene.id}><Link href={`/scenes/${scene.id}`}>{scene.title}</Link></li>)}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}
