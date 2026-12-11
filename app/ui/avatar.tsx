import { initials, type Look } from "../../lib/character-colors";

/** Decoration beside a name that is written out, never in place of it. */
export function Avatar({ look, name, large }: { look: Look; name: string; large?: boolean }) {
  return (
    <span className="avatar" data-large={large || undefined} aria-hidden="true"
      style={{ background: look.color, color: look.ink, borderColor: look.color }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local file served by the app */}
      {look.portrait ? <img src={look.portrait} alt="" /> : initials(name)}
    </span>
  );
}
