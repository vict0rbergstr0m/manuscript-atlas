"use client";

import { useActionState } from "react";
import { browseManuscript, openManuscript } from "../actions";

export function ManuscriptPicker({ files, active, demo }: { files: string[]; active?: string; demo: string }) {
  const [browseError, browse, browsing] = useActionState(browseManuscript, "");
  const [openError, open, opening] = useActionState(openManuscript, "");
  const busy = browsing || opening;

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
      {files.length > 0 && (
        <form action={open} className="manuscript-picker">
          <label>
            Vault files
            <select name="filename" defaultValue={active && files.includes(active) ? active : ""} required>
              <option value="" disabled>Choose a vault file</option>
              {files.map((file) => <option key={file} value={file}>{file}</option>)}
            </select>
          </label>
          <button type="submit" className="manuscript-secondary" disabled={busy}>Open vault file</button>
        </form>
      )}
      {browseError && <p className="error manuscript-picker-error" role="alert">{browseError}</p>}
      {openError && <p className="error manuscript-picker-error" role="alert">{openError}</p>}
    </>
  );
}
