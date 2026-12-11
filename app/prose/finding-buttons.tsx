"use client";

import { useState } from "react";
import { useManuscriptEdit } from "../use-manuscript-edit";
import type { Editing } from "./words";

export function DismissButton({ editing, id, dismissed, about }: { editing: Editing; id: string; dismissed: boolean; about: string }) {
  const { busy, notice, save } = useManuscriptEdit();
  const action = dismissed ? "Restore" : "Dismiss";
  return (
    <>
      <button type="button" className="prose-chip-button" disabled={busy} aria-label={`${action} the note on “${about}”`}
        onClick={() => save("/prose-findings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...editing, id, dismissed: !dismissed }),
        }, `${action}d.`)}>{action}</button>
      <span role="status" className={notice?.error ? "error small" : "visually-hidden"}>{notice?.text}</span>
    </>
  );
}

/** The app never edits the manuscript: a rewrite can only be copied. */
export function CopyRewrite({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  return (
    <>
      <button type="button" className="prose-chip-button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus("Copied");
        } catch {
          setStatus("Select the text and copy it");
        }
      }}>Copy rewrite</button>
      <span role="status" className="small muted">{status}</span>
    </>
  );
}
