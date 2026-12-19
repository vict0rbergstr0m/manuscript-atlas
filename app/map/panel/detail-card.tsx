"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Tint } from "../../../lib/schema/tints";
import { TintControl } from "../tint-control";
import { QuarterControl } from "../quarter-control";
import type { QuarterKind } from "../../../lib/schema/settlement";
import { WallShapeControl } from "../wall-shape-control";

const storageKey = "atlas-map-card-sections";
/** Open when nothing is remembered. Roads and walls and the appearances are the ones that are looked at least. */
const openByDefault: Record<string, boolean> = { basics: true, shape: true, settlement: true, roads: false, conditions: true, appearances: false };

function loadSections(): Record<string, boolean> {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

function Section({ id, title, open, onToggle, children }: { id: string; title: string; open: boolean; onToggle: (id: string, open: boolean) => void; children: ReactNode }) {
  return (
    <details className="map-card-section" open={open} onToggle={(event) => { if (event.currentTarget.open !== open) onToggle(id, event.currentTarget.open); }}>
      <summary>{title}</summary>
      <div className="map-card-body">{children}</div>
    </details>
  );
}

export type ReachProps = { value: number; /** "Size" for a landmark of a city, with its own range. */ label?: string; min?: number; max?: number; /** A step, and a unit the value is read in (a district's size in metres); `auto` is what 0 reads as. */ step?: number; unit?: string; auto?: string; disabled: boolean; onDraft: (value: number) => void; onSave: () => void; onDefault?: () => void };
export type BlobProps = {
  /** The size of each extra blob, as shown (a slider being moved shows its draft). */
  sizes: number[]; disabled: boolean; max: number;
  /** A settlement's blobs only guide its shape. */
  guide?: number; settlement: boolean;
  onAdd: () => void; onDraft: (index: number, value: number) => void; onSave: (index: number) => void; onRemove: (index: number) => void;
};

function ReachControl({ value, label, min = 1, max = 50, step = 0.5, unit, auto = "auto", disabled, onDraft, onSave, onDefault }: ReachProps) {
  return (
    <div className="map-card-fields">
      <label>{label ? `${label}: ${value ? `${unit ? "~" : ""}${value.toLocaleString("en-US")}${unit ? ` ${unit}` : ""}` : auto}` : `Reach: ${value}% of the width`}
        <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
          onChange={(event) => onDraft(Number(event.currentTarget.value))} onPointerUp={onSave} onKeyUp={onSave} />
      </label>
      {onDefault && <button type="button" className="map-control" disabled={disabled} onClick={onDefault}>{label ? `Default ${label.toLowerCase()}` : "Default reach"}</button>}
    </div>
  );
}

function BlobControls({ sizes, disabled, max, guide, settlement, onAdd, onDraft, onSave, onRemove }: BlobProps) {
  return (
    <div className="map-blobs">
      {settlement && <p className="muted small">Blobs shape the town; its size comes from population and density.</p>}
      <div className="map-edit-buttons">
        <button type="button" className="map-control" disabled={disabled || sizes.length >= max} onClick={onAdd}>Add blob</button>
      </div>
      {sizes.length > 0 && (
        <ul className="map-blob-list" role="list">
          {sizes.map((size, index) => (
            <li key={index}>
              <label>Blob {index + 2}: {Number(size.toPrecision(3))}% of the width
                <input type="range" min={guide ? Math.min(size, Math.max(0.000001, guide / 10)) : Math.min(0.5, size)}
                  max={guide ? Math.min(24, Math.max(size, guide * 4)) : 24} step={guide ? "any" : "0.5"} value={size} disabled={disabled}
                  onChange={(event) => onDraft(index, Number(event.currentTarget.value))}
                  onPointerUp={() => onSave(index)} onKeyUp={() => onSave(index)} />
              </label>
              <button type="button" className="map-control" disabled={disabled} onClick={() => onRemove(index)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type RoadProps = {
  autoRoads?: { checked: boolean; onChange: (on: boolean) => void };
  wall?: { checked: boolean; onChange: (on: boolean) => void };
  /** How smooth the ground and wall of a district are; set for every district, walled or not. */
  wallShape?: { value?: number; onChange: (value: number | null) => void };
  /** The colour of a district in the city view; `value` is the author's choice. */
  character?: { quarter?: QuarterKind; ruined?: boolean; inherited: { quarter: QuarterKind; ruined: boolean }; onChange: (change: { quarter?: QuarterKind | null; ruined?: boolean | null }) => void };
  tint?: { value?: Tint; onChange: (value: Tint | null) => void };
  /** The wall of the place's district or city runs through its spot. */
  onWall?: { checked: boolean; onChange: (on: boolean) => void };
  /** What a crossroads does. */
  crossroads?: boolean;
  disabled: boolean;
};

function RoadControls({ autoRoads, wall, wallShape, character, tint, onWall, crossroads, disabled }: RoadProps) {
  return (
    <>
      {autoRoads && (
        <div className="map-road-control">
          <label><input type="checkbox" checked={autoRoads.checked} disabled={disabled} onChange={(event) => autoRoads.onChange(event.currentTarget.checked)} />Automatic roads</label>
          <p className="muted small">Switch off to leave this place out of generated world-map connections. Manual roads and roads passing nearby are still allowed.</p>
        </div>
      )}
      {wall && (
        <div className="map-road-control">
          <label><input type="checkbox" checked={wall.checked} disabled={disabled} onChange={(event) => wall.onChange(event.currentTarget.checked)} />Has its own wall</label>
          <p className="muted small">Draws a wall around this district inside the city wall, with gates where main streets cross it. Visible in the city view.</p>
        </div>
      )}
      {wallShape && <WallShapeControl value={wallShape.value} disabled={disabled} onSave={wallShape.onChange} />}
      {tint && <TintControl value={tint.value} disabled={disabled} onSave={tint.onChange} />}
      {character && disabled && <p className="map-road-control">{character.quarter ?? character.inherited.quarter} quarter{(character.ruined ?? character.inherited.ruined) ? ", in ruins" : ""}{character.quarter === undefined ? " (as the city)" : ""}.</p>}
      {character && !disabled && <QuarterControl value={character.quarter} ruined={character.ruined} inherited={character.inherited} disabled={disabled} onSave={character.onChange} />}
      {onWall && (
        <div className="map-road-control">
          <label><input type="checkbox" checked={onWall.checked} disabled={disabled} onChange={(event) => onWall.onChange(event.currentTarget.checked)} />On the wall</label>
          <p className="muted small">The wall of its district, or of the city, bends to run through this place: a bastion, or broken where its footprint stands. Drag the place to move the wall. Nothing changes where there is no wall.</p>
        </div>
      )}
      {crossroads && <p className="muted small">Roads prefer to pass through this junction when the terrain-cost detour is at most 35%. Drag it to guide nearby routes, or connect it manually. It does not create land or force a road.</p>}
    </>
  );
}

/**
 * The card of a selected place or unnamed feature. They share their sections: Basics, Shape & size, Settlement, Roads & walls, Conditions and Appearances;
 * a section that has nothing to show is left out, and the ones the author closed stay closed.
 */
export function DetailCard({ selectionKey, label, title, basics, reach, blobs, settlement, roads, conditions, appearances, actions, children }: {
  /** Changes when something else is selected, and the card goes back to its top. */
  selectionKey: string;
  label: string;
  title: ReactNode;
  basics?: ReactNode;
  reach?: ReachProps;
  blobs?: BlobProps;
  settlement?: ReactNode;
  roads?: RoadProps;
  conditions?: ReactNode;
  appearances?: ReactNode;
  /** The map of the city, for a city, town or port. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const card = useRef<HTMLElement>(null);
  const [sections, setSections] = useState<Record<string, boolean>>({});
  useEffect(() => setSections(loadSections()), []);
  useEffect(() => { card.current?.closest(".map-tabpanel")?.scrollTo({ top: 0 }); }, [selectionKey]);
  const open = (id: string) => sections[id] ?? openByDefault[id];
  function toggle(id: string, value: boolean) {
    setSections((previous) => {
      const next = { ...previous, [id]: value };
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  }
  const shape = reach || blobs, roadsShown = roads && (roads.autoRoads || roads.wall || roads.wallShape || roads.tint || roads.character || roads.onWall || roads.crossroads);
  const part = (id: string, name: string, content: ReactNode) => <Section id={id} title={name} open={open(id)} onToggle={toggle}>{content}</Section>;

  return (
    <section className="panel map-place-card" id="map-place-card" aria-label={label} ref={card}>
      <header>
        <h3>{title}</h3>
      </header>
      {basics && part("basics", "Basics", basics)}
      {shape && part("shape", "Shape & size", <>{reach && <ReachControl {...reach} />}{blobs && <BlobControls {...blobs} />}</>)}
      {settlement && part("settlement", "Settlement", settlement)}
      {roadsShown && part("roads", "Roads & walls", <RoadControls {...roads} />)}
      {conditions && part("conditions", "Conditions", conditions)}
      {appearances && part("appearances", "Appearances", appearances)}
      {actions}
      {children}
    </section>
  );
}
