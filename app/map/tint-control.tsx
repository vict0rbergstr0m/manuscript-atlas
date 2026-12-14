"use client";

import { tintColors, tints, type Tint } from "../../lib/schema/tints";

/** The colour of a district in the city view: a swatch each, or automatic (neighbours differ). `value` is what the author chose. */
export function TintControl({ value, disabled, onSave }: { value?: Tint; disabled: boolean; onSave: (value: Tint | null) => void }) {
  return (
    <div className="map-road-control" role="group" aria-label="District tint">
      <span className="map-tint-title">Tint: {value ?? "auto"}</span>
      <div className="map-tints">
        {tints.map((tint) => (
          <button key={tint} type="button" className="map-tint" style={{ background: tintColors[tint].fill }} aria-label={tint} title={tint} aria-pressed={value === tint}
            disabled={disabled} onClick={() => onSave(tint)} />
        ))}
        <button type="button" className="map-control" disabled={disabled || value === undefined} onClick={() => onSave(null)}>Auto</button>
      </div>
      <p className="muted small">Washes the district and inks its border in the city view; the Borders switch in Layers hides both. Neighbours get different colours on their own.</p>
    </div>
  );
}
