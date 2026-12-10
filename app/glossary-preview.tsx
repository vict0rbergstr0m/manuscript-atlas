"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";

export function GlossaryPreview({ href, definition, children }: { href: string; definition: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  return (
    <span className="glossary-preview" onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }}>
      <button ref={trigger} type="button" className="glossary-trigger" aria-expanded={open}
        aria-controls={id} onClick={() => setOpen(!open)}>{children}</button>
      <span className="glossary-definition" id={id} hidden={!open}>
        {definition} <Link href={href}>Full entry</Link>
      </span>
    </span>
  );
}
