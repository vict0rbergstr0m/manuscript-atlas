"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { MapEditor, Place } from "./map-data";

export type LocationDraft = { id: string; x: string; y: string };

export function draftPoint(draft: LocationDraft) {
  const x = Number(draft.x);
  const y = Number(draft.y);
  if (!draft.x.trim() || !draft.y.trim() || !Number.isFinite(x) || !Number.isFinite(y) ||
      x < 0 || x > 100 || y < 0 || y > 100) return null;
  return { x, y };
}

function locationDraft({ id, x, y }: Place): LocationDraft {
  return { id, x: String(x), y: String(y) };
}

export function MapEditControls({ editor, draft, setDraft }: {
  editor: MapEditor;
  draft: LocationDraft | null;
  setDraft: (draft: LocationDraft | null) => void;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const busy = saving || refreshing;

  async function save(request: RequestInit, message: string) {
    setSaving(true);
    setNotice(undefined);
    try {
      const response = await fetch("/map-image", request);
      const result = await response.json();
      if (!response.ok) {
        setNotice({ text: result.error ?? "The map edit could not be saved.", error: true });
        return;
      }

      setNotice({ text: message });
      refresh(() => router.refresh());
    } catch {
      setNotice({ text: "The map edit could not be saved. Try again.", error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel map-edit-panel" aria-label="Map editing">
      <div className="map-edit-buttons">
        <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>Upload map</button>
        <input ref={fileInput} type="file" accept=".png,.jpeg,.jpg,.webp" aria-label="Map image file" hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            const form = new FormData();
            form.set("image", file);
            form.set("manuscript", editor.manuscript);
            form.set("revision", editor.revision);
            void save({ method: "POST", body: form }, "Map background saved.");
          }} />
        <button type="button" className="map-control" disabled={busy || editor.locations.length === 0} aria-pressed={Boolean(draft)}
          onClick={() => {
            setNotice(undefined);
            setDraft(draft ? null : locationDraft(editor.locations[0]));
          }}>{draft ? "Close location editor" : "Edit locations"}</button>
      </div>
      {draft && (
        <form className="map-edit-form" onSubmit={(event) => {
          event.preventDefault();
          const point = draftPoint(draft);
          if (!point) return;
          void save({
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ manuscript: editor.manuscript, revision: editor.revision, locationId: draft.id, ...point }),
          }, "Location saved.");
        }}>
          <p>Click the map to position the selected place, or enter percentages from the top left.</p>
          <div className="map-edit-fields">
            <label>
              Location
              <select value={draft.id} disabled={busy} onChange={(event) => {
                const place = editor.locations.find(({ id }) => id === event.currentTarget.value);
                if (place) setDraft(locationDraft(place));
              }}>
                {editor.locations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label>X (%) <input type="number" step="any" min={0} max={100} required value={draft.x} disabled={busy}
              onChange={(event) => setDraft({ ...draft, x: event.currentTarget.value })} /></label>
            <label>Y (%) <input type="number" step="any" min={0} max={100} required value={draft.y} disabled={busy}
              onChange={(event) => setDraft({ ...draft, y: event.currentTarget.value })} /></label>
            <button type="submit" disabled={busy || !draftPoint(draft)}>Save location</button>
          </div>
        </form>
      )}
      {busy && <p className="muted" role="status">Saving map changes…</p>}
      {notice && !busy && <p className={notice.error ? "error" : "muted"} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
  );
}
