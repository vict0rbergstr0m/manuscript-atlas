"use client";

import { useEffect, useRef, useState } from "react";

export type Tab = { id: string; label: string; count?: number; content: React.ReactNode };

/**
 * Sections of a data page, one at a time, chosen by the URL fragment. A fragment naming a tab shows it;
 * one naming anything inside a tab shows that tab, opens the rows around it and scrolls to it.
 */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const [active, setActive] = useState(tabs[0].id);
  const [target, setTarget] = useState<{ id: string }>();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const read = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const element = id ? document.getElementById(id) : null;
      const panel = element?.closest("[data-panel]");
      if (id && (!panel || !root.current?.contains(panel))) return;
      setActive(panel?.getAttribute("data-panel") ?? tabs[0].id);
      setTarget(element && element !== panel ? { id } : undefined);
    };
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("popstate", read);
    };
    // The tab list is fixed for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After the panel is on screen: a hidden element cannot be scrolled to.
  useEffect(() => {
    const element = target && document.getElementById(target.id);
    if (!element) return;
    for (let at: HTMLElement | null = element; at && at !== root.current; at = at.parentElement) {
      if (at instanceof HTMLDetailsElement) at.open = true;
    }
    element.setAttribute("data-landed", "");
    const frame = requestAnimationFrame(() => element.scrollIntoView({ block: "start" }));
    return () => {
      cancelAnimationFrame(frame);
      element.removeAttribute("data-landed");
    };
  }, [target]);

  return (
    <div ref={root}>
      <nav className="tabs" aria-label={label}>
        {tabs.map((tab) => (
          <a key={tab.id} href={`#${tab.id}`} aria-current={tab.id === active ? "true" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              // pushState keeps the router's idea of the URL, so refreshing after an edit stays on this tab.
              window.history.pushState(null, "", `#${tab.id}`);
              setActive(tab.id);
              setTarget(undefined);
            }}>
            {tab.label}{tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
          </a>
        ))}
      </nav>
      {tabs.map((tab) => (
        <section key={tab.id} id={tab.id} data-panel={tab.id} className="panel tab-panel" hidden={tab.id !== active} aria-label={tab.label}>
          {tab.content}
        </section>
      ))}
    </div>
  );
}
