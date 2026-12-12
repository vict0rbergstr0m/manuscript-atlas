"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import type { FileInfo } from "../../lib/chapter-inventory";
import type { ProjectSettings } from "../../lib/project-setup";
import { defaultCategories, fitPlotDescription, missingDefaults } from "../../lib/schema/default-categories";
import { duplicateNumbers, parseChapterName, proposedRows, type ChapterRow } from "../../lib/schema/chapters";
import type { SetupInput } from "../../lib/schema/setup-input";
import { openManuscript } from "../actions";
import { RememberProject } from "../manuscripts/remember-project";
import { browseFolder, createNewProject, listNewChapters, listProjectFolder, saveSettings } from "./actions";

/** `suggested` marks a default offered by the wizard: it is unticked rather than removed. */
type Category = { key: string; id?: string; name: string; description: string; included: boolean; suggested?: boolean };
type Created = { title: string; folder: string; filename: string };

const steps = ["Project", "Chapter folder", "Chapters", "Categories", "Guidance", "Review"];
const number = new Intl.NumberFormat("en");
const shortName = (file: string) => file.split("/").at(-1)!;
const splitWords = (value: string) => [...new Set(value.split(/[\n,]/).map((word) => word.trim()).filter(Boolean))];

/** The new-project wizard, and with `project`, the same fields as one settings page. With `folders` (on a server) the folder fields suggest them instead of opening a file dialog. */
export function SetupForm({ filename, project, folders }: { filename?: string; project?: ProjectSettings; folders?: string[] }) {
  const settings = Boolean(project);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState(project?.title ?? "");
  const [parent, setParent] = useState("");
  const [folder, setFolder] = useState(project?.chapterFolder ?? "");
  /** The folder (and, for a new project, save location) the list was made from. */
  const [listedFrom, setListedFrom] = useState(project ? JSON.stringify(["", project.chapterFolder]) : "");
  const [chosenFolder, setChosenFolder] = useState<string>();
  const [projectFolder, setProjectFolder] = useState(project?.projectFolder ?? "");
  const [files, setFiles] = useState<FileInfo[]>(project?.files ?? []);
  const [rows, setRows] = useState<ChapterRow[]>(project?.rows ?? []);
  const [categories, setCategories] = useState<Category[]>(project
    ? project.categories.map((entry) => ({ ...entry, key: entry.id, included: true }))
    : defaultCategories.map(({ name, description, ticked }) => ({ key: name, name, description, included: ticked, suggested: true })));
  const [guidance, setGuidance] = useState(project?.guidance ?? { premise: "", intentionalStyle: "", doNotInfer: "", voiceReferenceKeys: [] });
  const [watchWords, setWatchWords] = useState(project?.watchWords.join("\n") ?? "");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const [created, setCreated] = useState<Created>();
  const nextKey = useRef(0);

  const info = new Map(files.map((entry) => [entry.file, entry]));
  const repeated = duplicateNumbers(files.map(({ file }) => file));
  const included = rows.filter((row) => row.included);
  const words = (list: string[]) => list.reduce((total, file) => total + (info.get(file)?.words ?? 0), 0);
  const totalWords = included.reduce((total, row) => total + words(row.files), 0);
  const listKey = JSON.stringify([parent.trim(), folder.trim()]);
  const chosen = categories.filter((category) => category.included);
  const offered = settings ? missingDefaults(categories) : [];

  function input(): SetupInput {
    return {
      title,
      chapters: rows,
      categories: chosen.filter(({ name, description }) => name.trim() || description.trim())
        .map(({ id, name, description }) => ({ id, name, description })),
      guidance: { ...guidance, voiceReferenceKeys: guidance.voiceReferenceKeys.filter((key) => included.some((row) => row.key === key)) },
      watchWords: splitWords(watchWords),
    };
  }

  function browse(kind: "parent" | "chapters") {
    setError("");
    start(async () => {
      const result = await browseFolder(kind);
      if ("error" in result) setError(result.error);
      else if (result.path) (kind === "parent" ? setParent : setFolder)(result.path);
    });
  }

  /** New project: list the folder, unless the list already comes from it. */
  function listChapters() {
    if (!parent.trim() || !folder.trim()) return setError("Enter both folders.");
    if (listKey === listedFrom) return go(2);
    setError("");
    start(async () => {
      const result = await listNewChapters(parent.trim(), folder.trim());
      if ("error" in result) return setError(result.error);
      if (!result.files.length) return setError("That folder has no Markdown files of its own. Subfolders are not searched.");
      setFiles(result.files);
      setRows(proposedRows(result.files.map(({ file }) => file)));
      setProjectFolder(result.projectFolder);
      setGuidance((previous) => ({ ...previous, voiceReferenceKeys: [] }));
      setListedFrom(listKey);
      go(2);
    });
  }

  /** Settings: switch chapter folders, matching files by name. */
  function changeFolder() {
    setError("");
    start(async () => {
      const result = await listProjectFolder(filename!, folder.trim());
      if ("error" in result) return setError(result.error);
      const byName = new Map(result.files.map(({ file }) => [shortName(file), file]));
      const moved = (file: string) => byName.get(shortName(file)) ?? file;
      const kept = rows.map((row) => ({ ...row, files: row.files.map(moved) }));
      const used = new Set(kept.flatMap((row) => row.files));
      const added = proposedRows(result.files.map(({ file }) => file).filter((file) => !used.has(file)))
        .map((row) => ({ ...row, included: false }));
      setRows([...kept, ...added]);
      setFiles([...result.files, ...files.filter(({ file }) => !result.files.some((entry) => entry.file === file))]);
      setChosenFolder(result.folder);
      setFolder(result.folder);
    });
  }

  function go(next: number) {
    setError("");
    setStep(next);
    window.scrollTo(0, 0);
  }

  function next() {
    if (step === 0 && (!title.trim() || !parent.trim())) return setError("Enter a title and a folder to save the project in.");
    if (step === 1) return listChapters();
    if (step === 2) {
      if (!included.length) return setError("Include at least one chapter.");
      if (included.some((row) => !row.title.trim())) return setError("Every included chapter needs a title.");
    }
    if (step === 3 && chosen.some(({ name, description }) => !name.trim() && description.trim())) {
      return setError("Name every category that has a description.");
    }
    go(step + 1);
  }

  function submit() {
    setError("");
    start(async () => {
      if (settings) {
        const result = await saveSettings(filename!, project!.revision, input(), chosenFolder);
        if (result && "error" in result) setError(result.error);
        return;
      }
      const result = await createNewProject(parent.trim(), folder.trim(), input());
      if ("error" in result) setError(result.error);
      else setCreated(result.project);
    });
  }

  function update(index: number, change: Partial<ChapterRow>) {
    setRows(rows.map((row, at) => at === index ? { ...row, ...change } : row));
  }

  function move(index: number, by: -1 | 1) {
    const moved = [...rows];
    [moved[index], moved[index + by]] = [moved[index + by], moved[index]];
    setRows(moved);
  }

  function mergeUp(index: number) {
    const target = rows[index - 1];
    setRows(rows.flatMap((row, at) => at === index ? []
      : at === index - 1 ? [{ ...target, included: true, files: [...target.files, ...rows[index].files] }] : [row]));
  }

  function split(index: number) {
    const row = rows[index];
    const [first, ...others] = row.files;
    setRows(rows.flatMap((entry, at) => at === index ? [
      { ...row, files: [first] },
      ...others.map((file) => ({ key: file, title: parseChapterName(file).title, files: [file], included: true })),
    ] : [entry]));
  }

  if (created) return <CreatedProject project={created} />;

  const show = (index: number) => settings || step === index;
  const folderFields = (
    <div className="setup-path">
      <label>Chapter folder
        <input value={folder} onChange={(event) => setFolder(event.currentTarget.value)} placeholder={folders ? "/Chapters" : "/home/you/Book/Chapters"} list={folders && "atlas-folders"} spellCheck={false} />
      </label>
      {!folders && <button type="button" className="manuscript-secondary" disabled={busy} onClick={() => browse("chapters")}>Browse…</button>}
      {settings && (
        <button type="button" className="manuscript-secondary" disabled={busy || !folder.trim()} onClick={changeFolder}>Use this folder</button>
      )}
    </div>
  );

  return (
    <form className="setup-form" noValidate onSubmit={(event) => {
      event.preventDefault();
      if (!settings && step < steps.length - 1) next();
      else submit();
    }}>
      {!settings && (
        <ol className="setup-steps" aria-label="Setup steps">
          {steps.map((name, index) => <li key={name} aria-current={index === step ? "step" : undefined}>{name}</li>)}
        </ol>
      )}

      {folders && <datalist id="atlas-folders">{folders.map((entry) => <option key={entry} value={entry} />)}</datalist>}
      {show(0) && (
        <section className="panel">
          <h2>Project</h2>
          <label>Title<input value={title} maxLength={160} onChange={(event) => setTitle(event.currentTarget.value)} /></label>
          {settings ? <p className="muted">Saved in {projectFolder}</p> : (
            <>
              <div className="setup-path">
                <label>Save the project in
                  <input value={parent} onChange={(event) => setParent(event.currentTarget.value)} placeholder={folders ? "/" : "/home/you/Book"} list={folders && "atlas-folders"} spellCheck={false} />
                </label>
                {!folders && <button type="button" className="manuscript-secondary" disabled={busy} onClick={() => browse("parent")}>Browse…</button>}
              </div>
              <p className="muted">A new <strong>Manuscript Atlas</strong> folder is created there.</p>
            </>
          )}
        </section>
      )}

      {!settings && step === 1 && (
        <section className="panel">
          <h2>Chapter folder</h2>
          {folderFields}
          <p className="muted">Each Markdown file directly in this folder is offered as a chapter. Subfolders, such as an archive, are skipped.</p>
        </section>
      )}

      {show(2) && (
        <section className="panel">
          <h2>Chapters</h2>
          {settings && (
            <>
              {project!.folderMessage && !chosenFolder && <p className="error">{project!.folderMessage}</p>}
              {folderFields}
            </>
          )}
          <p className="muted">
            In reading order. {included.length} included, {number.format(totalWords)} words. Merge joins a file into the chapter above it.
          </p>
          <ol className="setup-chapters">
            {rows.map((row, index) => {
              const flags = row.files.flatMap((file) => {
                const { number: chapter } = parseChapterName(file);
                if (!info.has(file) || info.get(file)!.words === undefined) return [`${shortName(file)} cannot be read`];
                if (chapter === undefined) return ["No chapter number in the file name"];
                return repeated.has(chapter) ? [`Number ${chapter} is used by more than one file`] : [];
              });
              const label = row.title || shortName(row.files[0] ?? "chapter");
              return (
                <li key={row.key} className={row.included ? undefined : "setup-excluded"}>
                  <input type="checkbox" checked={row.included} disabled={!row.files.length} aria-label={`Include ${label}`}
                    onChange={(event) => update(index, { included: event.currentTarget.checked })} />
                  <div className="setup-chapter">
                    <input value={row.title} aria-label={`Title of chapter ${index + 1}`} maxLength={200}
                      onChange={(event) => update(index, { title: event.currentTarget.value })} />
                    <p className="muted small">
                      {row.files.length ? `${row.files.map(shortName).join(" + ")} · ${number.format(words(row.files))} words` : "No file"}
                    </p>
                    {[...new Set(flags)].map((flag) => <p key={flag} className="setup-flag">{flag}</p>)}
                  </div>
                  <div className="setup-row-actions">
                    <button type="button" className="manuscript-secondary" disabled={index === 0} aria-label={`Move ${label} up`}
                      onClick={() => move(index, -1)}>↑</button>
                    <button type="button" className="manuscript-secondary" disabled={index === rows.length - 1} aria-label={`Move ${label} down`}
                      onClick={() => move(index, 1)}>↓</button>
                    <button type="button" className="manuscript-secondary" disabled={index === 0 || !row.files.length}
                      aria-label={`Merge ${label} into the chapter above`} onClick={() => mergeUp(index)}>Merge</button>
                    {row.files.length > 1 && (
                      <button type="button" className="manuscript-secondary" aria-label={`Split ${label} into one chapter per file`}
                        onClick={() => split(index)}>Split</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {show(3) && (
        <section className="panel">
          <h2>Arc categories</h2>
          <p className="muted">
            Plotlines are sorted into your categories. Say what belongs in each.
            {settings && " Removing a category leaves its plots Uncategorized."}
          </p>
          <div className="setup-categories">
            {categories.map((category, index) => {
              const change = (value: Partial<Category>) => {
                const next = categories.map((entry, at) => at === index ? { ...entry, ...value } : entry);
                // Typing a description must not rewrite it under the author's cursor.
                setCategories("description" in value ? next : fitPlotDescription(next));
              };
              const label = category.name || `Category ${index + 1}`;
              return (
                <fieldset key={category.key} className="setup-category" aria-label={label}>
                  {settings ? <legend className="small">Category {index + 1}</legend> : (
                    <label className="setup-pick">
                      <input type="checkbox" checked={category.included} onChange={(event) => change({ included: event.currentTarget.checked })} />
                      {label}
                    </label>
                  )}
                  {category.included ? (
                    <>
                      <label>Name<input value={category.name} maxLength={80} onChange={(event) => change({ name: event.currentTarget.value })} /></label>
                      <label>What belongs in it
                        <textarea rows={3} value={category.description} maxLength={2000} onChange={(event) => change({ description: event.currentTarget.value })} />
                      </label>
                    </>
                  ) : <p className="muted small">{category.description}</p>}
                  {!category.suggested && (
                    <button type="button" className="manuscript-secondary" aria-label={`Remove category ${category.name || index + 1}`}
                      onClick={() => setCategories(fitPlotDescription(categories.filter((_, at) => at !== index)))}>Remove</button>
                  )}
                </fieldset>
              );
            })}
          </div>
          <button type="button" className="manuscript-secondary setup-add" onClick={() => {
            setCategories([...categories, { key: `new-category-${nextKey.current++}`, name: "", description: "", included: true }]);
          }}>Add category</button>
          {offered.length > 0 && (
            <details>
              <summary>Suggested categories ({offered.length})</summary>
              <ul className="setup-offered" role="list">
                {offered.map(({ name, description }) => (
                  <li key={name}>
                    <button type="button" className="manuscript-secondary" onClick={() => {
                      const key = `new-category-${nextKey.current++}`;
                      setCategories(fitPlotDescription([...categories, { key, name, description, included: true }]));
                    }}>Add {name}</button>
                    <span className="muted small">{description}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {show(4) && (
        <section className="panel">
          <h2>Guidance</h2>
          <p className="muted">All optional. Genre, tense, and point of view are left for the first analysis to work out.</p>
          <div className="setup-guidance">
            {([
              ["premise", "Premise"],
              ["intentionalStyle", "Deliberate style choices"],
              ["doNotInfer", "What the AI must not infer"],
            ] as const).map(([field, label]) => (
              <label key={field}>{label}
                <textarea rows={3} value={guidance[field]} onChange={(event) => {
                  const value = event.currentTarget.value;
                  setGuidance((previous) => ({ ...previous, [field]: value }));
                }} />
              </label>
            ))}
            <label>Watch words, one per line
              <textarea rows={4} value={watchWords} onChange={(event) => setWatchWords(event.currentTarget.value)} />
            </label>
          </div>
          <details>
            <summary>Voice reference chapters ({included.filter((row) => guidance.voiceReferenceKeys.includes(row.key)).length})</summary>
            <p className="muted">Chapters that sound the way you want the book to sound.</p>
            <ul className="setup-voice" role="list">
              {included.map((row) => (
                <li key={row.key}>
                  <label>
                    <input type="checkbox" checked={guidance.voiceReferenceKeys.includes(row.key)} onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setGuidance((previous) => ({ ...previous, voiceReferenceKeys: checked
                        ? [...previous.voiceReferenceKeys, row.key]
                        : previous.voiceReferenceKeys.filter((key) => key !== row.key) }));
                    }} /> {row.title}
                  </label>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      {!settings && step === 5 && (
        <section className="panel">
          <h2>Review</h2>
          <dl className="fields">
            <div><dt>Title</dt><dd>{title}</dd></div>
            <div><dt>Project folder</dt><dd>{projectFolder}</dd></div>
            <div><dt>Chapter folder</dt><dd>{folder}</dd></div>
            <div><dt>Chapters</dt><dd>{included.length}, {number.format(totalWords)} words</dd></div>
            <div><dt>Left out</dt><dd>{rows.filter((row) => !row.included).flatMap((row) => row.files.map(shortName)).join(", ") || "Nothing"}</dd></div>
            <div><dt>Categories</dt><dd>{chosen.map(({ name }) => name.trim()).filter(Boolean).join(", ") || "None"}</dd></div>
          </dl>
          <ol>{included.map((row) => <li key={row.key}>{row.title}</li>)}</ol>
        </section>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="manuscript-actions">
        {!settings && step > 0 && <button type="button" className="manuscript-secondary" disabled={busy} onClick={() => go(step - 1)}>Back</button>}
        <button type="submit" disabled={busy}>
          {busy ? "Working…" : settings ? "Save settings" : step === steps.length - 1 ? "Create project" : "Next"}
        </button>
      </div>
    </form>
  );
}

function CreatedProject({ project }: { project: Created }) {
  const [openError, open, opening] = useActionState(openManuscript, "");

  return (
    <section className="panel setup-form">
      <RememberProject id={project.filename} title={project.title} />
      <h2>Project created</h2>
      <p role="status">Saved in <strong>{project.folder}</strong>. You can open it and read the chapters now.</p>
      <p className="muted">When you want the first analysis, prepare it on the Updates page.</p>
      <form action={open} className="manuscript-actions">
        <input type="hidden" name="filename" value={project.filename} />
        <button type="submit" disabled={opening}>Open project</button>
        <button type="submit" name="next" value="/updates" className="manuscript-secondary" disabled={opening}>Prepare the first AI run</button>
      </form>
      {openError && <p className="error" role="alert">{openError}</p>}
    </section>
  );
}
