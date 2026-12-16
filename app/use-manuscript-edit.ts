"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * Each save answers with the project's new revision. The page keeps the revision it was rendered with until it
 * reloads, so an edit sent sooner names an older one: any revision our own saves started from or made stands for the
 * newest one. A revision is a hash of the files, so an undo can bring back one seen before; that is why saves are
 * counted rather than revisions followed. A change made elsewhere is not one of ours and still conflicts.
 */
const savedAt = new Map<string, number>();
let saves = 0;
let newest: string | undefined;
let queue: Promise<unknown> = Promise.resolve();
/** Saves queued or running, and whether one of them reached the project since the page last refreshed. */
let outstanding = 0;
let unrefreshed = false;

export function rememberRevision(before: string, after: string) {
  if (!savedAt.has(before)) savedAt.set(before, saves);
  savedAt.set(after, ++saves);
  newest = after;
}

export function latestRevision(revision: string) {
  return savedAt.has(revision) && newest ? newest : revision;
}

/**
 * Whether a page at `to` has the edit whose save answered `from`: `to` was made by that save or a later one of ours.
 * A revision seen twice counts at its last save, so an edit may be shown on top a little longer, never dropped too soon.
 */
export function reaches(from: string, to: string) {
  const made = savedAt.get(from), page = savedAt.get(to);
  return made !== undefined && page !== undefined && page >= made;
}

function withLatestRevision(request: RequestInit) {
  if (typeof request.body !== "string") return { request, sent: undefined };
  try {
    const body = JSON.parse(request.body);
    if (typeof body?.revision !== "string") return { request, sent: undefined };
    const sent = latestRevision(body.revision);
    return { request: { ...request, body: JSON.stringify({ ...body, revision: sent }) }, sent };
  } catch {
    return { request, sent: undefined };
  }
}

export type Saved = { saved: true; id?: string; revision?: string };

export function useManuscriptEdit() {
  const router = useRouter();
  const [saving, setSaving] = useState(0);
  const [refreshing, refresh] = useTransition();
  const [notice, setNotice] = useState<{ text: string; error?: boolean; conflict?: boolean; /** The edit reached the project. */ saved?: boolean }>();

  async function send(url: string, request: RequestInit, message: string) {
    // A failure stays on show while other saves go on, until a save of its own replaces it.
    setNotice((previous) => previous?.error ? previous : undefined);
    try {
      const prepared = withLatestRevision(request);
      const response = await fetch(url, prepared.request);
      const result = await response.json();
      if (response.ok && prepared.sent && typeof result.revision === "string") rememberRevision(prepared.sent, result.revision);
      if (!response.ok) {
        setNotice({ text: result.error ?? "The edit could not be saved.", error: true, conflict: response.status === 409 });
        return false;
      }
      unrefreshed = true;
      setNotice({ text: message, saved: true });
      return result as Saved;
    } catch {
      setNotice({ text: "The edit could not be saved. Try again.", error: true });
      return false;
    }
  }

  /** Saves run one after another, so each one names the revision the one before it made. The page refreshes once, when the last of a burst is done. */
  function save(url: string, request: RequestInit, message: string) {
    outstanding++;
    setSaving((count) => count + 1);
    const next = queue.then(() => send(url, request, message)).finally(() => {
      setSaving((count) => count - 1);
      if (--outstanding === 0 && unrefreshed) {
        unrefreshed = false;
        refresh(() => router.refresh());
      }
    });
    queue = next.catch(() => undefined);
    return next;
  }

  /** `busy` locks a form until the page has caught up; `saving` only says that saves are on their way, and nothing waits for it. */
  return { busy: saving > 0 || refreshing, saving: saving > 0, refreshing, notice, setNotice, save, reload: () => refresh(() => router.refresh()) };
}
