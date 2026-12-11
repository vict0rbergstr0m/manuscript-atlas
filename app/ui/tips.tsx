"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Immediate hover, focus and tap cards for anything with `data-tip`; line breaks in it are kept.
 * Fixed to the window, so scrolling boxes never cut it off. Render once per page.
 */
export function Tips() {
  const [tip, setTip] = useState<{ text: string; box: DOMRect }>();
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const show = (event: Event) => {
      const element = (event.target as Element).closest?.("[data-tip]");
      const text = element?.getAttribute("data-tip");
      setTip(element && text ? { text, box: element.getBoundingClientRect() } : undefined);
    };
    const hide = () => setTip(undefined);
    document.addEventListener("pointerover", show);
    document.addEventListener("pointerdown", show);
    document.addEventListener("focusin", show);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", hide);
    return () => {
      document.removeEventListener("pointerover", show);
      document.removeEventListener("pointerdown", show);
      document.removeEventListener("focusin", show);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !card.current) return;
    const { offsetWidth, offsetHeight } = card.current;
    const { box } = tip;
    const left = Math.max(4, Math.min(box.left + box.width / 2 - offsetWidth / 2, document.documentElement.clientWidth - offsetWidth - 4));
    const top = box.top > offsetHeight + 10 ? box.top - offsetHeight - 6 : box.bottom + 6;
    card.current.style.transform = `translate(${left}px, ${top}px)`;
  }, [tip]);

  return tip ? <div className="tip" ref={card} aria-hidden="true">{tip.text}</div> : null;
}
