import Link from "next/link";
import type { Placed } from "../../lib/story";

export function ThroughSelect({ chapters, value }: { chapters: { id: string; title: string }[]; value?: string }) {
  return (
    <label>Through chapter
      <select name="through" defaultValue={value ?? ""} key={value ?? ""}>
        <option value="">The whole book</option>
        {chapters.map(({ id, title }, index) => <option key={id} value={id}>{index + 1}. {title}</option>)}
      </select>
    </label>
  );
}

export function SceneLink({ at }: { at?: Placed }) {
  return at ? <Link href={`/scenes/${at.scene.id}`} title={at.scene.title}>{at.label} · {at.scene.title}</Link> : <span>Unknown scene</span>;
}

/** What to do when a section has nothing, naming the run that fills it. */
export function Empty({ what, run = "A first analysis run, or an update with “add story details” ticked," }: { what: string; run?: string }) {
  return <p className="muted">{what} {run} fills this in. Prepare it on <Link href="/updates">Updates</Link>.</p>;
}
