import Link from "next/link";
import type { characterOverview } from "../../../lib/story";
import { ChapterAxis } from "../../ui/axis";
import { OpenOnLanding } from "./open-on-landing";

type Chapter = ReturnType<typeof characterOverview>["chapters"][number];

/** One cell per chapter, with the scene list folded away under it. */
export function Appearances({ chapters }: { chapters: Chapter[] }) {
  const present = chapters.filter(({ scenes }) => scenes.length);
  if (!present.length) return <p className="muted">Not in any scene yet.</p>;
  return (
    <>
      <div className="appearance-strip">
        <ChapterAxis chapters={chapters} />
        <span className="track" style={{ "--chapters": chapters.length } as React.CSSProperties}>
          {chapters.map((chapter) => {
            const pov = chapter.scenes.filter((scene) => scene.pov).length;
            const what = chapter.scenes.length
              ? chapter.scenes.map((scene) => `${scene.label}${scene.pov ? " (POV)" : ""} · ${scene.title}`).join("\n")
              : chapter.analysed ? "Not on the page" : "Not analyzed";
            const label = `Chapter ${chapter.number}: ${chapter.title}\n${what}`;
            const cell = {
              className: "cell", "data-here": chapter.scenes.length ? "yes" : chapter.analysed ? "no" : "unknown",
              "data-pov": pov > 0 || undefined, "data-tip": label,
            };
            return chapter.scenes.length
              ? <a key={chapter.id} href={`#in-${chapter.id}`} aria-label={label} {...cell} />
              : <span key={chapter.id} {...cell} />;
          })}
        </span>
      </div>
      <ul className="story-key">
        <li><i className="cell" data-here="yes" data-pov />Point of view</li>
        <li><i className="cell" data-here="yes" />On the page</li>
        <li><i className="cell" data-here="no" />Not on the page</li>
        <li><i className="cell" data-here="unknown" />Not analyzed</li>
      </ul>
      <details className="appearance-list">
        <summary>Scene list</summary>
        <ol>
          {present.map((chapter) => (
            <li key={chapter.id} id={`in-${chapter.id}`}>
              <h3><Link href={`/chapters/${chapter.id}`}>{chapter.number}. {chapter.title}</Link></h3>
              <ul>
                {chapter.scenes.map((scene) => (
                  <li key={scene.id}>
                    <Link href={`/scenes/${scene.id}`}>{scene.title}</Link>
                    {scene.pov && <> <span className="status">POV</span></>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </details>
      <OpenOnLanding />
    </>
  );
}
