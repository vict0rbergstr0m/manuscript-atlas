"use client";

import { useState } from "react";

export function BibleActions({ markdown, filename }: { markdown: string; filename: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setStatus("Markdown copied.");
    } catch {
      setStatus("The browser blocked copying. Use Download instead.");
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="manuscript-actions">
      <button type="button" onClick={() => void copy()}>Copy Markdown</button>
      <button type="button" className="manuscript-secondary" onClick={download}>Download .md</button>
      <p className="muted small" role="status">{status}</p>
    </div>
  );
}
