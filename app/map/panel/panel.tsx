import type { ReactNode } from "react";

export type PanelTab = "places" | "selected" | "map";
const tabs: [PanelTab, string][] = [["places", "Places"], ["selected", "Selected"], ["map", "Map"]];

/** The right panel: a column beside the map, or a sheet at the bottom of a narrow screen. Every tab stays mounted, so its scroll and drafts stay. */
export function Panel({ tab, onTab, open, onOpen, slides, selected, children }: {
  tab: PanelTab; onTab: (tab: PanelTab) => void; open: boolean; onOpen: (open: boolean) => void;
  /** The sheet animates when it opens and closes. */
  slides: boolean;
  /** Something is selected, which a dot on the Selected tab says while it is not showing. */
  selected: boolean;
  children: Record<PanelTab, ReactNode>;
}) {
  return (
    <aside className="map-panel" id="map-panel" aria-label="Map panel" data-open={open || undefined} data-slides={slides || undefined}>
      <button type="button" className="map-sheet-handle" aria-label={open ? "Collapse panel" : "Expand panel"} aria-expanded={open} onClick={() => onOpen(!open)}><span aria-hidden="true" /></button>
      <div className="map-tabs" role="tablist" aria-label="Panel">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`map-tab-${id}`} aria-selected={tab === id} aria-controls={`map-tabpanel-${id}`}
            onClick={() => { onTab(id); onOpen(true); }}>
            {label}{id === "selected" && selected && tab !== id && <i className="map-tab-dot" role="img" aria-label="something is selected" />}
          </button>
        ))}
      </div>
      {tabs.map(([id]) => (
        <div key={id} className="map-tabpanel" role="tabpanel" id={`map-tabpanel-${id}`} aria-labelledby={`map-tab-${id}`} hidden={tab !== id}>{children[id]}</div>
      ))}
    </aside>
  );
}
