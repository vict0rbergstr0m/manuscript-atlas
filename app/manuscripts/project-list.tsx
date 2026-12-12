"use client";

import { useActionState } from "react";
import { openManuscript, openProject } from "../actions";
import type { FoundProject } from "../../lib/projects";

/** The projects found in the bucket, one click each. */
export function ProjectList({ projects, active, demo }: { projects: FoundProject[]; active?: string; demo: string }) {
  const [error, open, opening] = useActionState(openProject, "");
  const [demoError, openDemo, openingDemo] = useActionState(openManuscript, "");
  return (
    <>
      {projects.length === 0 ? <p className="muted">No projects found. Start one from your chapter folder above.</p> : (
        <ul className="project-list">
          {projects.map((project) => (
            <li key={project.path}>
              <form action={open}>
                <input type="hidden" name="path" value={project.path} />
                <strong>{project.title}</strong>
                <span className="muted">{project.folder}{project.chapters === undefined ? "" : ` · ${project.chapters} ${project.chapters === 1 ? "chapter" : "chapters"}`}</span>
                <button type="submit" className="manuscript-secondary" disabled={opening || project.path === active}>
                  {project.path === active ? "Open now" : "Open"}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form action={openDemo} className="manuscript-actions">
        <input type="hidden" name="filename" value={demo} />
        <button type="submit" className="manuscript-secondary" disabled={openingDemo}>Show demo</button>
      </form>
      {error && <p className="error manuscript-picker-error" role="alert">{error}</p>}
      {demoError && <p className="error manuscript-picker-error" role="alert">{demoError}</p>}
    </>
  );
}
