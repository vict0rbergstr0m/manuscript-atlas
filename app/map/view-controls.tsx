"use client";

import { useEffect, useRef, useState } from "react";
import { LayersIcon } from "./icons";
import { LABEL_SIZES } from "./label-layout";

/** Zoom, reset and the layers popover, floating at the bottom right of the map. */
export function ViewControls({ canZoomOut, canZoomIn, onZoomOut, onZoomIn, onReset, borders, onBorders, people, onPeople, seaLife, onSeaLife, alive, onAlive, iconSize, onIconSize, labelSize, onLabelSize }: {
  canZoomOut: boolean; canZoomIn: boolean; onZoomOut: () => void; onZoomIn: () => void; onReset: () => void;
  /** Left out when the map has no borders (or, for people, nobody standing on it). */
  borders?: boolean; onBorders: (on: boolean) => void;
  people?: boolean; onPeople: (on: boolean) => void;
  /** The ships and sea creatures (left out on a city's map). */
  seaLife?: boolean; onSeaLife: (on: boolean) => void;
  /** The moving life: carts, boats, birds and animals (left out on a city's map). */
  alive?: boolean; onAlive: (on: boolean) => void;
  iconSize: number; onIconSize: (value: number) => void;
  labelSize: number; onLabelSize: (value: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  return (
    <div className="map-view-controls map-overlay" role="group" aria-label="Map view" ref={box} onPointerDown={(event) => event.stopPropagation()}>
      {open && (
        <div className="map-layers" role="group" aria-label="Layers">
          {borders !== undefined && <button type="button" className="map-control" aria-pressed={borders} onClick={() => onBorders(!borders)}>Borders</button>}
          {people !== undefined && <button type="button" className="map-control" aria-pressed={people} onClick={() => onPeople(!people)}>Characters</button>}
          {seaLife !== undefined && <button type="button" className="map-control" aria-pressed={seaLife} onClick={() => onSeaLife(!seaLife)}>Ships and sea creatures</button>}
          {alive !== undefined && <button type="button" className="map-control" aria-pressed={alive} onClick={() => onAlive(!alive)}>Life</button>}
          <label className="map-icon-size">Icon size
            <input type="range" aria-label="Icon size" min="25" max="200" step="5" value={iconSize}
              aria-valuetext={`${iconSize}% of default size`} onChange={(event) => onIconSize(Number(event.currentTarget.value))} />
            <output aria-hidden="true">{iconSize}%</output>
          </label>
          <label className="map-icon-size">Label size
            <input type="range" aria-label="Label size" min={LABEL_SIZES.min} max={LABEL_SIZES.max} step={LABEL_SIZES.step} value={labelSize}
              aria-valuetext={`${labelSize}% of default size`} onChange={(event) => onLabelSize(Number(event.currentTarget.value))} />
            <output aria-hidden="true">{labelSize}%</output>
          </label>
        </div>
      )}
      <div className="map-view-row">
        <button type="button" className="map-control map-layers-toggle" aria-expanded={open} aria-label="Layers" title="Layers" aria-pressed={open} onClick={() => setOpen(!open)}><LayersIcon /></button>
        <button type="button" className="map-control" aria-label="Zoom out" disabled={!canZoomOut} onClick={onZoomOut}>−</button>
        <button type="button" className="map-control" aria-label="Zoom in" disabled={!canZoomIn} onClick={onZoomIn}>+</button>
        <button type="button" className="map-control" onClick={onReset}>Reset</button>
      </div>
    </div>
  );
}
