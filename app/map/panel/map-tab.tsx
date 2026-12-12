import type { FormEvent, ReactNode } from "react";

/** The map itself: its size and noise, who is on it, what the rules did and the key. */
export function MapTab({ settings, characters, log }: {
  /** The size form, when the world map can be edited. */
  settings?: { width: string; height: string; busy: boolean; valid: boolean; onWidth: (value: string) => void; onHeight: (value: string) => void; onSubmit: (event: FormEvent) => void; onNoise: () => void };
  characters?: ReactNode;
  log: { level: string; text: string }[];
}) {
  return (
    <div className="map-tab-stack">
      {settings && (
        <section className="panel" aria-labelledby="map-settings-heading">
          <h3 id="map-settings-heading">Map settings</h3>
          <form className="map-form" onSubmit={settings.onSubmit}>
            <label>Map width in km
              <input type="number" min="1" max="100000" step="any" value={settings.width} disabled={settings.busy} onChange={(event) => settings.onWidth(event.currentTarget.value)} />
            </label>
            <label>Map height in km
              <input type="number" min="1" max="100000" step="any" value={settings.height} disabled={settings.busy} onChange={(event) => settings.onHeight(event.currentTarget.value)} />
            </label>
            <p className="muted">The sheet takes this shape. Changing it stretches the map: places keep their percentages, so they move with it.</p>
            <div className="map-edit-buttons">
              <button type="submit" disabled={settings.busy || !settings.valid}>Save size</button>
              <button type="button" className="map-control" disabled={settings.busy} onClick={settings.onNoise}>New terrain noise</button>
            </div>
          </form>
        </section>
      )}
      {characters}
      <section className="panel" aria-labelledby="map-rules-heading">
        <h3 id="map-rules-heading">What the rules did</h3>
        {log.length > 0 ? (
          <ul className="map-rules" role="list">
            {log.map(({ level, text }, at) => <li key={at} data-level={level}>{level === "warn" && <span className="eyebrow">Warning · </span>}{text}</li>)}
          </ul>
        ) : <p className="muted">Nothing yet. Give locations a type and place them, and the map follows.</p>}
      </section>
      <section className="panel map-key" aria-label="Key">
        <span><i aria-hidden="true" /> Known in chapter</span>
        <span><i aria-hidden="true" /> Last known</span>
      </section>
    </div>
  );
}
