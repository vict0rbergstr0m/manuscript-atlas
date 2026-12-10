"use client";

import { useActionState, useEffect, useState } from "react";
import { browseManuscript, openManuscript } from "../actions";
import { importSavedProjects, readSavedProjects, savedProjectsChanged, type SavedProject } from "./saved-projects";

export function ManuscriptPicker({ previous, active, demo }: { previous: SavedProject[]; active?: string; demo: string }) {
  const [browseError, browse, browsing] = useActionState(browseManuscript, "");
  const [openError, open, opening] = useActionState(openManuscript, "");
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [choice, setChoice] = useState(active ?? "");
  const busy = browsing || opening;
  const selected = projects.some(({ id }) => id === choice) ? choice : "";

  useEffect(() => {
    function syncProjects() {
      setProjects(readSavedProjects());
    }
    window.addEventListener(savedProjectsChanged, syncProjects);
    window.addEventListener("storage", syncProjects);
    importSavedProjects(previous);
    syncProjects();
    return () => {
      window.removeEventListener(savedProjectsChanged, syncProjects);
      window.removeEventListener("storage", syncProjects);
    };
  }, [previous]);

  return (
    <>
      <div className="manuscript-actions">
        <form action={browse}>
          <button type="submit" disabled={busy}>{browsing ? "Waiting for file explorer…" : "Browse for JSON…"}</button>
        </form>
        <form action={open}>
          <input type="hidden" name="filename" value={demo} />
          <button type="submit" className="manuscript-secondary" disabled={busy}>Show demo</button>
        </form>
      </div>
      <form action={open} className="manuscript-picker">
        <label>
          Saved projects
          <select name="filename" value={selected} onChange={(event) => setChoice(event.currentTarget.value)}
            required disabled={busy || projects.length === 0}>
            <option value="" disabled>{projects.length ? "Choose a project" : "No saved projects yet"}</option>
            {projects.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <button type="submit" className="manuscript-secondary" disabled={busy || !selected}>Open saved project</button>
      </form>
      {browseError && <p className="error manuscript-picker-error" role="alert">{browseError}</p>}
      {openError && <p className="error manuscript-picker-error" role="alert">{openError}</p>}
    </>
  );
}
