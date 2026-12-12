"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { apply, prepare, restore } from "./actions";

export function PrepareForm({ filename, kind, label, secondary, backfill, places }: {
  filename: string; kind: "initial" | "update"; label: string; secondary?: boolean;
  /** "offer" shows the choice to read unchanged chapters too; "always" is a run just for that. */
  backfill?: "offer" | "always";
  /** "offer" shows the choice to have the AI read the book for place types, parents and conditions too; "always" is a run just for that. */
  places?: "offer" | "always";
}) {
  const [error, action, busy] = useActionState(prepare, "");
  return (
    <form action={action}>
      <input type="hidden" name="filename" value={filename} />
      <input type="hidden" name="kind" value={kind} />
      {backfill === "always" && <input type="hidden" name="backfill" value="on" />}
      {places === "always" && <input type="hidden" name="places" value="on" />}
      {places === "offer" && (
        <label className="upgrade-check">
          <input type="checkbox" name="places" />
          <span>Also propose place types, parents, conditions and population estimates (the AI reads the whole book for places)</span>
        </label>
      )}
      {backfill === "offer" && (
        <label className="upgrade-check">
          <input type="checkbox" name="backfill" />
          <span>Also add story details to unchanged chapters (the AI reads the whole book again)</span>
        </label>
      )}
      <button type="submit" className={secondary ? "manuscript-secondary" : undefined} disabled={busy}>
        {busy ? "Preparing…" : label}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

export function CopyPrompt({ prompt }: { prompt: string }) {
  const [status, setStatus] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus("Prompt copied.");
    } catch {
      box.current?.focus();
      box.current?.select();
      setStatus("Prompt selected. Use your keyboard’s copy shortcut.");
    }
  }
  return (
    <>
      <label>Give this prompt to your AI agent<textarea ref={box} rows={11} value={prompt} readOnly /></label>
      <div className="manuscript-actions">
        <button type="button" onClick={() => void copy()}>Copy prompt</button>
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    </>
  );
}

/** A shell command to copy, for the author's own computer. */
export function CopyCommand({ command, hint }: { command: string; hint: string }) {
  const [status, setStatus] = useState("");
  const box = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setStatus("Copied.");
    } catch {
      box.current?.focus();
      box.current?.select();
      setStatus("Selected. Use your keyboard’s copy shortcut.");
    }
  }
  return (
    <div className="stack">
      <label>{hint}<input ref={box} value={command} readOnly spellCheck={false} /></label>
      <div className="manuscript-actions">
        <button type="button" className="manuscript-secondary" onClick={() => void copy()}>Copy command</button>
        {status && <p className="muted" role="status">{status}</p>}
      </div>
    </div>
  );
}

export function ApplyForm({ filename, run, revision, needsConfirmation, blocked, effect, children }: {
  filename: string; run: string; revision: string; needsConfirmation: boolean; blocked: boolean; effect?: string; children?: ReactNode;
}) {
  const [error, action, busy] = useActionState(apply, "");
  return (
    <form action={action} className="stack">
      <input type="hidden" name="filename" value={filename} />
      <input type="hidden" name="run" value={run} />
      <input type="hidden" name="revision" value={revision} />
      {children}
      <section className="panel" aria-label="Apply">
        {needsConfirmation && !blocked && (
          <label className="upgrade-check">
            <input type="checkbox" name="ownEdits" required /> I made the changes to my files listed above, not the agent.
          </label>
        )}
        <p className="muted">{effect ?? "Applying backs up the current master to history/ and writes the new analysis. Your own files keep your edits."}</p>
        <button type="submit" disabled={busy || blocked}>{busy ? "Applying…" : "Apply"}</button>
        {blocked && <p className="error">Apply is blocked until the problems above are fixed.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </form>
  );
}

export function RestoreForm({ filename, backup, revision, label, what = "analysis" }:
  { filename: string; backup: string; revision: string; label: string; what?: string }) {
  const [error, action, busy] = useActionState(restore, "");
  return (
    <form action={action} onSubmit={(event) => {
      if (!window.confirm(`Replace the current ${what} with this backup? The current one is backed up first.`)) event.preventDefault();
    }}>
      <input type="hidden" name="filename" value={filename} />
      <input type="hidden" name="backup" value={backup} />
      <input type="hidden" name="revision" value={revision} />
      <button type="submit" className="manuscript-secondary" disabled={busy} aria-label={`Restore the backup ${label}`}>Restore</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
