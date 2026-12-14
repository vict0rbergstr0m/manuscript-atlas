"use client";

import { useEffect, useId, useState } from "react";

/** From rugged (the ground's own edge) to smooth (a rounded shape holding what is inside); nothing stored is rugged. Saved once, when the slider is let go. */
export function WallShapeControl({ value, disabled, onSave }: { value?: number; disabled: boolean; onSave: (value: number | null) => void }) {
  const [draft, setDraft] = useState<number>();
  const hint = useId();
  useEffect(() => setDraft(undefined), [value]);
  const shown = draft ?? value ?? 0;
  const save = () => { if (draft !== undefined && draft !== (value ?? 0)) onSave(draft || null); };
  return (
    <div className="map-card-fields">
      <label>Wall shape: {shown === 0 ? "auto (rugged)" : shown === 100 ? "perfectly smooth" : `${shown}% smooth`}
        <input type="range" min={0} max={100} step={1} value={shown} disabled={disabled} aria-describedby={hint}
          onChange={(event) => setDraft(Number(event.currentTarget.value))} onPointerUp={save} onKeyUp={save} />
      </label>
      <p className="muted small" id={hint}>Rugged follows the edge of the ground; smooth is a rounded shape that holds everything inside. The ground inside follows it.</p>
      {value !== undefined && <button type="button" className="map-control" disabled={disabled} onClick={() => onSave(null)}>Auto wall shape</button>}
    </div>
  );
}
