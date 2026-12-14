"use client";

import { useId, useState } from "react";
import {
  densityExamples, settlementSettingsSchema, settlementSize, sliderPosition, sliderValue,
  type SettlementSettings, type SettlementValues, type SizedSettlementType,
} from "../../lib/schema/settlement";
import type { SettlementInfo } from "../../lib/map-gen";
import { CityPlanControls } from "./city-plan-controls";

const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 3 });
const area = (value: number) => value.toLocaleString("en-US", { maximumSignificantDigits: 5 });

export function SettlementControls({ type, values, stats, disabled, unnamed = false, onSave }: {
  type: SizedSettlementType; values: SettlementValues; stats?: SettlementInfo;
  disabled: boolean; unnamed?: boolean; onSave?: (settings: SettlementSettings) => Promise<boolean>;
}) {
  const initial = settlementSize(type, values), ticks = useId();
  const [population, setPopulation] = useState(String(initial.population));
  const [density, setDensity] = useState(String(initial.density));
  const [error, setError] = useState("");
  const pop = Number(population), den = Number(density);
  const valid = settlementSettingsSchema.safeParse({ population: pop, density: den }).success;

  async function save(nextPopulation = pop, nextDensity = den) {
    if (!onSave || disabled) return;
    if (!settlementSettingsSchema.safeParse({ population: nextPopulation, density: nextDensity }).success) {
      setError("Population must be 50–1,000,000; density must be 250–50,000 people/km².");
      return;
    }
    setError("");
    if (nextPopulation === initial.population && nextDensity === initial.density) return;
    const saved = await onSave({
      ...(nextPopulation === initial.population ? {} : { population: nextPopulation }),
      density: nextDensity === initial.density ? values.density ?? null : nextDensity,
    });
    if (!saved) { setPopulation(String(initial.population)); setDensity(String(initial.density)); }
  }

  return (
    <div className="map-settlement-controls">
      {onSave ? <>
        <label>Population{values.population == null && <span className="field-hint">{unnamed ? "Type default" : "Type default; analysis can estimate this on the location page."}</span>}
          <input type="number" min="50" max="1000000" step="1" value={population} disabled={disabled}
            onChange={(event) => setPopulation(event.currentTarget.value)} onBlur={() => void save()}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void save(); } }} />
          <input type="range" aria-label="Population" min="0" max="100" step="0.1" disabled={disabled}
            value={sliderPosition(valid ? pop : initial.population, 50, 1000000)}
            aria-valuetext={`${number(valid ? pop : initial.population)} people`}
            onChange={(event) => setPopulation(String(sliderValue(Number(event.currentTarget.value), 50, 1000000)))}
            onPointerUp={() => void save()} onKeyUp={(event) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) void save(); }} />
        </label>
        <label>Density (people/km²){values.density == null && <span className="field-hint">Type default</span>}
          <input type="number" min="250" max="50000" step="1" value={density} disabled={disabled}
            onChange={(event) => setDensity(event.currentTarget.value)} onBlur={() => void save()}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void save(); } }} />
          <input type="range" aria-label="Population density" min="0" max="100" step="0.1" list={ticks} disabled={disabled}
            value={sliderPosition(valid ? den : initial.density, 250, 50000)}
            aria-valuetext={`${number(valid ? den : initial.density)} people per square kilometre`}
            onChange={(event) => setDensity(String(sliderValue(Number(event.currentTarget.value), 250, 50000)))}
            onPointerUp={() => void save()} onKeyUp={(event) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) void save(); }} />
        </label>
        <datalist id={ticks}>{densityExamples.map((example) =>
          <option key={example.density} value={sliderPosition(example.density, 250, 50000)} label={`${example.label}: ${number(example.density)}`} />)}</datalist>
        <ul className="map-density-examples" aria-label="Illustrative density references">
          {densityExamples.map((example) => <li key={example.density}>
            <button type="button" className="map-control" disabled={disabled}
              onClick={() => { setDensity(String(example.density)); void save(pop, example.density); }}>
              {example.label}<small>{number(example.density)}/km²</small>
            </button>
          </li>)}
        </ul>
        <p className="muted small">Style examples, not historical limits. {unnamed ? "Make this a location to include it in analysis." : "Population is shared with the location page; your changes override analysis estimates."}</p>
        <button type="button" className="map-control" disabled={disabled} onClick={async () => {
          if (await onSave({ population: null, density: null })) {
            setPopulation(String(initial.population)); setDensity(String(initial.density)); setError("");
          }
        }}>{unnamed ? "Use type defaults" : "Use population estimate and default density"}</button>
      </> : <p>{number(initial.population)} people · {number(initial.density)}/km²</p>}
      <CityPlanControls values={values} disabled={disabled} onSave={onSave} />
      {stats ? <p className="muted" aria-live="polite">Area {area(stats.areaKm2)} km² · set by {number(stats.population)} people at {densityExamples.find((example) => example.density === stats.density)?.label.toLowerCase() ?? `${number(stats.density)}/km²`} density</p>
        : valid && <p className="muted" aria-live="polite">Target footprint: {area(pop / den)} km²</p>}
      {stats && stats.areaKm2 < stats.targetAreaKm2 * 0.95 && <p className="error" role="status">
        Only {area(stats.areaKm2)} km² formed: about {Math.floor(stats.areaKm2 * stats.density).toLocaleString("en-US")} people fit at this density. More connected land or different settings are needed.
      </p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
