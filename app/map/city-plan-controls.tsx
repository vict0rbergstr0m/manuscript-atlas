"use client";

import { cityPlan, planKeys, type CityPlanValues, type SettlementSettings } from "../../lib/schema/settlement";

const streets = [["organic", "Organic"], ["grid", "Grid"], ["radial", "Radial"], ["mixed", "Mixed"]] as const;
const walls = [["auto", "Automatic"], ["none", "None"], ["palisade", "Palisade"], ["stone", "Stone"], ["double", "Double"]] as const;
const outskirts = [["auto", "Auto"], ["none", "None"], ["some", "Some"], ["many", "Many"]] as const;
const label = <T extends string>(list: readonly (readonly [T, string])[], value: T) => list.find(([key]) => key === value)?.[1] ?? value;

/** A number that steps up from automatic and drops back to it below the lowest value. */
function Stepper({ name, hint, value, min, max, start, disabled, onChange }: {
  name: string; hint: string; value?: number; min: number; max: number; start: number; disabled: boolean; onChange: (value: number | null) => void;
}) {
  return (
    <div className="map-stepper" role="group" aria-label={name}>
      <span>{name}<small className="field-hint">{hint}</small></span>
      <button type="button" className="map-control" aria-label={`Fewer ${name.toLowerCase()}`} disabled={disabled || value === undefined} onClick={() => onChange(value === undefined || value <= min ? null : value - 1)}>−</button>
      <output aria-live="polite">{value ?? "Auto"}</output>
      <button type="button" className="map-control" aria-label={`More ${name.toLowerCase()}`} disabled={disabled || value === max} onClick={() => onChange(value === undefined ? start : Math.min(max, value + 1))}>+</button>
    </div>
  );
}

/** How a city's streets, gates, wall and outskirts are drawn. Each change is saved on its own; an automatic choice stores nothing. */
export function CityPlanControls({ values, disabled, onSave }: { values: CityPlanValues; disabled: boolean; onSave?: (settings: SettlementSettings) => Promise<boolean> }) {
  const plan = cityPlan(values), set = planKeys.filter((key) => values[key] !== undefined);
  if (!onSave) {
    const parts = [plan.streets !== "organic" && `${label(streets, plan.streets)} streets`, plan.mainStreets !== undefined && `${plan.mainStreets} main streets`, plan.wall !== "auto" && `${label(walls, plan.wall)} wall`,
      values.gates !== undefined && `${values.gates} gates`, plan.outskirts !== "auto" && `${label(outskirts, plan.outskirts)} outskirts`].filter(Boolean);
    return parts.length ? <p>{parts.join(" · ")}</p> : null;
  }
  return (
    <fieldset className="map-city-plan" disabled={disabled}>
      <legend>City layout</legend>
      <div role="group" aria-label="Layout"><span className="map-plan-label">Layout</span>
        <div className="map-segments">{streets.map(([key, text]) => <button key={key} type="button" className="map-control" aria-pressed={plan.streets === key} onClick={() => plan.streets !== key && void onSave({ streets: key })}>{text}</button>)}</div>
      </div>
      <Stepper name="Main streets" hint="Roads in always keep theirs" value={plan.mainStreets} min={2} max={8} start={4} disabled={disabled} onChange={(mainStreets) => void onSave({ mainStreets })} />
      <label className="map-plan-label">Wall
        <select value={plan.wall} onChange={(event) => void onSave({ wall: event.currentTarget.value as typeof plan.wall })}>
          {walls.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </label>
      <Stepper name="Gates" hint="At least this many in a wall" value={values.gates} min={1} max={8} start={4} disabled={disabled} onChange={(gates) => void onSave({ gates })} />
      <div role="group" aria-label="Outskirts"><span className="map-plan-label">Outskirts</span>
        <div className="map-segments">{outskirts.map(([key, text]) => <button key={key} type="button" className="map-control" aria-pressed={plan.outskirts === key} onClick={() => plan.outskirts !== key && void onSave({ outskirts: key })}>{text}</button>)}</div>
        <p className="muted small">Houses and farm fields outside the wall.</p>
      </div>
      <button type="button" className="map-control" disabled={!set.length}
        onClick={() => void onSave(Object.fromEntries(set.map((key) => [key, null])))}>Reset city settings</button>
    </fieldset>
  );
}
