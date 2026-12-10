"use client";

import { useActionState, useRef, useState } from "react";
import { createManuscriptProject, openManuscript } from "../actions";
import { RememberProject } from "./remember-project";

export function InitializeManuscript() {
  const [title, setTitle] = useState("");
  const [chooseChapters, setChooseChapters] = useState(false);
  const [setup, create, creating] = useActionState(createManuscriptProject, {});
  const [openError, open, opening] = useActionState(openManuscript, "");
  const [copyStatus, setCopyStatus] = useState("");
  const prompt = useRef<HTMLTextAreaElement>(null);
  const { project, message } = setup;

  async function copyPrompt(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus("Prompt copied.");
    } catch {
      prompt.current?.focus();
      prompt.current?.select();
      setCopyStatus("Prompt selected. Use your keyboard’s copy shortcut.");
    }
  }

  return (
    <details className="panel initialize-manuscript">
      <summary>Initialize manuscript</summary>
      <p className="muted">Create a Manuscript Atlas folder with an empty master JSON and prompts for your AI agent.</p>
      <form className="initialize-form" action={create} onSubmit={() => setCopyStatus("")}>
        <input type="hidden" name="chooseChapters" value={chooseChapters ? "on" : ""} />
        <label>Project title<input name="title" value={title} onChange={(event) => setTitle(event.currentTarget.value)}
          required maxLength={160} disabled={creating || opening} /></label>
        <button type="submit" disabled={creating || opening}>{creating ? "Waiting for file explorer…" : "Create project"}</button>
      </form>
      <label className="initialize-chapters">
        <input type="checkbox" checked={chooseChapters} disabled={creating || opening}
          onChange={(event) => setChooseChapters(event.currentTarget.checked)} />
        Choose a separate chapter files folder
      </label>
      {!project && <p className="muted">{chooseChapters
        ? "Choose the manuscript Markdown file, the chapter files folder, then the parent folder for the project."
        : "Atlas uses the Chapters folder beside the selected manuscript when present, or the manuscript’s own folder."}</p>}
      {message && <p className="error" role="alert">{message}</p>}
      {project && (
        <div className="initialize-result">
          <RememberProject id={project.filename} title={project.title} />
          <p role="status">Created project in <strong>{project.folder}</strong>.</p>
          <p>Chapter files folder <strong>{project.chapters}</strong></p>
          <label>Copy this prompt to your AI<textarea ref={prompt} rows={10} value={project.prompt} readOnly /></label>
          <div className="manuscript-actions">
            <button type="button" onClick={() => void copyPrompt(project.prompt)}>Copy prompt</button>
            <form action={open}>
              <input type="hidden" name="filename" value={project.filename} />
              <button type="submit" className="manuscript-secondary" disabled={creating || opening}>Open project</button>
            </form>
          </div>
          {copyStatus && <p className="muted" role="status">{copyStatus}</p>}
          {openError && <p className="error" role="alert">{openError}</p>}
          <p className="muted">You can refresh the Atlas after your AI fills in the master.</p>
        </div>
      )}
    </details>
  );
}
