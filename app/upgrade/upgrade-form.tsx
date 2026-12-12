"use client";

import { useActionState, useState, useTransition } from "react";
import type { loadUpgradePreview } from "../../lib/upgrade-project";
import { previewUpgradeFolder, upgradeManuscript } from "../actions";
import { browseFolder } from "../setup/actions";

type Plan = Awaited<ReturnType<typeof loadUpgradePreview>>;

const shortName = (file: string) => file.split("/").at(-1);

export function UpgradeForm({ filename, folder, master, plan: first, folders }: {
  /** On a server, folders to suggest instead of a file dialog. */
  folders?: string[];
  filename: string;
  folder: string;
  master: string;
  plan: Plan;
}) {
  const [error, upgrade, upgrading] = useActionState(upgradeManuscript, "");
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [protect, setProtect] = useState(true);
  const [plan, setPlan] = useState(first);
  const [chosen, setChosen] = useState(first.folderPath);
  const [allowed, setAllowed] = useState(false);
  const [folderError, setFolderError] = useState("");
  const [checking, startCheck] = useTransition();
  const { counts, chapters, unconfirmed, categories } = plan;
  const listed = chosen === plan.folderPath && !plan.folderMessage;
  const picked = new Set(Object.values(picks));
  const stem = master.replace(/\.json$/i, "");

  function checkFolder(selected: string) {
    setChosen(selected);
    setAllowed(false);
    setFolderError("");
    startCheck(async () => {
      const result = await previewUpgradeFolder(filename, selected.trim());
      if (result.error !== undefined) return setFolderError(result.error);
      setPicks({});
      setPlan(result.plan);
      setChosen(result.plan.folderPath);
    });
  }

  function browse() {
    setFolderError("");
    startCheck(async () => {
      const result = await browseFolder("chapters");
      if ("error" in result) setFolderError(result.error);
      else if (result.path) checkFolder(result.path);
    });
  }

  return (
    <form action={upgrade} className="upgrade-form">
      <input type="hidden" name="filename" value={filename} />
      <input type="hidden" name="revision" value={plan.revision} />
      <section className="panel">
        <h2>What will happen</h2>
        <p>This is a preview. Nothing is written until you choose Upgrade.</p>
        <ul>
          <li>The current <strong>{master}</strong> is copied to <strong>history</strong> in {folder}.</li>
          <li><strong>{stem}.setup.json</strong> gets the chapter list and categories.</li>
          <li><strong>{stem}.author.json</strong> gets the map ({counts.mapLocations} pins), {counts.placeDescriptions} place descriptions, and map overrides in {counts.chaptersWithMapOverrides} chapters.</li>
          <li>All IDs stay: {counts.chapters} chapters, {counts.scenes} scenes, {counts.characters} characters, {counts.plotlines} plotlines, {counts.glossary} glossary entries.</li>
        </ul>
        <label className="upgrade-check">
          <input type="checkbox" name="protect" checked={protect} onChange={(event) => setProtect(event.currentTarget.checked)} />
          <span>Protect {counts.glossary} glossary entries, tags on {counts.taggedPlots} plotlines, and aliases for {counts.placeAliases} places as my own edits. The master does not record who wrote them.</span>
        </label>
      </section>
      <section className="panel upgrade-folder">
        <h2>Chapter folder</h2>
        <p>Check that this is where your chapter files are. The app will only read them, and only after you allow it.</p>
        <label htmlFor="chapter-folder">Folder</label>
        <div className="upgrade-folder-row">
          <input id="chapter-folder" value={chosen} spellCheck={false} list={folders && "atlas-folders"} onChange={(event) => {
            setChosen(event.currentTarget.value);
            setAllowed(false);
          }} onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            checkFolder(chosen);
          }} />
          {!folders && <button type="button" onClick={browse} disabled={checking}>Browse…</button>}
          <button type="button" onClick={() => checkFolder(chosen)} disabled={checking || !chosen.trim()}>Use this folder</button>
        </div>
        {folderError && <p className="error" role="alert">{folderError}</p>}
        {!folderError && plan.folderMessage && <p className="error">{plan.folderMessage}</p>}
        {listed && plan.outside.length > 0 && (
          <p className="error">
            {plan.outside.length === 1 ? "1 chapter file is" : `${plan.outside.length} chapter files are`} missing or outside
            this folder and would show as missing: {plan.outside.slice(0, 5).map(shortName).join(", ")}
            {plan.outside.length > 5 && ", …"}
          </p>
        )}
        {folders && <datalist id="atlas-folders">{folders.map((entry) => <option key={entry} value={entry} />)}</datalist>}
        <input type="hidden" name="folder" value={plan.folderPath} />
        <label className="upgrade-check">
          <input type="checkbox" name="allow" required checked={allowed && listed} disabled={!listed}
            onChange={(event) => setAllowed(event.currentTarget.checked)} />
          <span>Let Manuscript Atlas read the chapter files in <strong>{plan.folderPath}</strong></span>
        </label>
      </section>
      <section className="panel">
        <h2>Chapters in reading order</h2>
        <ol>
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <strong>{chapter.title}</strong>{" "}
              {chapter.files.length > 0
                ? <span className="muted">{chapter.files.map(shortName).join(" + ")}</span>
                : (
                  <label>File
                    <select name={`pick:${chapter.id}`} value={picks[chapter.id] ?? ""} onChange={(event) => {
                      const value = event.currentTarget.value;
                      setPicks((previous) => ({ ...previous, [chapter.id]: value }));
                    }}>
                      <option value="">No file</option>
                      {unconfirmed.map((file) => (
                        <option key={file} value={file} disabled={picked.has(file) && picks[chapter.id] !== file}>{shortName(file)}</option>
                      ))}
                    </select>
                  </label>
                )}
            </li>
          ))}
        </ol>
      </section>
      {unconfirmed.some((file) => !picked.has(file)) && (
        <section className="panel">
          <h2>Unconfirmed files</h2>
          <p className="muted">These are in the chapter folder but belong to no chapter. They stay out of the chapter list.</p>
          <ul>{unconfirmed.filter((file) => !picked.has(file)).map((file) => <li key={file}>{shortName(file)}</li>)}</ul>
        </section>
      )}
      {categories.length > 0 && (
        <section className="panel">
          <h2>Categories</h2>
          <ul>{categories.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
        </section>
      )}
      <p className="muted">Afterwards, prepare AI runs on the Updates page. Old Initial.md, Update.md, and Agent guide.md files are no longer used.</p>
      <button type="submit" disabled={upgrading || checking || !allowed || !listed}>{upgrading ? "Upgrading…" : "Upgrade"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
