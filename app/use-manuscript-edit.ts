"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * Each save answers with the project's new revision. The page keeps the revision it was rendered with until it
 * reloads, so an edit sent sooner names an older one: follow the chain of our own saves to the newest. A change made
 * elsewhere is not in the chain and still conflicts.
 */
const newer = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();

export function rememberRevision(before: string, after: string) {
  if (before !== after) newer.set(before, after);
}

export function latestRevision(revision: string) {
  const seen = new Set<string>();
  while (newer.has(revision) && !seen.has(revision)) {
    seen.add(revision);
    revision = newer.get(revision)!;
  }
  return revision;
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

export function useManuscriptEdit() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [notice, setNotice] = useState<{ text: string; error?: boolean; conflict?: boolean; /** The edit reached the project. */ saved?: boolean }>();

  async function send(url: string, request: RequestInit, message: string) {
    setSaving(true);
    setNotice(undefined);
    try {
      const prepared = withLatestRevision(request);
      const response = await fetch(url, prepared.request);
      const result = await response.json();
      if (response.ok && prepared.sent && typeof result.revision === "string") rememberRevision(prepared.sent, result.revision);
      if (!response.ok) {
        setNotice({ text: result.error ?? "The edit could not be saved.", error: true, conflict: response.status === 409 });
        return false;
      }
      setNotice({ text: message, saved: true });
      refresh(() => router.refresh());
      return result as { saved: true; id?: string };
    } catch {
      setNotice({ text: "The edit could not be saved. Try again.", error: true });
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Saves run one after another, so each one names the revision the one before it made. */
  function save(url: string, request: RequestInit, message: string) {
    const next = queue.then(() => send(url, request, message));
    queue = next.catch(() => undefined);
    return next;
  }

  return { busy: saving || refreshing, notice, setNotice, save, reload: () => refresh(() => router.refresh()) };
}
