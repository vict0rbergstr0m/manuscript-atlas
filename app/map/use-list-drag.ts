"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/** What is being carried from the panel to the map: a place of the list, or a new unnamed feature of the tray. */
export type Carried = { kind: "place"; id: string; label: string } | { kind: "feature"; type: string; label: string };
export type Carry = { source: Carried; x: number; y: number };

const THRESHOLD = 5;

/**
 * Drags from the panel to the map with the pointer, as a marker is dragged on the map, so it works with a mouse, a pen and a finger.
 * `move` and `drop` get the pointer's place on the screen; the map says where on the sheet that is.
 */
export function useListDrag({ move, drop, end }: {
  move: (source: Carried, x: number, y: number) => void; drop: (source: Carried, x: number, y: number) => void;
  /** The drag is over, whether it was dropped or given up. */
  end: () => void;
}) {
  const [carry, setCarry] = useState<Carry>();
  const active = useRef<{ stop: (apply: boolean) => void }>(undefined);
  const latest = useRef({ move, drop, end });
  latest.current = { move, drop, end };
  useEffect(() => () => active.current?.stop(false), []);

  /** Starts on a press; nothing is carried until the pointer has moved a little, so a click still clicks. */
  function start(event: ReactPointerEvent, source: Carried) {
    if (event.button !== 0 || active.current) return;
    const { pointerId, clientX: startX, clientY: startY } = event;
    let moved = false;
    const swallow = (click: Event) => click.stopPropagation();
    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      if (!moved && Math.hypot(next.clientX - startX, next.clientY - startY) < THRESHOLD) return;
      if (!moved) {
        moved = true;
        document.body.dataset.carrying = "";
      }
      next.preventDefault();
      setCarry({ source, x: next.clientX, y: next.clientY });
      latest.current.move(source, next.clientX, next.clientY);
    };
    const onUp = (next: PointerEvent) => {
      if (next.pointerId === pointerId) stop(true, next);
    };
    const onCancel = (next: PointerEvent) => {
      if (next.pointerId === pointerId) stop(false);
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape" && moved) { key.stopPropagation(); stop(false); }
    };
    // A page that scrolls with a finger would take the drag away.
    const onTouch = (touch: TouchEvent) => { if (moved) touch.preventDefault(); };
    function stop(apply: boolean, last?: PointerEvent) {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("touchmove", onTouch);
      delete document.body.dataset.carrying;
      active.current = undefined;
      setCarry(undefined);
      if (!moved) return;
      // The click that ends a drag is not a click of whatever was under the pointer.
      document.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", swallow, true), 0);
      if (apply && last) latest.current.drop(source, last.clientX, last.clientY);
      latest.current.end();
    }
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onCancel);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("touchmove", onTouch, { passive: false });
    active.current = { stop };
  }

  return { carry, start };
}
