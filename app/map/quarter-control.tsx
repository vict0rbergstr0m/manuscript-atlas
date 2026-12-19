"use client";

import { quarterKinds, type QuarterKind } from "../../lib/schema/settlement";

const names: Record<QuarterKind, string> = { rich: "Rich", common: "Common", poor: "Poor" };
const hints: Record<QuarterKind, string> = {
  rich: "Wide, deep plots with fewer houses: mansions round courtyards, walled gardens and slate or clay roofs.",
  common: "Rows of narrow houses wall to wall along the street, with yards behind.",
  poor: "Small, crooked houses and hovels packed into the yards, with thatch and weathered wood.",
};

/** How well off a quarter is and whether it lies in ruins. `value` and `ruined` are what is stored; nothing stored follows `inherited` (the city's own setting, for a district). */
export function QuarterControl({ value, ruined, inherited, disabled, onSave, title = "Quarter" }: {
  value?: QuarterKind; ruined?: boolean; inherited?: { quarter: QuarterKind; ruined: boolean }; disabled: boolean; title?: string;
  onSave: (change: { quarter?: QuarterKind | null; ruined?: boolean | null }) => void;
}) {
  const shown = value ?? inherited?.quarter ?? "common", isRuined = ruined ?? inherited?.ruined ?? false;
  return (
    <div className="map-road-control" role="group" aria-label={title}>
      <span className="map-tint-title">{title}: {names[shown]}{value === undefined && inherited ? " (as the city)" : ""}{isRuined ? ", ruined" : ""}</span>
      <div className="map-segments">
        {quarterKinds.map((key) => <button key={key} type="button" className="map-control" aria-pressed={shown === key && (value !== undefined || !inherited)} disabled={disabled} onClick={() => onSave({ quarter: key })}>{names[key]}</button>)}
        {inherited && <button type="button" className="map-control" disabled={disabled || (value === undefined && ruined === undefined)} onClick={() => onSave({ quarter: null, ruined: null })}>As city</button>}
      </div>
      <label><input type="checkbox" checked={isRuined} disabled={disabled} onChange={(event) => onSave({ ruined: event.currentTarget.checked })} />Ruined</label>
      <p className="muted small">{hints[shown]} Ruined works with any of them: roofless shells, rubble lots and gaps in the quarter.</p>
    </div>
  );
}
