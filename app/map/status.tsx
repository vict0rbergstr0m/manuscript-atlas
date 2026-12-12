"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Shows its children for `ms`, then fades away; a new mount starts over. */
function Fade({ ms, children }: { ms: number; children: ReactNode }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGone(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return gone ? null : children;
}

export type Notice = { text: string; error?: boolean; conflict?: boolean; saved?: boolean };

/** Saving, saved or failed; what the author is told to do next goes in the hint chip instead. */
export function SavePill({ busy, notice, onReload }: { busy: boolean; notice?: Notice; onReload: () => void }) {
  return (
    <div className="map-save" aria-live="polite">
      {busy ? <p className="map-pill" role="status">Saving…</p>
        : notice?.error ? (
          <p className="map-pill error" role="alert" title={notice.text}>
            <span>{notice.text}</span>{notice.conflict && <button type="button" className="quiet-button" onClick={onReload}>Refresh data</button>}
          </p>
        ) : notice?.saved && <Fade ms={2000}><p className="map-pill saved" role="status">Saved ✓</p></Fade>}
    </div>
  );
}

/** A hint floating at the bottom of the map. A saved message goes after a while; a prompt stays until it is answered. */
export function HintChip({ text, temporary }: { text?: string; temporary?: boolean }) {
  if (!text) return null;
  const chip = <p className="map-hint" role="status">{text}</p>;
  return temporary ? <Fade key={text} ms={6000}>{chip}</Fade> : chip;
}
