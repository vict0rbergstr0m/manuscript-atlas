"use client";

import { useState } from "react";
import { palette, type Look } from "../../../lib/character-colors";
import { useManuscriptEdit } from "../../use-manuscript-edit";

export function LookEditor({ editor, character, look }: {
  editor: { manuscript: string; revision: string };
  character: string;
  look: Look;
}) {
  const { busy, notice, save } = useManuscriptEdit();
  const [custom, setCustom] = useState(look.color);

  const change = (values: { color?: string | null; portrait?: null }, message: string) => save("/portrait", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...editor, character, ...values }),
  }, message);

  function upload(input: HTMLInputElement) {
    const image = input.files?.[0];
    if (!image) return;
    const body = new FormData();
    for (const [key, value] of Object.entries({ ...editor, character })) body.set(key, value);
    body.set("image", image);
    save("/portrait", { method: "POST", body }, "Portrait saved.");
    input.value = "";
  }

  return (
    <details className="record-edit look-editor">
      <summary>Colour and portrait</summary>
      <fieldset disabled={busy}>
        <legend>Colour</legend>
        <div className="swatches">
          {palette.map(([name, value]) => (
            <button key={value} type="button" className="swatch" style={{ background: value }} aria-label={name} title={name}
              aria-pressed={look.color === value} onClick={() => change({ color: value }, "Colour saved.")} />
          ))}
        </div>
        <div className="actions">
          <label className="swatch-custom">Custom <input type="color" value={custom} onChange={(event) => setCustom(event.target.value)} /></label>
          <button type="button" className="quiet-button" onClick={() => change({ color: custom }, "Colour saved.")}>Use this colour</button>
          <button type="button" className="quiet-button" disabled={look.color === look.auto}
            onClick={() => change({ color: null }, "Back to the automatic colour.")}>Automatic</button>
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Portrait</legend>
        <label>PNG, JPEG, or WebP, up to 5 MB
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => upload(event.target)} />
        </label>
        {look.portrait && (
          <button type="button" className="quiet-button" onClick={() => change({ portrait: null }, "Portrait removed. The file stays in the project folder.")}>
            Remove portrait
          </button>
        )}
      </fieldset>
      {notice && <p role={notice.error ? "alert" : "status"} className={notice.error ? "form-error" : "muted"}>{notice.text}</p>}
    </details>
  );
}
