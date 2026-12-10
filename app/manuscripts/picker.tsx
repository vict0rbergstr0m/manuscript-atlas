"use client";

import { useActionState } from "react";
import { openManuscript } from "../actions";

export function ManuscriptPicker({ files, active }: { files: string[]; active?: string }) {
  const [error, open, pending] = useActionState(openManuscript, "");

  return (
    <form action={open} className="manuscript-picker">
      <label>
        Manuscript JSON
        <select name="filename" defaultValue={active ?? ""} required>
          <option value="" disabled>Choose a file</option>
          {files.map((file) => <option key={file} value={file}>{file}</option>)}
        </select>
      </label>
      <button disabled={pending}>{pending ? "Opening…" : "Open file"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
