"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { openedPlace, parsePlace, placeAt, plainCookie, readingKey, resumeHref, resumeParameter, scrollFor, type ReadingPlace } from "../lib/reading-place";

const moved = "atlas-reading";
/** Milliseconds without scrolling before a place is kept. */
const dwell = 800;

function stored(project: string) {
  try {
    return localStorage.getItem(readingKey(project));
  } catch {
    return null;
  }
}

function keep(project: string, place: ReadingPlace) {
  try {
    localStorage.setItem(readingKey(project), JSON.stringify(place));
    window.dispatchEvent(new Event(moved));
  } catch {
    // Without storage, Read starts at the first chapter.
  }
}

/** The header's way back into the book. */
export function ReadButton({ project, chapterIds }: { project: string; chapterIds: string[] }) {
  const pathname = usePathname();
  const [href, setHref] = useState(() => resumeHref(null, chapterIds));
  const ids = chapterIds.join(" ");

  useEffect(() => {
    const update = () => setHref(resumeHref(stored(project), ids.split(" ")));
    update();
    window.addEventListener(moved, update);
    // Another tab may have read on.
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(moved, update);
      window.removeEventListener("storage", update);
    };
  }, [project, ids, pathname]);

  return <Link className="read-button" href={href} prefetch={false}>Read</Link>;
}

const blocks = () => Array.from(document.querySelectorAll(".chapter-prose > *"));

/** Remembers the chapter and the place in it, and returns there when you came through Read. */
export function KeepPlace({ project, chapterId }: { project: string; chapterId: string }) {
  const resume = useSearchParams().has(resumeParameter);

  useEffect(() => {
    let frame = 0;
    let waiting = 0;
    // Only a place you stay at counts: the header is at the top of the page, so you pass the text to reach it.
    const save = () => {
      window.clearTimeout(waiting);
      waiting = 0;
      const place = placeAt(blocks().map((block) => block.getBoundingClientRect()));
      if (window.location.pathname === `/chapters/${chapterId}` && place.block >= 0) keep(project, { chapterId, ...place });
    };
    const later = () => {
      window.clearTimeout(waiting);
      waiting = window.setTimeout(save, dwell);
    };
    // Leaving from within the page keeps where you are now.
    const leaving = (event: Event) => {
      if (waiting && (event.type === "pagehide" || (event.target as Element).closest?.(".reading a"))) save();
    };
    const place = openedPlace(stored(project), chapterId);
    keep(project, place);

    if (resume) {
      // Two frames: the comments and the page's own scrolling settle first.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const offset = scrollFor(blocks().map((block) => block.getBoundingClientRect()), place);
          window.scrollTo({ top: offset === undefined ? 0 : window.scrollY + offset, behavior: "instant" });
          const url = new URL(window.location.href);
          url.searchParams.delete(resumeParameter);
          window.history.replaceState(null, "", url);
        });
      });
      return () => cancelAnimationFrame(frame);
    }

    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("pagehide", leaving);
    document.addEventListener("click", leaving, true);
    return () => {
      window.clearTimeout(waiting);
      window.removeEventListener("scroll", later);
      window.removeEventListener("pagehide", leaving);
      document.removeEventListener("click", leaving, true);
    };
  }, [project, chapterId, resume]);

  return null;
}

/** The chapter page, with a switch that leaves only the text and the way to other chapters. */
export function ReadingView({ initiallyPlain, children }: { initiallyPlain: boolean; children: ReactNode }) {
  const [plain, setPlain] = useState(initiallyPlain);

  // A link to your notes must show them, without changing your choice.
  useEffect(() => {
    if (window.location.hash !== "#notes-heading") return;
    setPlain(false);
    requestAnimationFrame(() => document.getElementById("notes-heading")?.scrollIntoView());
  }, []);

  function choose(next: boolean) {
    setPlain(next);
    document.cookie = `${plainCookie}=${next ? "1" : ""}; path=/; max-age=${next ? 31536000 : 0}; samesite=lax`;
  }

  return (
    <div className="reading" data-plain={plain || undefined}>
      <p className="reading-switch">
        <button type="button" className="quiet-button" aria-pressed={plain} onClick={() => choose(!plain)}>
          {plain ? "Show analysis" : "Hide analysis"}
        </button>
      </p>
      {children}
    </div>
  );
}
