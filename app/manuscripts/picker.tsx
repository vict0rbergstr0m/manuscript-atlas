"use client";

import { useActionState } from "react";
import { openManuscript } from "../actions";

export function ManuscriptPicker({ choices, active }: {
  choices: { value: string; label: string }[];
  active?: string;
}) {
  const [error, open, pending] = useActionState(openManuscript, "");

  return (
    <form action={open} className="manuscript-picker">
      <label>
        Manuscript
        <select name="filename" defaultValue={active ?? ""} required>
          <option value="" disabled>Choose a manuscript</option>
          {choices.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button disabled={pending}>{pending ? "Opening…" : "Open file"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
