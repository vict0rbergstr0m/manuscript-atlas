"use client";

import { useEffect } from "react";

/** A link to something folded away (a chapter of the scene list) opens what is around it and goes there. */
export function OpenOnLanding() {
  useEffect(() => {
    const open = () => {
      const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
      if (!target) return;
      for (let at: HTMLElement | null = target; at; at = at.parentElement) if (at instanceof HTMLDetailsElement) at.open = true;
      target.scrollIntoView({ block: "nearest" });
    };
    // A click on the same chapter again changes no hash, so clicks are watched too.
    const click = (event: MouseEvent) => {
      if ((event.target as Element).closest?.('a[href^="#in-"]')) requestAnimationFrame(open);
    };
    open();
    window.addEventListener("hashchange", open);
    document.addEventListener("click", click);
    return () => {
      window.removeEventListener("hashchange", open);
      document.removeEventListener("click", click);
    };
  }, []);
  return null;
}
