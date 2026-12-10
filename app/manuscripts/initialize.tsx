"use client";

import { useActionState, useRef, useState } from "react";
import { createManuscriptProject, openManuscript } from "../actions";

export function InitializeManuscript() {
  const [title, setTitle] = useState("");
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
        <label>Project title<input name="title" value={title} onChange={(event) => setTitle(event.currentTarget.value)}
          required maxLength={160} disabled={creating || opening} /></label>
        <button type="submit" disabled={creating || opening}>{creating ? "Waiting for file explorer…" : "Create project"}</button>
      </form>
      {!project && <p className="muted">Choose the manuscript Markdown file first, then choose the parent folder.</p>}
      {message && <p className="error" role="alert">{message}</p>}
      {project && (
        <div className="initialize-result">
          <p role="status">Created project in <strong>{project.folder}</strong>.</p>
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
