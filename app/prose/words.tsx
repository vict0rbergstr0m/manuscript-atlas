"use client";

import { useState } from "react";
import { useManuscriptEdit } from "../use-manuscript-edit";

export type Editing = { manuscript: string; revision: string };
type List = "watch" | "ignored";

function useWords(editing: Editing) {
  const edit = useManuscriptEdit();
  const change = (list: List, word: string, remove: boolean, message: string) => edit.save("/prose-words", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...editing, list, word, remove }),
  }, message);
  return { ...edit, change };
}

function Notice({ notice }: { notice?: { text: string; error?: boolean } }) {
  return <span role="status" className={notice?.error ? "error small" : "visually-hidden"}>{notice?.text}</span>;
}

/** A word with a button that ignores it, or takes it off a list. */
export function WordButton({ editing, list, word, remove = false, children }: {
  editing?: Editing;
  list: List;
  word: string;
  remove?: boolean;
  children: React.ReactNode;
}) {
  if (!editing) return <span className="prose-term">{children}</span>;
  return <EditableWord editing={editing} list={list} word={word} remove={remove}>{children}</EditableWord>;
}

function EditableWord({ editing, list, word, remove, children }: {
  editing: Editing; list: List; word: string; remove: boolean; children: React.ReactNode;
}) {
  const { busy, notice, change } = useWords(editing);
  const action = list === "watch" ? "Stop watching" : remove ? "Flag again" : "Ignore";
  return (
    <span className="prose-term">
      {children}
      <button type="button" className="prose-chip-button" disabled={busy} aria-label={`${action} "${word}"`}
        onClick={() => change(list, word, remove, `${action}: ${word}`)}>
        {list === "watch" ? "Remove" : action}
      </button>
      <Notice notice={notice} />
    </span>
  );
}

export function AddWord({ editing, list, label }: { editing: Editing; list: List; label: string }) {
  const { busy, notice, change } = useWords(editing);
  const [word, setWord] = useState("");
  return (
    <form className="prose-add" onSubmit={async (event) => {
      event.preventDefault();
      if (word.trim() && await change(list, word.trim(), false, `Added ${word.trim()}`)) setWord("");
    }}>
      <label>{label}<input value={word} maxLength={80} onChange={(event) => setWord(event.target.value)} /></label>
      <button type="submit" disabled={busy || !word.trim()}>Add</button>
      <Notice notice={notice} />
    </form>
  );
}
