"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ChapterGlossary } from "../lib/chapter-appearances";

export function ChapterGlossaryTerms({ glossary }: { glossary: ChapterGlossary }) {
  const { coverage, terms } = glossary;
  return (
    <>
      {coverage !== "complete" && <p className="muted">{coverage === "partial"
        ? "Glossary results cover the available text." : "Chapter text is unavailable for glossary matching."}</p>}
      {terms.length > 0 ? <ul role="list">
        {terms.map(({ name, href }) => <li key={href}><Link href={href}>{name}</Link></li>)}
      </ul> : coverage !== "unavailable" && <p className="muted">No glossary terms found{coverage === "partial" ? " in the available text" : ""}.</p>}
    </>
  );
}

export function LoadChapterGlossary({ chapterId }: { chapterId: string }) {
  const [glossary, setGlossary] = useState<ChapterGlossary>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/chapters/${encodeURIComponent(chapterId)}/glossary`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Cannot load chapter glossary");
      const result: ChapterGlossary = await response.json();
      if (!controller.signal.aborted) setGlossary(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [chapterId, attempt]);

  if (glossary) return <ChapterGlossaryTerms glossary={glossary} />;
  if (error) return <p role="status">Glossary terms could not be loaded.{" "}
    <button className="map-control" type="button" onClick={() => { setError(false); setAttempt((previous) => previous + 1); }}>Retry</button>
  </p>;
  return <p className="muted" role="status">Checking chapter text…</p>;
}
