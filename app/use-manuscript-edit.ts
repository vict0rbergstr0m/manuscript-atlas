"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export function useManuscriptEdit() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [notice, setNotice] = useState<{ text: string; error?: boolean; conflict?: boolean; /** The edit reached the project. */ saved?: boolean }>();

  async function save(url: string, request: RequestInit, message: string) {
    setSaving(true);
    setNotice(undefined);
    try {
      const response = await fetch(url, request);
      const result = await response.json();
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

  return { busy: saving || refreshing, notice, setNotice, save, reload: () => refresh(() => router.refresh()) };
}
